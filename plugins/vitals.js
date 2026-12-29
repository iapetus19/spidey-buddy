const { execFile } = require('child_process');

function run(cmd, args, timeout = 1500) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout }, (err, stdout) => {
      resolve(err ? '' : stdout.trim());
    });
  });
}

function parseBattery(out) {
  const onBattery = /Battery Power/i.test(out);
  const charging = /\bcharging\b/i.test(out) && !/discharging/i.test(out);
  const pctMatch = out.match(/(\d+)%/);
  const batteryPct = pctMatch ? Number(pctMatch[1]) : 100;
  const charged = /\bcharged\b/i.test(out) || (!onBattery && batteryPct >= 100);
  return { onBattery, charging, charged, batteryPct };
}

module.exports = {
  name: 'vitals',

  init(ctx) {
    this._ctx = ctx;
    this._destroyed = false;
    this._timer = null;
    this._lastMemAlertAt = 0;
    this._lastBatAlertAt = 0;
    this._notifiedFull = false;
    this._initialized = false;

    const acMs = Number(ctx.config.vitals?.acIntervalMs) || 15000;
    const batMs = Number(ctx.config.vitals?.batteryIntervalMs) || 45000;
    const lowPct = Number(ctx.config.vitals?.lowBatteryPct) || 20;
    const fullAlertEnabled = ctx.config.vitals?.fullChargeAlert !== false;

    const poll = async () => {
      if (this._destroyed) return;
      const [memRaw, battRaw] = await Promise.all([
        run('/usr/sbin/sysctl', ['-n', 'kern.memorystatus_vm_pressure_level']),
        run('/usr/bin/pmset', ['-g', 'batt']),
      ]);
      if (this._destroyed) return;

      const memoryPressure = Number(memRaw) || 1;
      const { onBattery, charging, charged, batteryPct } = parseBattery(battRaw);
      const ecoMode = Boolean(onBattery && !charging);

      ctx.bus.emit('vitals:update', {
        memoryPressure,
        onBattery,
        charging,
        charged,
        batteryPct,
        ecoMode,
      });

      const now = Date.now();

      if (memoryPressure >= 2 && now - this._lastMemAlertAt > 5 * 60000) {
        this._lastMemAlertAt = now;
        ctx.bus.emit('buddy:toast', {
          text: memoryPressure >= 4 ? 'Memory pressure critical!' : 'Memory pressure high',
          expression: 'sweat',
          ms: 3600,
        });
      }

      // Reset 100% alert once unplugged or below 95%
      if (onBattery || batteryPct <= 95) {
        this._notifiedFull = false;
      }

      // Alert once when battery finishes charging to 100% (skip on initial boot if already at 100%)
      if (this._initialized && fullAlertEnabled && !onBattery && charged && !this._notifiedFull) {
        this._notifiedFull = true;
        ctx.bus.emit('buddy:comic', {
          text: '100% charged! You can unplug your charger now.',
          expression: 'celebrate',
          rappel: false,
          durationMs: 4800,
        });
      } else if (!this._initialized && !onBattery && charged) {
        this._notifiedFull = true;
      }

      // Low-battery comic alert + coffee mug kicks in via main.js
      if (ecoMode && batteryPct <= lowPct && now - this._lastBatAlertAt > 12 * 60000) {
        this._lastBatAlertAt = now;
        ctx.bus.emit('buddy:comic', {
          text: `Battery at ${batteryPct}% — grab your charger & some coffee!`,
          expression: 'sleepy',
          rappel: false,
          durationMs: 5200,
        });
      }

      this._initialized = true;
      this._timer = setTimeout(poll, onBattery ? batMs : acMs);
    };

    this._onEvent = (payload) => {
      if (payload?.type !== 'battery-test') return;
      if (payload.mode === 'full') {
        ctx.bus.emit('buddy:comic', {
          text: '100% charged! You can unplug your charger now.',
          expression: 'celebrate',
          rappel: false,
          durationMs: 4800,
        });
      } else {
        ctx.bus.emit('buddy:comic', {
          text: 'Battery at 18% — grab your charger & some coffee!',
          expression: 'sleepy',
          rappel: false,
          durationMs: 5200,
        });
      }
    };

    ctx.bus.on('event', this._onEvent);
    poll();
  },

  destroy() {
    this._destroyed = true;
    clearTimeout(this._timer);
    this._timer = null;
    if (this._ctx?.bus && this._onEvent) {
      this._ctx.bus.removeListener('event', this._onEvent);
    }
  },
};
