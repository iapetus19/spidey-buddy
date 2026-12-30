const fs = require('fs');
const path = require('path');

const VALID_SUITS = new Set([
  'classic', 'symbiote', 'noir', 'scarlet', 'mk2', 'secret-war', 'stark',
  'negative', 'insulated', 'punk', 'fear-itself', 'big-time', 'mk3',
  '2099-black', 'iron-spider', 'velocity', 'mk4', 'spirit', '2099-white', 'vintage',
]);

function createSuitsNight({
  app,
  state,
  closePanels,
  setInteractive,
  sendToRenderer,
  pushState,
  isSuppressed,
  isWebSaverActive,
  stopWebSaver,
}) {
  function getSuitPrefsPath() {
    return path.join(app.getPath('userData'), 'prefs.json');
  }

  function getNightDateKey(d = new Date()) {
    const y = d.getFullYear();
    const mo = String(d.getMonth() + 1).padStart(2, '0');
    const da = String(d.getDate()).padStart(2, '0');
    return `${y}-${mo}-${da}`;
  }

  function loadSuitPrefs() {
    try {
      const p = getSuitPrefsPath();
      if (fs.existsSync(p)) {
        const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
        if (parsed && typeof parsed.suit === 'string' && VALID_SUITS.has(parsed.suit)) {
          state.suit = parsed.suit;
        }
        if (parsed && typeof parsed.nightPromptedDate === 'string') {
          state.nightPromptedDate = parsed.nightPromptedDate;
        }
      }
    } catch {}
  }

  function saveSuitPrefs() {
    try {
      const p = getSuitPrefsPath();
      fs.mkdirSync(path.dirname(p), { recursive: true });
      let prev = {};
      if (fs.existsSync(p)) {
        try { prev = JSON.parse(fs.readFileSync(p, 'utf8')) || {}; } catch {}
      }
      prev.suit = state.suit;
      prev.nightPromptedDate = state.nightPromptedDate;
      fs.writeFileSync(p, JSON.stringify(prev, null, 2), 'utf8');
    } catch {}
  }

  function triggerNightCheckin(manual = false) {
    if (isSuppressed()) return;
    if (isWebSaverActive()) stopWebSaver(false);
    closePanels();
    state.nightMode = 'ask';
    if (!manual) {
      state.nightPromptedDate = getNightDateKey();
      saveSuitPrefs();
    }
    setInteractive(true);
    sendToRenderer('buddy:event', { type: 'night', phase: 'ask' });
    pushState(true);
  }

  function setNightMode(mode) {
    const valid = new Set(['none', 'ask', 'batman', 'bed']);
    const next = valid.has(mode) ? mode : 'none';
    if (next === 'ask') {
      triggerNightCheckin(true);
      return;
    }
    closePanels();
    state.nightMode = next;
    setInteractive(false);
    sendToRenderer('buddy:event', { type: 'night', phase: next === 'none' ? 'wake' : next });
    pushState(true);
  }

  function checkMidnightRoutine() {
    if (isSuppressed()) return;
    const now = new Date();
    const hour = now.getHours();

    if (hour >= 5 && state.nightMode === 'batman') {
      setNightMode('none');
      return;
    }

    if (hour >= 0 && hour < 4) {
      const todayKey = getNightDateKey(now);
      if (state.nightPromptedDate === todayKey) return;
      if (state.nightMode !== 'none') return;
      if (isWebSaverActive() || state.pomo.active || state.aiOpen || state.suitsOpen || state.grabbed || state.dragActive) {
        return;
      }
      triggerNightCheckin(false);
    }
  }

  function handleNightPowerEvent(kind) {
    if (kind === 'suspend') {
      if (state.nightMode === 'ask') {
        state.nightMode = 'none';
        pushState(true);
      }
      return;
    }
    if (kind === 'wake') {
      if (state.nightMode === 'bed') {
        setNightMode('none');
      } else if (state.nightMode === 'batman' && new Date().getHours() >= 5) {
        setNightMode('none');
      }
    }
  }

  function setSuit(id, { temporary = false } = {}) {
    if (id === null && temporary) {
      state.tempSuit = null;
      pushState(true);
      return true;
    }
    const clean = String(id || '').trim();
    if (!VALID_SUITS.has(clean)) return false;
    if (temporary) {
      state.tempSuit = clean;
    } else {
      state.suit = clean;
      state.tempSuit = null;
      saveSuitPrefs();
    }
    pushState(true);
    return true;
  }

  return {
    VALID_SUITS,
    getNightDateKey,
    loadSuitPrefs,
    saveSuitPrefs,
    triggerNightCheckin,
    setNightMode,
    checkMidnightRoutine,
    handleNightPowerEvent,
    setSuit,
  };
}

module.exports = { createSuitsNight, VALID_SUITS };
