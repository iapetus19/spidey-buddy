const https = require('https');

function parseSemver(raw) {
  const clean = String(raw || '').trim().replace(/^v/i, '').split('-')[0];
  const parts = clean.split('.').map((n) => parseInt(n, 10) || 0);
  return [parts[0] || 0, parts[1] || 0, parts[2] || 0];
}

function isNewerVersion(latest, current) {
  const a = parseSemver(latest);
  const b = parseSemver(current);
  for (let i = 0; i < 3; i++) {
    if (a[i] > b[i]) return true;
    if (a[i] < b[i]) return false;
  }
  return false;
}

function fetchLatestRelease(repo) {
  return new Promise((resolve, reject) => {
    const req = https.get(
      {
        hostname: 'api.github.com',
        path: `/repos/${repo}/releases/latest`,
        headers: {
          'User-Agent': 'spidey-buddy-updater',
          Accept: 'application/vnd.github+json',
        },
        timeout: 8000,
      },
      (res) => {
        let body = '';
        res.on('data', (chunk) => { body += chunk; });
        res.on('end', () => {
          if (res.statusCode === 404) return resolve(null);
          if (res.statusCode !== 200) {
            return reject(new Error(`GitHub API returned HTTP ${res.statusCode}`));
          }
          try {
            const data = JSON.parse(body);
            resolve({
              tag: data.tag_name || '',
              version: String(data.tag_name || '').replace(/^v/i, ''),
              url: data.html_url || `https://github.com/${repo}/releases/latest`,
              notes: String(data.body || '').trim(),
            });
          } catch (err) {
            reject(err);
          }
        });
      }
    );
    req.on('timeout', () => {
      req.destroy(new Error('Update check timed out'));
    });
    req.on('error', reject);
  });
}

function createUpdater({ currentVersion, repo = 'iapetus19/spidey-buddy', dialog, shell, talk }) {
  let timer = null;
  let notifiedVersion = '';

  async function checkForUpdates({ manual = false } = {}) {
    try {
      const latest = await fetchLatestRelease(repo);
      if (!latest || !latest.version) {
        if (manual) {
          dialog.showMessageBox({
            type: 'info',
            title: 'Spidey Buddy Updates',
            message: `You're on v${currentVersion}`,
            detail: 'No published GitHub Releases found yet.',
            buttons: ['OK'],
          }).catch(() => {});
        }
        return { updateAvailable: false };
      }

      if (isNewerVersion(latest.version, currentVersion)) {
        if (!manual && notifiedVersion === latest.version) {
          return { updateAvailable: true, latest };
        }
        notifiedVersion = latest.version;
        talk?.(`Update v${latest.version} is out! Check the menu bar.`, 'celebrate', 5000);

        if (manual) {
          const { response } = await dialog.showMessageBox({
            type: 'info',
            title: 'Update Available',
            message: `Spidey Buddy v${latest.version} is available!`,
            detail: `You currently have v${currentVersion}. Download the latest release from GitHub?`,
            buttons: ['Download Update', 'Later'],
            defaultId: 0,
            cancelId: 1,
          });
          if (response === 0) shell.openExternal(latest.url);
        }
        return { updateAvailable: true, latest };
      }

      if (manual) {
        dialog.showMessageBox({
          type: 'info',
          title: 'Spidey Buddy Updates',
          message: `You're up to date (v${currentVersion})`,
          buttons: ['OK'],
        }).catch(() => {});
      }
      return { updateAvailable: false };
    } catch (err) {
      if (manual) {
        dialog.showMessageBox({
          type: 'warning',
          title: 'Update Check Failed',
          message: 'Could not reach GitHub Releases.',
          detail: err.message,
          buttons: ['OK'],
        }).catch(() => {});
      }
      return { updateAvailable: false, error: err.message };
    }
  }

  function startAutoCheck() {
    setTimeout(() => checkForUpdates({ manual: false }), 15000).unref?.();
    timer = setInterval(() => checkForUpdates({ manual: false }), 12 * 60 * 60 * 1000);
    timer.unref?.();
  }

  function stopAutoCheck() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  return { checkForUpdates, startAutoCheck, stopAutoCheck };
}

module.exports = { createUpdater };
