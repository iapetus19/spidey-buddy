const { execFile } = require('child_process');
const fs = require('fs');

const AERO_PATHS = ['/opt/homebrew/bin/aerospace', '/usr/local/bin/aerospace'];
const AERO = AERO_PATHS.find((p) => fs.existsSync(p)) || null;

function run(cmd, args, timeout = 1500) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout }, (err, stdout) => {
      resolve(err ? '' : stdout.trim());
    });
  });
}

class Aerospace {
  isAvailable() {
    return Boolean(AERO);
  }

  async getFocusedWorkspace() {
    if (!AERO) return '1';
    const ws = await run(AERO, ['list-workspaces', '--focused']);
    return ws || '1';
  }

  async getCurrentMode() {
    if (!AERO) return 'main';
    const mode = await run(AERO, ['list-modes', '--current']);
    return mode || 'main';
  }

  async setMode(mode = 'main') {
    if (!AERO || typeof mode !== 'string' || !mode.trim()) return false;
    await run(AERO, ['mode', mode.trim()]);
    return true;
  }

  async getFocusedWindow() {
    if (!AERO) return null;
    const out = await run(AERO, [
      'list-windows',
      '--workspace',
      'focused',
      '--format',
      '%{window-id}|%{app-bundle-id}|%{app-name}',
    ]);
    const first = out.split('\n').filter(Boolean)[0];
    if (!first) return null;
    const [windowId, bundleId, appName] = first.split('|').map((s) => s.trim());
    return windowId ? { windowId, bundleId, appName } : null;
  }

  async listWindows(format = '%{window-id}|%{app-bundle-id}|%{app-name}|%{workspace}') {
    if (!AERO) return [];
    const out = await run(AERO, ['list-windows', '--all', '--format', format]);
    if (!out) return [];
    return out
      .split('\n')
      .map((line) => {
        const [windowId, bundleId, appName, workspace] = line.split('|').map((s) => s.trim());
        return { windowId, bundleId, appName, workspace };
      })
      .filter((w) => w.windowId);
  }

  async moveWindowToWorkspace(windowId, targetWorkspace) {
    if (!AERO || !windowId || !targetWorkspace) return false;
    await run(AERO, ['move-node-to-workspace', '--window-id', String(windowId), String(targetWorkspace)]);
    return true;
  }
}

module.exports = Aerospace;
