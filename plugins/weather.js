const https = require('https');

function fetchJson(url, timeoutMs = 7000, redirects = 2) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (val) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };

    const req = https.get(
      url,
      {
        headers: { 'User-Agent': 'desktop-buddy/1.0', Accept: 'application/json' },
        timeout: timeoutMs,
      },
      (res) => {
        if (
          res.statusCode >= 300 &&
          res.statusCode < 400 &&
          res.headers.location &&
          redirects > 0
        ) {
          res.resume();
          fetchJson(res.headers.location, timeoutMs, redirects - 1).then(done);
          return;
        }
        if (res.statusCode !== 200) {
          res.resume();
          return done(null);
        }
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          body += chunk;
          if (body.length > 65536) {
            req.destroy();
            done(null);
          }
        });
        res.on('end', () => {
          try {
            done(JSON.parse(body));
          } catch {
            done(null);
          }
        });
      }
    );

    req.on('timeout', () => {
      req.destroy();
      done(null);
    });
    req.on('error', () => done(null));
  });
}

function describeWmo(code) {
  const c = Number(code);
  if (c === 0) return 'Clear';
  if (c >= 1 && c <= 3) return 'Cloudy';
  if (c === 45 || c === 48) return 'Foggy';
  if ((c >= 51 && c <= 67) || (c >= 80 && c <= 82)) return 'Rain';
  if ((c >= 71 && c <= 77) || c === 85 || c === 86) return 'Snow';
  if (c >= 95) return 'Storm';
  return 'Mild';
}

function classifyMode(tempC, coldBelowC, hotAboveC) {
  if (!Number.isFinite(tempC)) return 'normal';
  if (tempC < coldBelowC) return 'cold';
  if (tempC > hotAboveC) return 'hot';
  return 'normal';
}

module.exports = {
  name: 'weather',

  init(ctx) {
    this._ctx = ctx;
    this._destroyed = false;
    this._timer = null;
    this._coords = null;
    this._override = null;
    this._lastEmittedMode = null;

    const cfg = ctx.config.weather || {};
    const pollMs = Math.max(5 * 60 * 1000, Number(cfg.pollIntervalMs) || 45 * 60 * 1000);
    const coldBelowC = Number.isFinite(Number(cfg.coldBelowC)) ? Number(cfg.coldBelowC) : 16;
    const hotAboveC = Number.isFinite(Number(cfg.hotAboveC)) ? Number(cfg.hotAboveC) : 30;

    this.current = {
      available: false,
      tempC: null,
      mode: 'normal',
      label: '',
      city: '',
      override: false,
      gearEnabled: cfg.gearEnabled !== false,
    };

    const emitUpdate = (announce = false) => {
      const prevMode = this._lastEmittedMode;
      this._lastEmittedMode = this.current.mode;
      ctx.bus.emit('weather:update', { ...this.current });

      if (announce && this.current.gearEnabled && this.current.mode !== prevMode) {
        const t = Number.isFinite(this.current.tempC) ? `${Math.round(this.current.tempC)}°C` : '';
        if (this.current.mode === 'cold') {
          ctx.bus.emit('buddy:comic', {
            text: t ? `Brrr… ${t} out there! Scarf on.` : 'Brrr… freezing! Scarf on.',
            ms: 3400,
          });
        } else if (this.current.mode === 'hot') {
          ctx.bus.emit('buddy:comic', {
            text: t ? `${t}?! Rolling the sleeves up…` : 'Whew, scorching! Sleeves up…',
            ms: 3400,
          });
        }
      }
    };

    const resolveCoords = async () => {
      const cfgLat = cfg.lat !== null && cfg.lat !== undefined && cfg.lat !== '' ? Number(cfg.lat) : NaN;
      const cfgLon = cfg.lon !== null && cfg.lon !== undefined && cfg.lon !== '' ? Number(cfg.lon) : NaN;
      if (Number.isFinite(cfgLat) && Number.isFinite(cfgLon)) {
        this._coords = {
          lat: cfgLat,
          lon: cfgLon,
          city: String(cfg.city || '').trim(),
        };
        return this._coords;
      }
      if (this._coords) return this._coords;

      // Primary: ipwho.is (zero key, tiny JSON)
      const g1 = await fetchJson('https://ipwho.is/', 6000);
      if (g1 && g1.success !== false && Number.isFinite(Number(g1.latitude)) && Number.isFinite(Number(g1.longitude))) {
        this._coords = {
          lat: Number(g1.latitude),
          lon: Number(g1.longitude),
          city: String(g1.city || '').trim(),
        };
        return this._coords;
      }

      // Fallback: geojs.io
      const g2 = await fetchJson('https://get.geojs.io/v1/ip/geo.json', 6000);
      if (g2 && Number.isFinite(Number(g2.latitude)) && Number.isFinite(Number(g2.longitude))) {
        this._coords = {
          lat: Number(g2.latitude),
          lon: Number(g2.longitude),
          city: String(g2.city || '').trim(),
        };
        return this._coords;
      }

      return null;
    };

    const poll = async (announce = false) => {
      if (this._destroyed) return;
      clearTimeout(this._timer);

      if (this._override) {
        this._timer = setTimeout(() => poll(false), pollMs);
        return;
      }

      try {
        const coords = await resolveCoords();
        if (this._destroyed) return;
        if (!coords) {
          this._timer = setTimeout(() => poll(false), 10 * 60 * 1000);
          return;
        }

        const url =
          `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(coords.lat)}` +
          `&longitude=${encodeURIComponent(coords.lon)}&current=temperature_2m,weather_code&timezone=auto`;
        const data = await fetchJson(url, 7000);
        if (this._destroyed) return;

        const tempRaw = Number(data?.current?.temperature_2m);
        if (Number.isFinite(tempRaw)) {
          const tempC = Math.round(tempRaw * 10) / 10;
          const mode = classifyMode(tempC, coldBelowC, hotAboveC);
          const label = describeWmo(data?.current?.weather_code);

          this.current = {
            ...this.current,
            available: true,
            tempC,
            mode,
            label,
            city: coords.city,
            override: false,
          };
          emitUpdate(announce);
        }
      } catch (err) {
        console.error('[weather] poll error:', err.message);
      }

      if (!this._destroyed) {
        this._timer = setTimeout(() => poll(true), pollMs);
      }
    };

    this._onOverride = (payload = {}) => {
      if (this._destroyed) return;

      if (payload.action === 'toggle-gear') {
        this.current = { ...this.current, gearEnabled: !this.current.gearEnabled };
        emitUpdate(false);
        return;
      }

      if (typeof payload.gearEnabled === 'boolean') {
        this.current = { ...this.current, gearEnabled: payload.gearEnabled };
        emitUpdate(false);
        if (payload.mode === undefined && payload.temp === undefined && payload.action === undefined) {
          return;
        }
      }

      const act = String(payload.action || payload.mode || '').toLowerCase();
      if (act === 'auto' || act === 'live' || act === 'refresh' || act === 'reset') {
        this._override = null;
        this.current = { ...this.current, override: false };
        poll(true);
        return;
      }

      let nextTemp = Number.isFinite(Number(payload.temp)) ? Number(payload.temp) : null;
      let nextMode = ['cold', 'normal', 'hot'].includes(act) ? act : null;

      if (nextTemp !== null && !nextMode) {
        nextMode = classifyMode(nextTemp, coldBelowC, hotAboveC);
      } else if (nextMode && nextTemp === null) {
        nextTemp = nextMode === 'cold' ? 10 : nextMode === 'hot' ? 35 : 22;
      }

      if (!nextMode) return;

      this._override = { tempC: nextTemp, mode: nextMode };
      this.current = {
        ...this.current,
        available: true,
        tempC: nextTemp,
        mode: nextMode,
        label: nextMode === 'cold' ? 'Chilly' : nextMode === 'hot' ? 'Hot' : 'Mild',
        override: true,
      };
      emitUpdate(true);
    };

    ctx.bus.on('weather:override', this._onOverride);
    // Delay first fetch slightly so startup stays instant
    this._timer = setTimeout(() => poll(false), 4000);
  },

  destroy() {
    this._destroyed = true;
    clearTimeout(this._timer);
    this._timer = null;
    if (this._ctx?.bus && this._onOverride) {
      this._ctx.bus.removeListener('weather:override', this._onOverride);
    }
  },
};
