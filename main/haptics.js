const path = require('path');
const { spawn } = require('child_process');

function createHaptics({ app, ensureCompiledHelper, rootDir, isShuttingDown }) {
  let hapticProc = null;
  let hapticInitPromise = null;
  let lastHapticAt = 0;

  function initHapticHelper() {
    if (process.platform !== 'darwin') return Promise.resolve(null);
    if (hapticProc && !hapticProc.killed && hapticProc.stdin && !hapticProc.stdin.destroyed) {
      return Promise.resolve(hapticProc);
    }
    if (hapticInitPromise) return hapticInitPromise;
    const src = path.join(rootDir, 'helpers', 'haptic.swift');
    hapticInitPromise = ensureCompiledHelper(src, 'haptic', app.getPath('userData'))
      .then((binPath) => {
        if (!binPath || isShuttingDown()) return null;
        const proc = spawn(binPath, [], { stdio: ['pipe', 'ignore', 'ignore'] });
        proc.stdin?.on('error', () => {});
        proc.on('exit', () => {
          if (hapticProc === proc) hapticProc = null;
        });
        proc.on('error', () => {
          if (hapticProc === proc) hapticProc = null;
        });
        hapticProc = proc;
        return proc;
      })
      .catch((err) => {
        console.error('[haptic] startup failed:', err.message);
        return null;
      })
      .finally(() => {
        hapticInitPromise = null;
      });
    return hapticInitPromise;
  }

  function triggerHaptic(pattern = 'alignment') {
    if (process.platform !== 'darwin' || isShuttingDown()) return;
    const now = Date.now();
    if (now - lastHapticAt < 40) return;
    lastHapticAt = now;
    const clean = pattern === 'level' || pattern === 'generic' ? pattern : 'alignment';
    if (hapticProc && !hapticProc.killed && hapticProc.stdin && !hapticProc.stdin.destroyed) {
      try {
        hapticProc.stdin.write(clean + '\n');
      } catch {}
    } else {
      initHapticHelper()
        .then((proc) => {
          if (proc && !proc.killed && proc.stdin && !proc.stdin.destroyed) {
            try { proc.stdin.write(clean + '\n'); } catch {}
          }
        })
        .catch(() => {});
    }
  }

  function stopHapticHelper() {
    if (hapticProc && !hapticProc.killed) {
      try { hapticProc.kill(); } catch {}
    }
    hapticProc = null;
  }

  return { initHapticHelper, triggerHaptic, stopHapticHelper };
}

module.exports = { createHaptics };
