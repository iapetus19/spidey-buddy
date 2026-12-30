const { execFile } = require('child_process');
const { powerMonitor } = require('electron');

const CODING_APP_RE =
  /(visual studio code|\bvscode\b|\bcode\b|cursor|\bzed\b|windsurf|neovim|nvim|\bvim\b|emacs|xcode|intellij|webstorm|pycharm|goland|terminal|iterm|ghostty|\bwarp\b|alacritty|kitty|wezterm|hyper|tmux)/i;

function readHidIdleSeconds() {
  return new Promise((resolve) => {
    execFile(
      '/usr/sbin/ioreg',
      ['-c', 'IOHIDSystem', '-d', '4'],
      { timeout: 1000 },
      (err, stdout) => {
        if (!err && stdout) {
          const match = stdout.match(/"HIDIdleTime"\s*=\s*(\d+)/);
          if (match) {
            const ns = Number(match[1]);
            if (Number.isFinite(ns) && ns >= 0) {
              return resolve(ns / 1e9);
            }
          }
        }
        try {
          resolve(powerMonitor.getSystemIdleTime());
        } catch {
          resolve(0);
        }
      }
    );
  });
}

function readFrontmostAppMac() {
  return new Promise((resolve) => {
    execFile('/usr/bin/lsappinfo', ['front'], { timeout: 1000 }, (err, stdout) => {
      const asn = !err && stdout ? stdout.trim() : '';
      if (!asn) return resolve(null);
      execFile('/usr/bin/lsappinfo', ['info', asn], { timeout: 1000 }, (err2, info) => {
        if (err2 || !info) return resolve(null);
        const nameMatch =
          info.match(/^\s*"([^"]+)"/) ||
          info.match(/"LSDisplayName"\s*=\s*"([^"]+)"/);
        const bundleMatch =
          info.match(/bundleID="([^"]+)"/i) ||
          info.match(/"CFBundleIdentifier"\s*=\s*"([^"]+)"/);
        const appName = nameMatch ? nameMatch[1] : '';
        const bundleId = bundleMatch ? bundleMatch[1] : '';
        if (!appName && !bundleId) return resolve(null);
        resolve({ appName, bundleId });
      });
    });
  });
}

module.exports = {
  name: 'activity',

  init(ctx) {
    this._ctx = ctx;
    this._destroyed = false;
    this._polling = false;
    this._lastAppCheck = 0;
    this._focusedApp = '';
    this._isCodingApp = false;
    this._timer = null;

    const freezeSec = Number(ctx.config.motion?.typingFreezeSeconds) || 3;
    const napSec = Number(ctx.config.timers?.napAfterSeconds) || 300;

    const poll = async () => {
      if (this._destroyed || this._polling) return;
      this._polling = true;
      try {
        const idleSeconds = await readHidIdleSeconds();
        if (this._destroyed) return;

        const activeInput = idleSeconds < freezeSec;
        const asleep = idleSeconds > napSec;
        const now = Date.now();

        // Query AeroSpace if running, otherwise fall back to macOS lsappinfo (no permissions needed).
        if (!asleep && now - this._lastAppCheck >= 3000) {
          this._lastAppCheck = now;
          let focused = null;
          if (ctx.aerospace?.isLikelyRunning()) {
            focused = await ctx.aerospace.getFocusedWindow();
          }
          if (!focused && process.platform === 'darwin') {
            focused = await readFrontmostAppMac();
          }
          if (this._destroyed) return;
          if (focused) {
            const label = focused.appName || focused.bundleId || '';
            this._focusedApp = label;
            this._isCodingApp = CODING_APP_RE.test(`${focused.appName} ${focused.bundleId}`);
          }
        }

        ctx.bus.emit('activity:update', {
          idleSeconds,
          activeInput,
          asleep,
          focusedApp: this._focusedApp,
          isCodingApp: this._isCodingApp,
        });
      } catch (err) {
        console.error('[activity] poll failed:', err.message);
      } finally {
        this._polling = false;
      }
    };

    poll();
    this._timer = setInterval(poll, 2000);
  },

  destroy() {
    this._destroyed = true;
    if (this._timer) {
      clearInterval(this._timer);
      this._timer = null;
    }
  },
};
