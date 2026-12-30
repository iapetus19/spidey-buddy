const CODING_APP_RE =
  /(visual studio code|\bvscode\b|\bcode\b|cursor|\bzed\b|windsurf|neovim|nvim|\bvim\b|emacs|xcode|intellij|webstorm|pycharm|goland|terminal|iterm|ghostty|\bwarp\b|alacritty|kitty|wezterm|hyper|tmux)/i;

module.exports = {
  name: 'dotfiles',

  init(ctx) {
    this._ctx = ctx;
    this._destroyed = false;
    this._pollTimer = null;
    this.workspace = '';
    this.mode = 'main';
    this.mediaPlaying = false;
    this.mediaTitle = '';

    const emitState = () => {
      ctx.bus.emit('dotfiles:state', {
        workspace: this.workspace,
        mode: this.mode,
        mediaPlaying: this.mediaPlaying,
        mediaTitle: this.mediaTitle,
      });
    };

    this._onEvent = (payload) => {
      if (!payload) return;

      if (payload.type === 'aerospace') {
        let changed = false;
        if (typeof payload.workspace === 'string' && payload.workspace.trim()) {
          this.workspace = payload.workspace.trim();
          changed = true;
        }
        if (typeof payload.mode === 'string' && payload.mode.trim()) {
          const prevMode = this.mode;
          this.mode = payload.mode.trim().toLowerCase();
          changed = true;
          if (this.mode !== prevMode && this.mode !== 'main') {
            ctx.bus.emit('buddy:toast', {
              text: `AeroSpace: ${this.mode.toUpperCase()} mode`,
              expression: 'shock',
              ms: 1800,
            });
          }
        }
        if (typeof payload.app === 'string' || typeof payload.bundleId === 'string') {
          const appName = payload.app || '';
          const bundleId = payload.bundleId || '';
          ctx.bus.emit('activity:app-override', {
            focusedApp: appName || bundleId,
            isCodingApp: CODING_APP_RE.test(`${appName} ${bundleId}`),
          });
        }
        if (changed) emitState();
      } else if (payload.type === 'media') {
        this.mediaPlaying = Boolean(payload.playing);
        this.mediaTitle = typeof payload.title === 'string' ? payload.title.slice(0, 48) : '';
        emitState();
      }
    };

    this._onResetMode = async () => {
      if (!ctx.aerospace?.isAvailable()) return;
      await ctx.aerospace.setMode('main');
      this.mode = 'main';
      emitState();
      ctx.bus.emit('buddy:toast', {
        text: 'AeroSpace: MAIN mode',
        expression: 'happy',
        ms: 1400,
      });
    };

    ctx.bus.on('event', this._onEvent);
    ctx.bus.on('dotfiles:reset-mode', this._onResetMode);

    // Light fallback check so mode/workspace works even before aerospace.toml hooks are wired.
    const pollMode = async () => {
      if (this._destroyed || !ctx.aerospace?.isLikelyRunning()) return;
      const [mode, ws] = await Promise.all([
        ctx.aerospace.getCurrentMode(),
        ctx.aerospace.getFocusedWorkspace(),
      ]);
      if (this._destroyed) return;
      const nextMode = (mode || 'main').toLowerCase();
      const nextWs = ws || '';
      if (nextMode !== this.mode || nextWs !== this.workspace) {
        this.mode = nextMode;
        this.workspace = nextWs;
        emitState();
      }
    };

    pollMode();
    this._pollTimer = setInterval(pollMode, 5000);
  },

  destroy() {
    this._destroyed = true;
    clearInterval(this._pollTimer);
    if (this._ctx?.bus) {
      this._ctx.bus.removeListener('event', this._onEvent);
      this._ctx.bus.removeListener('dotfiles:reset-mode', this._onResetMode);
    }
  },
};
