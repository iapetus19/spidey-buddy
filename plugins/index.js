const path = require('path');

const POLLING_PLUGINS = new Set(['activity', 'dotfiles', 'spotify', 'vitals', 'clipboard', 'github', 'wellness', 'weather']);

class PluginManager {
  constructor(ctx) {
    this.ctx = ctx;
    this.loaded = new Map();
  }

  async _loadOne(name) {
    if (this.loaded.has(name)) return;
    const cfg = this.ctx.config.plugins?.[name];
    if (!cfg || !cfg.enabled) return;
    try {
      const mod = require(path.join(__dirname, `${name}.js`));
      if (typeof mod.init === 'function') {
        await mod.init(this.ctx);
      }
      this.loaded.set(name, mod);
      console.log(`[Plugins] Loaded ${name}`);
    } catch (err) {
      console.error(`[Plugins] Failed to load ${name}:`, err.message);
    }
  }

  async initAll() {
    const order = Array.isArray(this.ctx.config.initOrder)
      ? this.ctx.config.initOrder
      : Object.keys(this.ctx.config.plugins || {});
    for (const name of order) {
      await this._loadOne(name);
    }
  }

  pausePolling() {
    for (const name of POLLING_PLUGINS) {
      const mod = this.loaded.get(name);
      if (!mod) continue;
      try {
        mod.destroy?.();
      } catch (err) {
        console.error(`[Plugins] Pause ${name} failed:`, err.message);
      }
      this.loaded.delete(name);
    }
  }

  async resumePolling() {
    const order = Array.isArray(this.ctx.config.initOrder)
      ? this.ctx.config.initOrder
      : Array.from(POLLING_PLUGINS);
    for (const name of order) {
      if (POLLING_PLUGINS.has(name)) {
        await this._loadOne(name);
      }
    }
  }

  destroyAll() {
    for (const [name, mod] of this.loaded.entries()) {
      try {
        mod.destroy?.();
      } catch (err) {
        console.error(`[Plugins] Destroy ${name} failed:`, err.message);
      }
    }
    this.loaded.clear();
  }
}

module.exports = PluginManager;
