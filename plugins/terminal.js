function shortCmd(raw) {
  const clean = String(raw || '').trim().replace(/\s+/g, ' ');
  return clean.length > 36 ? `${clean.slice(0, 35)}…` : clean;
}

module.exports = {
  name: 'terminal',

  init(ctx) {
    this._ctx = ctx;
    this._clearTimer = null;
    this.status = null; // { state: 'running'|'ok'|'error', command, exitCode, durationSec }

    const emit = () => {
      ctx.bus.emit('terminal:state', this.status);
    };

    this._onEvent = (payload) => {
      if (!payload) return;

      if (payload.type === 'cmd-start') {
        clearTimeout(this._clearTimer);
        this.status = {
          state: 'running',
          command: shortCmd(payload.command || 'command'),
          exitCode: null,
          durationSec: 0,
        };
        emit();
        return;
      }

      if (payload.type === 'cmd') {
        clearTimeout(this._clearTimer);
        const exitCode = Number(payload.exitCode ?? 0);
        const durationSec = Math.max(0, Math.round(Number(payload.durationSec) || 0));
        const command = shortCmd(payload.command || 'command');
        const ok = exitCode === 0;

        this.status = {
          state: ok ? 'ok' : 'error',
          command,
          exitCode,
          durationSec,
        };
        emit();

        ctx.bus.emit('buddy:toast', {
          text: ok
            ? `Done (${durationSec}s): ${command}`
            : `Exit ${exitCode} (${durationSec}s): ${command}`,
          expression: ok ? 'celebrate' : 'shock',
          ms: ok ? 3200 : 4800,
        });

        this._clearTimer = setTimeout(() => {
          this.status = null;
          emit();
        }, ok ? 18000 : 60000);
      }
    };

    ctx.bus.on('event', this._onEvent);
  },

  destroy() {
    clearTimeout(this._clearTimer);
    if (this._ctx?.bus && this._onEvent) {
      this._ctx.bus.removeListener('event', this._onEvent);
    }
  },
};
