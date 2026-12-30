const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

const AERO_PATHS = ['/opt/homebrew/bin/aerospace', '/usr/local/bin/aerospace'];

function resolveAeroBinary() {
  const pathDirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  const candidates = [...AERO_PATHS, ...pathDirs.map((d) => path.join(d, 'aerospace'))];
  return (
    candidates.find((p) => {
      try {
        return fs.existsSync(p);
      } catch {
        return false;
      }
    }) || null
  );
}

const AERO = resolveAeroBinary();
const BACKOFF_MS = 30000;
const NOT_RUNNING_RE = /can't connect|cannot connect|not running|no such file|connection refused/i;

class Aerospace {
  constructor() {
    this._failCount = 0;
    this._backoffUntil = 0;
  }

  _run(args, timeout = 1500) {
    if (!AERO) return Promise.resolve({ ok: false, stdout: '' });
    return new Promise((resolve) => {
      execFile(AERO, args, { timeout }, (err, stdout, stderr) => {
        if (err) {
          this._failCount += 1;
          const detail = `${stderr || ''} ${err.message || ''}`;
          if (NOT_RUNNING_RE.test(detail) || this._failCount >= 2) {
            this._backoffUntil = Date.now() + BACKOFF_MS;
          }
          return resolve({ ok: false, stdout: '' });
        }
        this._failCount = 0;
        this._backoffUntil = 0;
        resolve({ ok: true, stdout: String(stdout || '').trim() });
      });
    });
  }

  isAvailable() {
    return Boolean(AERO);
  }

  isLikelyRunning() {
    return Boolean(AERO) && Date.now() >= this._backoffUntil;
  }

  async getFocusedWorkspace() {
    if (!this.isLikelyRunning()) return '';
    const { ok, stdout } = await this._run(['list-workspaces', '--focused']);
    return ok ? stdout : '';
  }

  async getCurrentMode() {
    if (!this.isLikelyRunning()) return '';
    const { ok, stdout } = await this._run(['list-modes', '--current']);
    return ok ? stdout : '';
  }

  async setMode(mode = 'main') {
    if (!AERO || typeof mode !== 'string' || !mode.trim()) return false;
    const { ok } = await this._run(['mode', mode.trim()]);
    return ok;
  }

  async getFocusedWindow() {
    if (!this.isLikelyRunning()) return null;
    const { ok, stdout } = await this._run([
      'list-windows',
      '--focused',
      '--format',
      '%{window-id}|%{app-bundle-id}|%{app-name}',
    ]);
    if (!ok || !stdout) return null;
    const first = stdout.split('\n').filter(Boolean)[0];
    if (!first) return null;
    const [windowId, bundleId, appName] = first.split('|').map((s) => s.trim());
    return windowId ? { windowId, bundleId, appName } : null;
  }

  async listWindows(format = '%{window-id}|%{app-bundle-id}|%{app-name}|%{workspace}') {
    if (!this.isLikelyRunning()) return [];
    const { ok, stdout } = await this._run(['list-windows', '--all', '--format', format]);
    if (!ok || !stdout) return [];
    return stdout
      .split('\n')
      .map((line) => {
        const [windowId, bundleId, appName, workspace] = line.split('|').map((s) => s.trim());
        return { windowId, bundleId, appName, workspace };
      })
      .filter((w) => w.windowId);
  }

  async moveWindowToWorkspace(windowId, targetWorkspace) {
    if (!AERO || !windowId || !targetWorkspace) return false;
    const { ok } = await this._run([
      'move-node-to-workspace',
      '--window-id',
      String(windowId),
      String(targetWorkspace),
    ]);
    return ok;
  }
}

module.exports = Aerospace;
