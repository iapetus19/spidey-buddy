module.exports = {
  name: 'wellness',

  init(ctx) {
    this._ctx = ctx;
    this._lastTick = Date.now();
    this._activeSec = 0;
    this._nudgePending = false;

    const targetSec = Math.max(5, Number(ctx.config.wellness?.eyeBreakMinutes) || 45) * 60;
    const pauseIdle = Math.max(2, Number(ctx.config.wellness?.pauseIdleSeconds) || 4);
    const resetIdle = Math.max(60, Number(ctx.config.wellness?.resetIdleSeconds) || 180);

    const triggerNudge = (minutesLabel) => {
      this._activeSec = 0;
      this._nudgePending = false;
      ctx.bus.emit('buddy:comic', {
        text: `${minutesLabel}m on screen — 20s eye break! Look far away & drop your shoulders.`,
        expression: 'happy',
        rappel: true,
        dropRatio: 0.34,
        wave: false,
        durationMs: 5500,
      });
    };

    this._onActivity = (info = {}) => {
      const now = Date.now();
      const dt = Math.min(10, Math.max(0, (now - this._lastTick) / 1000));
      this._lastTick = now;

      const idle = Number(info.idleSeconds) || 0;
      if (info.asleep || idle >= resetIdle) {
        this._activeSec = 0;
        this._nudgePending = false;
        return;
      }

      if (idle < 90) {
        this._activeSec += dt;
      }

      if (this._activeSec >= targetSec) {
        this._nudgePending = true;
      }

      // Only nudge on a calm micro-pause and never interrupt an active Pomodoro sprint
      const snap = ctx.getStateSnapshot?.();
      if (this._nudgePending && idle >= pauseIdle && !snap?.pomo?.active && !snap?.aiOpen) {
        triggerNudge(Math.round(targetSec / 60));
      }
    };

    this._onEvent = (payload) => {
      if (payload?.type === 'eye-break') {
        triggerNudge(Math.round(targetSec / 60));
      }
    };

    ctx.bus.on('activity:update', this._onActivity);
    ctx.bus.on('event', this._onEvent);
  },

  destroy() {
    if (this._ctx?.bus) {
      this._ctx.bus.removeListener('activity:update', this._onActivity);
      this._ctx.bus.removeListener('event', this._onEvent);
    }
  },
};
