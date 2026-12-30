function createFullscreen({
  getWin,
  state,
  resolveTargetDisplay,
  isShuttingDown,
  isHibernated,
  stopWebSaver,
  closeQwenBar,
  closePanels,
  setInteractive,
  applyOverlayFlags,
}) {
  let fullscreenDisplays = new Set();
  let fullscreenAllDisplays = false;
  let hidden = false;

  function isTargetDisplayFullscreen() {
    if (fullscreenAllDisplays) return true;
    const { display } = resolveTargetDisplay();
    return fullscreenDisplays.has(display.id);
  }

  function syncFullscreenVisibility() {
    const win = getWin();
    if (isShuttingDown() || isHibernated() || !win || win.isDestroyed()) return;
    const shouldHide = isTargetDisplayFullscreen();
    if (shouldHide && !hidden) {
      stopWebSaver(false);
      hidden = true;
      if (state.aiOpen) closeQwenBar();
      closePanels();
      setInteractive(false);
      win.hide();
    } else if (!shouldHide && hidden) {
      hidden = false;
      applyOverlayFlags();
      win.showInactive();
    }
  }

  function updateFullscreenState(displays, allDisplays) {
    fullscreenDisplays = new Set(Array.isArray(displays) ? displays.map(Number) : []);
    fullscreenAllDisplays = Boolean(allDisplays);
    syncFullscreenVisibility();
  }

  function isFullscreenHidden() {
    return hidden;
  }

  function setFullscreenHidden(v) {
    hidden = Boolean(v);
  }

  return {
    isTargetDisplayFullscreen,
    syncFullscreenVisibility,
    updateFullscreenState,
    isFullscreenHidden,
    setFullscreenHidden,
  };
}

module.exports = { createFullscreen };
