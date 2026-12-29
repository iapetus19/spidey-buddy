const { execFile } = require('child_process');
const fs = require('fs');

const GH_PATHS = ['/opt/homebrew/bin/gh', '/usr/local/bin/gh'];

function runGh(bin, args, timeout = 8000) {
  return new Promise((resolve) => {
    execFile(bin, args, { timeout, maxBuffer: 2 * 1024 * 1024 }, (err, stdout) => {
      if (err) return resolve({ ok: false, stdout: '' });
      resolve({ ok: true, stdout: stdout.trim() });
    });
  });
}

module.exports = {
  name: 'github',

  init(ctx) {
    this._ctx = ctx;
    this._destroyed = false;
    this._timer = null;
    this._seenRuns = new Map();
    this._seenPrUrls = new Set();
    this._baselineDone = false;
    this._onBattery = false;
    this.state = { available: false, prs: [], runs: [] };

    const ghBin = GH_PATHS.find((p) => fs.existsSync(p));
    const acMs = Number(ctx.config.github?.acIntervalMs) || 90000;
    const batMs = Number(ctx.config.github?.batteryIntervalMs) || 180000;

    const emit = () => ctx.bus.emit('github:update', { ...this.state });

    this._onVitals = (v) => {
      if (v) this._onBattery = Boolean(v.onBattery);
    };

    this._onEvent = (payload) => {
      if (payload?.type !== 'github-test') return;
      const mode = payload.status || 'success';
      if (mode === 'failure') {
        this.state = {
          available: true,
          prs: this.state.prs,
          runs: [
            {
              repo: 'dotfiles',
              name: 'CI / Build & Test',
              status: 'completed',
              conclusion: 'failure',
              url: 'https://github.com/',
            },
          ],
        };
        emit();
        ctx.bus.emit('buddy:comic', {
          text: 'Spidey-Sense! CI failed in dotfiles (Build & Test).',
          expression: 'shock',
          rappel: false,
          durationMs: 4600,
        });
      } else if (mode === 'pr') {
        this.state = {
          available: true,
          prs: [
            {
              repo: 'dotfiles',
              number: 42,
              title: 'Review requested: Polish desktop-buddy plugins',
              url: 'https://github.com/pulls/review-requested',
            },
          ],
          runs: this.state.runs,
        };
        emit();
        ctx.bus.emit('buddy:toast', {
          text: 'New PR review requested (#42)',
          expression: 'starry',
          ms: 3400,
        });
      } else {
        this.state = {
          available: true,
          prs: this.state.prs,
          runs: [
            {
              repo: 'dotfiles',
              name: 'CI / Build & Test',
              status: 'completed',
              conclusion: 'success',
              url: 'https://github.com/',
            },
          ],
        };
        emit();
        ctx.bus.emit('buddy:toast', {
          text: 'CI green: dotfiles (Build & Test)',
          expression: 'celebrate',
          ms: 3200,
        });
      }
    };

    ctx.bus.on('vitals:update', this._onVitals);
    ctx.bus.on('event', this._onEvent);

    if (!ghBin) {
      emit();
      return;
    }

    const poll = async () => {
      if (this._destroyed) return;
      try {
        const prRes = await runGh(ghBin, [
          'search',
          'prs',
          '--review-requested=@me',
          '--state=open',
          '--limit=6',
          '--json',
          'title,url,repository,number',
        ]);
        if (this._destroyed) return;

        let prs = [];
        if (prRes.ok && prRes.stdout) {
          try {
            const parsed = JSON.parse(prRes.stdout);
            prs = parsed.map((p) => ({
              repo: p.repository?.nameWithOwner || p.repository?.name || 'repo',
              number: p.number,
              title: String(p.title || '').slice(0, 64),
              url: p.url || '',
            }));
          } catch {}
        }

        let repos = Array.isArray(ctx.config.github?.repos) ? ctx.config.github.repos.filter(Boolean) : [];
        if (repos.length === 0) {
          const repoRes = await runGh(ghBin, ['repo', 'list', '--limit', '3', '--json', 'nameWithOwner']);
          if (repoRes.ok && repoRes.stdout) {
            try {
              repos = JSON.parse(repoRes.stdout).map((r) => r.nameWithOwner).filter(Boolean);
            } catch {}
          }
        }

        const runs = [];
        for (const repo of repos.slice(0, 3)) {
          if (this._destroyed) return;
          const runRes = await runGh(ghBin, [
            'run',
            'list',
            '-R',
            repo,
            '--limit',
            '1',
            '--json',
            'databaseId,name,status,conclusion,url',
          ]);
          if (!runRes.ok || !runRes.stdout) continue;
          try {
            const arr = JSON.parse(runRes.stdout);
            const r = arr[0];
            if (!r) continue;
            runs.push({
              id: r.databaseId,
              repo: repo.split('/').pop() || repo,
              name: String(r.name || 'Workflow').slice(0, 36),
              status: r.status || '',
              conclusion: r.conclusion || '',
              url: r.url || '',
            });
          } catch {}
        }

        if (this._baselineDone) {
          for (const pr of prs) {
            if (pr.url && !this._seenPrUrls.has(pr.url)) {
              ctx.bus.emit('buddy:toast', {
                text: `PR review: ${pr.repo} #${pr.number}`,
                expression: 'starry',
                ms: 3600,
              });
            }
          }
          for (const r of runs) {
            const prev = this._seenRuns.get(r.id);
            const curKey = `${r.status}:${r.conclusion}`;
            if (prev && prev !== curKey && r.status === 'completed') {
              if (r.conclusion === 'success') {
                ctx.bus.emit('buddy:toast', {
                  text: `CI green: ${r.repo} (${r.name})`,
                  expression: 'celebrate',
                  ms: 3400,
                });
              } else if (r.conclusion === 'failure' || r.conclusion === 'timed_out') {
                ctx.bus.emit('buddy:comic', {
                  text: `Spidey-Sense! CI failed in ${r.repo} (${r.name}).`,
                  expression: 'shock',
                  rappel: false,
                  durationMs: 4800,
                });
              }
            }
          }
        }

        this._seenPrUrls = new Set(prs.map((p) => p.url).filter(Boolean));
        for (const r of runs) this._seenRuns.set(r.id, `${r.status}:${r.conclusion}`);
        this._baselineDone = true;

        this.state = { available: true, prs, runs };
        emit();
      } catch {}

      if (!this._destroyed) {
        this._timer = setTimeout(poll, this._onBattery ? batMs : acMs);
      }
    };

    runGh(ghBin, ['auth', 'status'], 4000).then((auth) => {
      if (this._destroyed) return;
      if (!auth.ok) {
        emit();
        return;
      }
      poll();
    });
  },

  destroy() {
    this._destroyed = true;
    clearTimeout(this._timer);
    this._timer = null;
    if (this._ctx?.bus) {
      this._ctx.bus.removeListener('vitals:update', this._onVitals);
      this._ctx.bus.removeListener('event', this._onEvent);
    }
  },
};
