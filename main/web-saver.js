const INNOCENT_WHISTLE_LINES = [
  '♪ *whistles innocently* ♪',
  'Web? What web?! ♪',
  'Wasn’t me… just checking the ceiling!',
  '♪ Nothing to see here… ♪',
  'Just dusting for bugs… ♪',
];

function createWebSaver({
  getWin,
  state,
  config,
  screen,
  powerMonitor,
  isSuppressed,
  isShuttingDown,
  closePanels,
  setInteractive,
  sendToRenderer,
  pushState,
  setTemporaryExpression,
}) {
  let webSaverActive = false;
  let webSaverPoll = null;
  let webSaverCooldownUntil = 0;
  let webSaverExprTimer = null;

  function isWebSaverActive() {
    return webSaverActive;
  }

  function canAutoStartWebSaver() {
    if (webSaverActive || isSuppressed()) return false;
    if (Date.now() < webSaverCooldownUntil) return false;
    if (state.pomo.active || state.aiOpen || state.suitsOpen || state.grabbed || state.dragActive) return false;
    if (state.agents.some((a) => a.status === 'waiting')) return false;
    const threshold = Number(config.timers?.webSaverAfterSeconds ?? 300);
    if (!Number.isFinite(threshold) || threshold <= 0) return false;
    return powerMonitor.getSystemIdleTime() >= threshold;
  }

  function startWebSaver(manual = false) {
    if (webSaverActive || isSuppressed()) return;
    webSaverActive = true;
    clearTimeout(webSaverExprTimer);
    const win = getWin();
    if (process.platform === 'darwin' && win && !win.isDestroyed()) {
      try { win.setVibrancy('popover', { animationDuration: 550 }); } catch {}
    }
    closePanels();
    setInteractive(false);
    sendToRenderer('buddy:event', { type: 'web-saver', phase: 'start' });
    pushState(true);

    const armAt = Date.now() + (manual ? 1500 : 300);
    let armed = false;
    let startCursor = screen.getCursorScreenPoint();
    let peakIdle = manual ? 0 : powerMonitor.getSystemIdleTime();

    clearInterval(webSaverPoll);
    webSaverPoll = setInterval(() => {
      if (!webSaverActive || isSuppressed()) {
        clearInterval(webSaverPoll);
        webSaverPoll = null;
        return;
      }
      const now = Date.now();
      if (!armed) {
        if (now < armAt) return;
        armed = true;
        startCursor = screen.getCursorScreenPoint();
        peakIdle = powerMonitor.getSystemIdleTime();
        return;
      }
      const pt = screen.getCursorScreenPoint();
      const moved = Math.hypot(pt.x - startCursor.x, pt.y - startCursor.y) > 8;
      const curIdle = powerMonitor.getSystemIdleTime();
      if (curIdle > peakIdle) peakIdle = curIdle;
      const inputReset = manual
        ? peakIdle >= 1 && curIdle < peakIdle
        : curIdle < 2 || curIdle < peakIdle;

      if (moved || inputReset) {
        stopWebSaver(true);
      }
    }, 90);
  }

  function stopWebSaver(caught = true) {
    if (!webSaverActive) return;
    webSaverActive = false;
    clearInterval(webSaverPoll);
    const win = getWin();
    if (process.platform === 'darwin' && win && !win.isDestroyed()) {
      try {
        win.setVibrancy(null, { animationDuration: 260 });
        win.setBackgroundColor('#00000000');
      } catch {}
    }
    webSaverPoll = null;
    clearTimeout(webSaverExprTimer);
    webSaverCooldownUntil = Date.now() + 15000;

    if (caught) {
      const line = INNOCENT_WHISTLE_LINES[Math.floor(Math.random() * INNOCENT_WHISTLE_LINES.length)];
      setTemporaryExpression('shock', 1350);
      webSaverExprTimer = setTimeout(() => {
        if (!isShuttingDown() && !webSaverActive) {
          setTemporaryExpression('sweat', 4750);
        }
      }, 1250);
      sendToRenderer('buddy:event', { type: 'web-saver', phase: 'caught', line });
    } else {
      sendToRenderer('buddy:event', { type: 'web-saver', phase: 'abort' });
    }
    pushState(true);
  }

  return {
    isWebSaverActive,
    canAutoStartWebSaver,
    startWebSaver,
    stopWebSaver,
  };
}

module.exports = { createWebSaver };
