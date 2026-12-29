const fs = require('fs');
const os = require('os');
const path = require('path');

function formatDuration(ms) {
  const totalMin = Math.max(0, Math.round(ms / 60000));
  if (totalMin < 1) return 'less than a minute';
  if (totalMin < 60) return `${totalMin}m`;
  const totalHours = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  if (totalHours < 24) {
    return mins > 0 ? `${totalHours}h ${mins}m` : `${totalHours}h`;
  }
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
}

class SessionStore {
  constructor(userDataPath) {
    this.filePath = path.join(userDataPath, 'session.json');
    this.data = this._load();
  }

  _load() {
    try {
      if (fs.existsSync(this.filePath)) {
        const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch {}
    return { lastActiveAt: 0, lastSleepAt: 0, lastReason: '' };
  }

  _save() {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      fs.writeFileSync(this.filePath, JSON.stringify(this.data, null, 2), 'utf8');
    } catch {}
  }

  markActive() {
    this.data.lastActiveAt = Date.now();
    this._save();
  }

  markSleep(reason = 'sleep') {
    const now = Date.now();
    this.data.lastSleepAt = now;
    this.data.lastActiveAt = now;
    this.data.lastReason = reason;
    this._save();
  }

  buildGreeting(trigger = 'wake', overrideMinutes = null) {
    if (typeof overrideMinutes === 'number' && Number.isFinite(overrideMinutes)) {
      const label = formatDuration(overrideMinutes * 60000);
      return {
        awayMs: overrideMinutes * 60000,
        text: `Hi! Opening your Mac after ${label} — welcome back!`,
      };
    }

    const now = Date.now();
    const refTs = Math.max(this.data.lastSleepAt || 0, this.data.lastActiveAt || 0);

    if (!refTs) {
      const upMs = Math.max(60000, os.uptime() * 1000);
      return {
        awayMs: upMs,
        text: `Hi! Mac's been up ${formatDuration(upMs)} — I'm on watch!`,
      };
    }

    const awayMs = Math.max(0, now - refTs);
    const label = formatDuration(awayMs);

    if (awayMs < 60000) {
      return {
        awayMs,
        text: trigger === 'boot' ? 'Hi! Fresh launch — ready to swing!' : 'Hi! Quick blink — welcome back!',
      };
    }

    if (trigger === 'boot') {
      return {
        awayMs,
        text: `Hi! Back after ${label} — fresh boot!`,
      };
    }

    return {
      awayMs,
      text: `Hi! Opening your Mac after ${label} — welcome back!`,
    };
  }
}

module.exports = { SessionStore, formatDuration };
