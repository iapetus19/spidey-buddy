const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

function createDragSnag({
  app,
  config,
  state,
  rootDir,
  ensureCompiledHelper,
  getBus,
  resolveTargetDisplay,
  sendToRenderer,
  pushState,
  setInteractive,
  endSelfDrag,
  updateFullscreenState,
  isSuppressed,
  isShuttingDown,
  isSelfDragActive,
  getLastSelfDragEndedAt,
  getLastDirectDropAt,
}) {
  let dragProc = null;
  let dragReleaseTimer = null;
  const pendingSnags = new Map();
  let pendingSnagSeq = 0;

  function cleanupPendingSnag(id) {
    const entry = pendingSnags.get(id);
    if (!entry) return;
    pendingSnags.delete(id);
    clearTimeout(entry.timer);
    entry.cleanupTemp();
  }

  function commitPendingSnag(id) {
    const entry = pendingSnags.get(id);
    if (!entry) return;
    pendingSnags.delete(id);
    clearTimeout(entry.timer);

    if (Date.now() - getLastDirectDropAt() < 550) {
      entry.cleanupTemp();
      return;
    }

    const bus = getBus();
    const { paths, tempFile, text } = entry;
    if (paths.length > 0) {
      bus.emit('shelf:action', { action: 'add-files', payload: { paths, silent: true } });
    } else if (tempFile && fs.existsSync(tempFile)) {
      bus.emit('shelf:action', {
        action: 'add-files',
        payload: { paths: [tempFile], silent: true, cleanupSource: true },
      });
    } else if (text) {
      bus.emit('shelf:action', { action: 'add-text', payload: { text, silent: true } });
    }
  }

  function handleMidAirSnag(msg) {
    if (!msg) return;
    const cleanupTemp = () => {
      if (msg.tempFile && fs.existsSync(msg.tempFile)) {
        try { fs.unlinkSync(msg.tempFile); } catch {}
      }
    };

    if (
      isSuppressed() ||
      isSelfDragActive() ||
      Date.now() - getLastSelfDragEndedAt() < 900 ||
      state.grabbed ||
      state.aiOpen ||
      state.suitsOpen ||
      state.nightMode === 'bed' ||
      state.nightMode === 'ask'
    ) {
      cleanupTemp();
      return;
    }

    setTimeout(() => {
      if (Date.now() - getLastDirectDropAt() < 550) {
        cleanupTemp();
        return;
      }

      const { display } = resolveTargetDisplay();
      const b = display.bounds;
      const x = Number(msg.x);
      const y = Number(msg.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        cleanupTemp();
        return;
      }
      const insideDisplay = x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height;
      if (!insideDisplay) {
        cleanupTemp();
        return;
      }

      const paths = Array.isArray(msg.paths)
        ? msg.paths.filter((p) => typeof p === 'string' && fs.existsSync(p))
        : [];
      const tempFile =
        typeof msg.tempFile === 'string' && msg.tempFile && fs.existsSync(msg.tempFile)
          ? msg.tempFile
          : '';
      const text = typeof msg.text === 'string' ? msg.text.trim() : '';

      if (!paths.length && !tempFile && !text) return;

      let snagKind = msg.kind || 'file';
      if (paths.length > 0) {
        const ext = path.extname(paths[0]).toLowerCase();
        snagKind = ['.png', '.jpg', '.jpeg', '.webp', '.heic', '.gif', '.tiff', '.bmp'].includes(ext)
          ? 'image'
          : 'file';
      } else if (tempFile) {
        snagKind = 'image';
      } else {
        snagKind = 'text';
      }

      const id = `snag-${++pendingSnagSeq}`;
      const timer = setTimeout(() => cleanupPendingSnag(id), 1200);
      pendingSnags.set(id, { paths, tempFile, text, cleanupTemp, timer });

      sendToRenderer('buddy:event', {
        type: 'web-snag-query',
        id,
        x,
        y,
        kind: snagKind,
      });
    }, 95);
  }

  function setDragState(active, kind = 'file') {
    clearTimeout(dragReleaseTimer);
    if (active) {
      if (isSelfDragActive() || state.grabbed) return;
      state.dragActive = true;
      state.dragKind = kind || 'file';
      sendToRenderer('buddy:drag', { active: true, kind: state.dragKind });
      pushState();
    } else {
      endSelfDrag();
      dragReleaseTimer = setTimeout(() => {
        state.dragActive = false;
        sendToRenderer('buddy:drag', { active: false, kind: state.dragKind });
        if (!state.menu && !state.pomoOpen && !state.shelfOpen && !state.flowPrompt && !state.aiOpen) {
          setInteractive(false);
        }
        pushState();
      }, 180);
    }
  }

  async function startDragWatcher() {
    if (process.platform !== 'darwin' || config.shelf?.dragWatchEnabled === false) return;
    const src = path.join(rootDir, 'helpers', 'drag-watch.swift');
    const binPath = await ensureCompiledHelper(src, 'drag-watch', app.getPath('userData'));
    if (!binPath || isShuttingDown()) return;

    dragProc = spawn(binPath, [], { stdio: ['pipe', 'pipe', 'pipe'] });
    let buffer = '';

    dragProc.stdout.on('data', (chunk) => {
      buffer += chunk.toString();
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const msg = JSON.parse(line);
          if (msg.type === 'fullscreen') {
            updateFullscreenState(msg.displays, msg.allDisplays);
          } else if (msg.type === 'drag-snag') {
            handleMidAirSnag(msg);
          } else {
            setDragState(Boolean(msg.dragging), msg.kind || 'file');
          }
        } catch {}
      }
    });

    dragProc.stderr.on('data', (d) => {
      console.error('[drag-watch]', d.toString().trim());
    });

    dragProc.on('exit', () => {
      dragProc = null;
    });
  }

  function stopDragWatcher() {
    if (!dragProc) return;
    try { dragProc.kill(); } catch {}
    dragProc = null;
  }

  function clearDragTimers() {
    clearTimeout(dragReleaseTimer);
    dragReleaseTimer = null;
  }

  return {
    cleanupPendingSnag,
    commitPendingSnag,
    handleMidAirSnag,
    setDragState,
    startDragWatcher,
    stopDragWatcher,
    clearDragTimers,
  };
}

module.exports = { createDragSnag };
