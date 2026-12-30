const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

function appExists(name) {
  const candidates = [
    path.join('/Applications', `${name}.app`),
    path.join('/System/Applications', `${name}.app`),
    path.join('/System/Applications/Utilities', `${name}.app`),
    path.join(process.env.HOME || '', 'Applications', `${name}.app`),
  ];
  return candidates.some((p) => fs.existsSync(p));
}

function resolveAppName(entry) {
  if (appExists(entry.name)) return entry.name;
  if (Array.isArray(entry.fallback)) {
    for (const alt of entry.fallback) {
      if (appExists(alt)) return alt;
    }
  }
  return null;
}

function openApp(name) {
  return new Promise((resolve) => {
    execFile('/usr/bin/open', ['-a', name], { timeout: 4000 }, () => resolve());
  });
}

module.exports = {
  name: 'presets',

  init(ctx) {
    this._ctx = ctx;

    this._onRun = async ({ name } = {}) => {
      const key = String(name || 'dev').toLowerCase();
      const preset = ctx.config.presets?.[key];
      if (!preset) {
        return ctx.bus.emit('buddy:toast', {
          text: `Unknown preset: ${key}`,
          expression: 'thinking',
          ms: 2200,
        });
      }

      const launched = [];
      const workspaceTargets = [];

      for (const entry of preset.apps || []) {
        const resolved = resolveAppName(entry);
        if (!resolved) continue;
        await openApp(resolved);
        launched.push(resolved);
        if (entry.workspace) {
          workspaceTargets.push({ app: resolved, workspace: String(entry.workspace) });
        }
      }

      // Tile windows onto preferred AeroSpace workspaces shortly after apps appear
      if (workspaceTargets.length > 0 && ctx.aerospace?.isLikelyRunning()) {
        setTimeout(async () => {
          try {
            const wins = await ctx.aerospace.listWindows();
            for (const target of workspaceTargets) {
              const needle = target.app.toLowerCase().replace(/^visual studio /, '');
              const match = wins.find((w) => w.appName.toLowerCase().includes(needle));
              if (match && match.workspace !== target.workspace) {
                await ctx.aerospace.moveWindowToWorkspace(match.windowId, target.workspace);
              }
            }
          } catch {}
        }, 1600);
      }

      if (preset.stopPomodoro) {
        ctx.bus.emit('event', { type: 'focus', action: 'stop' });
      } else if (preset.pomodoro) {
        ctx.bus.emit('event', {
          type: 'focus',
          action: 'start',
          workMinutes: preset.pomodoro.workMinutes || 45,
          breakMinutes: preset.pomodoro.breakMinutes ?? 15,
        });
      }

      if (preset.playSpotify) {
        setTimeout(() => ctx.bus.emit('spotify:action', { action: 'play' }), 900);
      }

      if (preset.posture) {
        ctx.bus.emit('event', { type: 'posture', value: preset.posture });
      }

      ctx.bus.emit('buddy:comic', {
        text: `${preset.label || key} active! (${launched.length} app${launched.length === 1 ? '' : 's'})`,
        expression: preset.pomodoro ? 'venom' : 'celebrate',
        rappel: false,
        durationMs: 3600,
      });
    };

    ctx.bus.on('preset:run', this._onRun);
  },

  destroy() {
    if (this._ctx?.bus && this._onRun) {
      this._ctx.bus.removeListener('preset:run', this._onRun);
    }
  },
};
