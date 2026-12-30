const { app, BrowserWindow, Menu, globalShortcut, screen, powerMonitor, ipcMain, shell } = require('electron');
const { execFile, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const EventBus = require('./core/event-bus');
const EventServer = require('./core/server');
const Aerospace = require('./core/aerospace');
const AIAgent = require('./core/ai-agent');
const { ensureCompiledHelper } = require('./core/swift-helper');
const { SessionStore } = require('./core/session-store');
const PluginManager = require('./plugins/index');
const config = require('./plugins/config');

// Never let an uncaught error spawn a blocking Electron modal behind the fullscreen overlay.
function handleSafeMainError(kind, err) {
  const msg = err && err.message ? err.message : String(err || 'Unexpected error');
  console.error(`[Safety:${kind}]`, err?.stack || msg);
  try {
    if (typeof closePanels === 'function') closePanels();
    if (typeof setInteractive === 'function') setInteractive(false);
    if (typeof win !== 'undefined' && win && !win.isDestroyed()) {
      win.setIgnoreMouseEvents(true, { forward: true });
    }
    if (typeof talk === 'function') {
      talk('Whoa, tripped over a web! Recovered.', 'sweat', 2600);
    }
  } catch {}
}

process.on('uncaughtException', (err) => handleSafeMainError('uncaughtException', err));
process.on('unhandledRejection', (reason) => handleSafeMainError('unhandledRejection', reason));

const MOOD_ALIASES = {
  normal: 'neutral',
  study: 'focused',
  surprised: 'shock',
  sleep: 'sleepy',
  sad: 'sweat',
  symbiote: 'venom',
};

const VALID_EXPRESSIONS = new Set([
  'neutral',
  'happy',
  'starry',
  'heart',
  'focused',
  'shock',
  'dizzy',
  'sleepy',
  'sweat',
  'celebrate',
  'music',
  'thinking',
  'venom',
]);

const VALID_ACCESSORIES = new Set(['glasses', 'headphones', 'wrench', 'coffee']);
const VALID_POSTURES = new Set(['hang', 'patrol', 'corner', 'perch']);
const SKETCHYBAR_PATHS = ['/opt/homebrew/bin/sketchybar', '/usr/local/bin/sketchybar'];

let win = null;
let bus = null;
let server = null;
let aerospace = null;
let aiAgent = null;
let pluginManager = null;
let sessionStore = null;
let heartbeatInterval = null;
let isHibernated = false;
let lastGreetAt = 0;
let pendingBootWelcome = null;
let dragProc = null;
let dragReleaseTimer = null;
let syncDisplayTimer = null;
let fullscreenDisplays = new Set();
let fullscreenAllDisplays = false;
let isFullscreenHidden = false;
let webSaverActive = false;
let webSaverPoll = null;
let webSaverCooldownUntil = 0;
let webSaverExprTimer = null;

let lastInteractive = false;
let lastStateJson = '';
let lastCursorX = -9999;
let lastCursorY = -9999;
let lastCursorMoveAt = 0;
let statusInterval = null;
let cursorInterval = null;
let sayTimer = null;
let exprTimer = null;
let shuttingDown = false;
let hapticProc = null;
let hapticInitPromise = null;
let lastHapticAt = 0;

function initHapticHelper() {
  if (process.platform !== 'darwin') return Promise.resolve(null);
  if (hapticProc && !hapticProc.killed && hapticProc.stdin && !hapticProc.stdin.destroyed) {
    return Promise.resolve(hapticProc);
  }
  if (hapticInitPromise) return hapticInitPromise;
  const src = path.join(__dirname, 'helpers', 'haptic.swift');
  hapticInitPromise = ensureCompiledHelper(src, 'haptic', app.getPath('userData'))
    .then((binPath) => {
      if (!binPath || shuttingDown) return null;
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
  if (process.platform !== 'darwin' || shuttingDown) return;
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
let selfDragActive = false;
let selfDragStartedAt = 0;
let selfDragIgnoreTimer = null;
let lastSelfDragEndedAt = 0;
let lastDirectDropAt = 0;
let preferredDisplayId = null;

const state = {
  expression: 'neutral',
  pinnedExpression: null,
  manualAccessories: new Set(),
  posture: config.ui.defaultPosture || 'hang',
  menu: false,
  pomoOpen: false,
  spotifyOpen: false,
  suitsOpen: false,
  suit: 'classic',
  tempSuit: null,
  nightMode: 'none', // 'none' | 'ask' | 'batman' | 'bed'
  nightPromptedDate: '',
  weather: {
    available: false,
    tempC: null,
    mode: 'normal',
    label: '',
    city: '',
    override: false,
    gearEnabled: true,
  },
  shelfOpen: false,
  clipboardOpen: false,
  githubOpen: false,
  flowPrompt: false,
  aiOpen: false,
  aiBusy: false,
  grabbed: false,
  shelfCount: 0,
  dragActive: false,
  dragKind: 'file',
  say: '',
  sayUntil: 0,
  exprUntil: 0,
  idleSeconds: 0,
  activeInput: false,
  typing: false,
  isCodingApp: false,
  focusedApp: '',
  workspace: '',
  aeroMode: 'main',
  mediaPlaying: false,
  mediaTitle: '',
  spotify: {
    running: false,
    playing: false,
    state: 'stopped',
    title: '',
    artist: '',
    album: '',
    artworkUrl: '',
    durationSec: 0,
    positionSec: 0,
    spotifyUrl: '',
  },
  terminalStatus: null,
  agents: [],
  vitals: { memoryPressure: 1, onBattery: false, charging: true, charged: true, batteryPct: 100, ecoMode: false },
  github: { available: false, prs: [], runs: [] },
  displayIndex: 1,
  displayCount: 1,
  isInternalDisplay: true,
  pomo: {
    active: false,
    paused: false,
    phase: 'idle', // 'idle' | 'work' | 'break'
    workMinutes: config.timers.focusMinutes || 25,
    breakMinutes: config.timers.breakMinutes || 5,
    autoRepeat: true,
    cycle: 1,
    endAt: 0,
    remainingMs: 0,
  },
};

function normalizeExpression(raw) {
  if (typeof raw !== 'string') return null;
  const key = raw.trim().toLowerCase();
  const mapped = MOOD_ALIASES[key] || key;
  return VALID_EXPRESSIONS.has(mapped) ? mapped : null;
}

function sendToRenderer(channel, payload) {
  if (!win || win.isDestroyed()) return;
  win.webContents.send(channel, payload);
}

function endSelfDrag() {
  if (!selfDragActive) return;
  selfDragActive = false;
  lastSelfDragEndedAt = Date.now();
  clearTimeout(selfDragIgnoreTimer);
  selfDragIgnoreTimer = null;
  sendToRenderer('buddy:event', { type: 'self-drag', active: false });
}

function setInteractive(active) {
  const next = Boolean(active);
  if (selfDragActive && next) return;
  if ((state.aiOpen || state.grabbed) && !next) return;
  if (!win || win.isDestroyed() || next === lastInteractive) return;
  lastInteractive = next;
  win.setIgnoreMouseEvents(!next, { forward: true });
}

function resolveTargetDisplay() {
  const all = screen.getAllDisplays();
  const primary = screen.getPrimaryDisplay();
  let chosen = primary;

  if (preferredDisplayId !== null) {
    const found = all.find((d) => d.id === preferredDisplayId);
    if (found) {
      chosen = found;
    } else {
      preferredDisplayId = null;
    }
  }

  const index = Math.max(0, all.findIndex((d) => d.id === chosen.id)) + 1;
  return { display: chosen, index, count: all.length, isPrimary: chosen.id === primary.id };
}

function openQwenBar() {
  if (!win || win.isDestroyed()) return;
  closePanels();
  state.aiOpen = true;
  win.setFocusable(true);
  lastInteractive = true;
  win.setIgnoreMouseEvents(false);
  win.focus();
  sendToRenderer('buddy:ai', { open: true, model: config.ai?.model || 'qwen3.5:9b' });
  pushState();
}

function closeQwenBar() {
  if (!win || win.isDestroyed()) return;
  state.aiOpen = false;
  state.aiBusy = false;
  aiAgent?.cancelActive();
  win.blur();
  win.setFocusable(false);
  lastInteractive = false;
  win.setIgnoreMouseEvents(true, { forward: true });
  sendToRenderer('buddy:ai', { open: false, busy: false });
  pushState();
}

function getSketchyBarHeight() {
  const bin = SKETCHYBAR_PATHS.find((p) => fs.existsSync(p));
  if (!bin) return Promise.resolve(config.ui.fallbackBarHeight);
  return new Promise((resolve) => {
    execFile(bin, ['--query', 'bar'], { timeout: 1000 }, (err, stdout) => {
      if (err || !stdout) return resolve(config.ui.fallbackBarHeight);
      try {
        const parsed = JSON.parse(stdout);
        const h = Number(parsed.height);
        resolve(Number.isFinite(h) && h > 0 ? h : config.ui.fallbackBarHeight);
      } catch {
        resolve(config.ui.fallbackBarHeight);
      }
    });
  });
}

async function buildMetrics() {
  const { display, index, count, isPrimary } = resolveTargetDisplay();
  const rawBarHeight = await getSketchyBarHeight();
  const safeTop = Math.max(0, display.workArea.y - display.bounds.y);
  const barHeight = Math.max(rawBarHeight, safeTop);

  state.displayIndex = index;
  state.displayCount = count;
  state.isInternalDisplay = Boolean(display.internal);

  return {
    displayId: display.id,
    displayIndex: index,
    displayCount: count,
    isPrimary,
    isInternal: Boolean(display.internal),
    bounds: display.bounds,
    workArea: display.workArea,
    barHeight,
    edgePadding: config.ui.edgePadding,
    hangThreadLength: config.ui.hangThreadLength,
    defaultPosture: config.ui.defaultPosture || 'hang',
    requireOptionToClick: Boolean(config.interaction.requireOptionToClick),
    motion: config.motion,
    pomodoroPresets: config.timers.pomodoroPresets || [
      { label: '25 + 5', work: 25, rest: 5 },
      { label: '45 + 15', work: 45, rest: 15 },
      { label: '50 + 10', work: 50, rest: 10 },
      { label: '15 + 3', work: 15, rest: 3 },
    ],
  };
}

function getPomoRemainingMs(now = Date.now()) {
  const p = state.pomo;
  if (!p.active) return 0;
  if (p.paused) return Math.max(0, p.remainingMs);
  return Math.max(0, p.endAt - now);
}

function formatClock(sec) {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function startPomodoro({ workMinutes, breakMinutes, autoRepeat, phase = 'work' } = {}) {
  const w = Math.max(1, Math.min(180, Number(workMinutes) || state.pomo.workMinutes || 25));
  const b = Math.max(
    0,
    Math.min(60, breakMinutes === undefined ? state.pomo.breakMinutes ?? 5 : Number(breakMinutes))
  );
  const repeat = autoRepeat === undefined ? state.pomo.autoRepeat : Boolean(autoRepeat);
  const mins = phase === 'break' ? Math.max(1, b || 5) : w;

  state.pomo = {
    active: true,
    paused: false,
    phase,
    workMinutes: w,
    breakMinutes: b,
    autoRepeat: repeat,
    cycle: 1,
    endAt: Date.now() + mins * 60000,
    remainingMs: mins * 60000,
  };
  state.flowPrompt = false;
  state.pinnedExpression = null;
  closePanels();
  setInteractive(false);

  if (phase === 'work') {
    talk(`Symbiote Focus: ${w}m (+${b}m rest)`, 'venom', 3000);
    sendToRenderer('buddy:event', { type: 'pomo-phase', phase: 'work' });
  } else {
    talk(`Break time! ${mins}m chill & swing`, 'celebrate', 3400);
    sendToRenderer('buddy:event', { type: 'pomo-phase', phase: 'break' });
  }
  pushState(true);
}

function transitionPomoPhase(skipped = false) {
  const p = state.pomo;
  if (!p.active) return;

  if (p.phase === 'work') {
    if (p.breakMinutes > 0) {
      p.phase = 'break';
      p.paused = false;
      p.endAt = Date.now() + p.breakMinutes * 60000;
      p.remainingMs = p.breakMinutes * 60000;
      state.flowPrompt = false;
      talk(
        skipped
          ? `Switched to ${p.breakMinutes}m rest — time to swing!`
          : `Work done! ${p.breakMinutes}m rest — stretch & swing!`,
        'celebrate',
        4500
      );
      sendToRenderer('buddy:event', { type: 'pomo-phase', phase: 'break' });
      pushState(true);
      return;
    }
    p.active = false;
    p.phase = 'idle';
    p.endAt = 0;
    p.remainingMs = 0;
    state.flowPrompt = true;
    talk('Focus block complete!', 'celebrate', 4500);
    sendToRenderer('buddy:event', { type: 'pomo-phase', phase: 'idle' });
    pushState(true);
    return;
  }

  // Ending break phase
  if (p.autoRepeat || skipped) {
    p.cycle += 1;
    p.phase = 'work';
    p.paused = false;
    p.endAt = Date.now() + p.workMinutes * 60000;
    p.remainingMs = p.workMinutes * 60000;
    talk(`Cycle ${p.cycle} — Venom focus (${p.workMinutes}m)!`, 'venom', 3400);
    sendToRenderer('buddy:event', { type: 'pomo-phase', phase: 'work' });
    pushState(true);
  } else {
    p.active = false;
    p.phase = 'idle';
    p.endAt = 0;
    p.remainingMs = 0;
    talk('Pomodoro complete! Great work.', 'happy', 4000);
    sendToRenderer('buddy:event', { type: 'pomo-phase', phase: 'idle' });
    pushState(true);
  }
}

function handlePomoAction(action, payload = {}) {
  const p = state.pomo;
  if (action === 'start') {
    return startPomodoro(payload);
  }
  if (action === 'pause') {
    if (!p.active || p.paused) return;
    p.remainingMs = getPomoRemainingMs();
    p.paused = true;
    talk('Timer paused.', 'thinking', 1800);
    return pushState(true);
  }
  if (action === 'resume') {
    if (!p.active || !p.paused) return;
    p.endAt = Date.now() + Math.max(1000, p.remainingMs);
    p.paused = false;
    talk(p.phase === 'work' ? 'Back in Venom focus.' : 'Back to break!', p.phase === 'work' ? 'venom' : 'happy', 2000);
    return pushState(true);
  }
  if (action === 'extend') {
    if (!p.active) return;
    const addMins = Math.max(1, Math.min(60, Number(payload?.minutes) || 5));
    if (p.paused) p.remainingMs += addMins * 60000;
    else p.endAt += addMins * 60000;
    talk(`+${addMins}m added.`, p.phase === 'work' ? 'venom' : 'happy', 2000);
    return pushState(true);
  }
  if (action === 'skip') {
    if (!p.active) return;
    return transitionPomoPhase(true);
  }
  if (action === 'stop') {
    p.active = false;
    p.paused = false;
    p.phase = 'idle';
    p.endAt = 0;
    p.remainingMs = 0;
    state.flowPrompt = false;
    closePanels();
    setInteractive(false);
    talk('Pomodoro stopped.', 'sweat', 2000);
    sendToRenderer('buddy:event', { type: 'pomo-phase', phase: 'idle' });
    return pushState(true);
  }
}

function getMergedAccessories(asleep, venomMode, breakMode, lowBattery) {
  const merged = new Set(state.manualAccessories);
  // In Venom focus mode, keep the sleek bare Symbiote mask unobstructed.
  if (!venomMode && !asleep && state.isCodingApp && !breakMode) {
    merged.add('glasses');
  }
  if (breakMode || state.mediaPlaying) {
    merged.add('headphones');
  }
  if (lowBattery) {
    merged.add('coffee');
  }
  if (state.aeroMode && state.aeroMode !== 'main') {
    merged.add('wrench');
  }
  return Array.from(merged);
}

function getPublicState() {
  const now = Date.now();
  const remMs = getPomoRemainingMs(now);
  const remSec = Math.ceil(remMs / 1000);
  const focusLeft = state.pomo.active ? Math.ceil(remSec / 60) : 0;
  const venomMode = Boolean(state.pomo.active && state.pomo.phase === 'work');
  const breakMode = Boolean(state.pomo.active && state.pomo.phase === 'break');

  const idle = Math.max(state.idleSeconds || 0, powerMonitor.getSystemIdleTime());
  const lowBattery =
    state.vitals.onBattery &&
    !state.vitals.charging &&
    state.vitals.batteryPct <= (config.vitals?.lowBatteryPct || 15);
  const waitingAgent = state.agents.some((a) => a.status === 'waiting');
  const thinkingAgent = state.aiBusy || state.agents.some((a) => a.status === 'thinking');
  const asleep =
    !webSaverActive &&
    !state.pomo.active &&
    !state.dragActive &&
    !state.aiOpen &&
    !state.grabbed &&
    !waitingAgent &&
    idle > config.timers.napAfterSeconds;

  let expression = 'neutral';
  if (state.grabbed) {
    expression = 'shock';
  } else if (state.dragActive) {
    expression = 'starry';
  } else if (waitingAgent || (state.aeroMode && state.aeroMode !== 'main')) {
    expression = 'shock';
  } else if (thinkingAgent) {
    expression = 'thinking';
  } else if (now < state.exprUntil) {
    expression = state.expression;
  } else if (state.pinnedExpression) {
    expression = state.pinnedExpression;
  } else if (venomMode) {
    expression = 'venom';
  } else if (breakMode) {
    expression = 'happy';
  } else if (webSaverActive) {
    expression = 'happy';
  } else if (state.vitals.memoryPressure >= 2) {
    expression = 'sweat';
  } else if (lowBattery || asleep) {
    expression = 'sleepy';
  } else if (state.mediaPlaying) {
    expression = 'music';
  } else if (state.typing && state.isCodingApp) {
    expression = 'focused';
  }

  const say = now < state.sayUntil ? state.say : '';

  return {
    expression,
    accessories: getMergedAccessories(asleep, venomMode, breakMode, lowBattery),
    venomMode,
    breakMode,
    pomo: {
      active: state.pomo.active,
      paused: state.pomo.paused,
      phase: state.pomo.phase,
      workMinutes: state.pomo.workMinutes,
      breakMinutes: state.pomo.breakMinutes,
      autoRepeat: state.pomo.autoRepeat,
      cycle: state.pomo.cycle,
      remainingSec: remSec,
      clock: formatClock(remSec),
    },
    posture: state.posture,
    menu: state.menu,
    pomoOpen: state.pomoOpen,
    spotifyOpen: state.spotifyOpen,
    suitsOpen: state.suitsOpen,
    suit: state.tempSuit || state.suit,
    savedSuit: state.suit,
    nightMode: state.nightMode,
    weather: state.weather,
    spotify: state.spotify,
    shelfOpen: state.shelfOpen,
    clipboardOpen: state.clipboardOpen,
    githubOpen: state.githubOpen,
    github: state.github,
    ecoMode: Boolean(state.vitals?.ecoMode && config.motion?.ecoPausePatrolOnBattery !== false),
    flowPrompt: state.flowPrompt,
    aiOpen: state.aiOpen,
    grabbed: state.grabbed,
    shelfCount: state.shelfCount,
    dragActive: state.dragActive,
    say,
    focusLeft,
    activeInput: state.activeInput,
    typing: state.typing,
    isCodingApp: state.isCodingApp,
    focusedApp: state.focusedApp,
    workspace: state.workspace,
    aeroMode: state.aeroMode,
    mediaPlaying: state.mediaPlaying,
    mediaTitle: state.mediaTitle,
    terminalStatus: state.terminalStatus,
    agents: state.agents,
    vitals: state.vitals,
    lowBattery,
    asleep,
    displayIndex: state.displayIndex,
    displayCount: state.displayCount,
    isInternalDisplay: state.isInternalDisplay,
  };
}

function pushState(force = false) {
  const pub = getPublicState();
  const json = JSON.stringify(pub);
  if (!force && json === lastStateJson) return;
  lastStateJson = json;
  sendToRenderer('buddy:state', pub);
}

function setTemporaryExpression(expr, ms = 4000) {
  const valid = normalizeExpression(expr);
  if (!valid) return;
  clearTimeout(exprTimer);
  state.expression = valid;
  if (ms > 0) {
    state.pinnedExpression = null;
    state.exprUntil = Date.now() + ms;
    exprTimer = setTimeout(() => pushState(), ms + 50);
  } else {
    state.pinnedExpression = valid;
    state.exprUntil = 0;
  }
  pushState();
}

function talk(text, expr = 'happy', ms = 3400) {
  state.say = String(text || '');
  state.sayUntil = Date.now() + ms;
  clearTimeout(sayTimer);
  sayTimer = setTimeout(() => pushState(), ms + 50);
  setTemporaryExpression(expr, ms);
}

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

  if (Date.now() - lastDirectDropAt < 550) {
    entry.cleanupTemp();
    return;
  }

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
    shuttingDown ||
    isHibernated ||
    isFullscreenHidden ||
    selfDragActive ||
    Date.now() - lastSelfDragEndedAt < 900 ||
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
    if (Date.now() - lastDirectDropAt < 550) {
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

    // Only stash & animate if renderer confirms release was inside Spidey's local proximity zone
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
    if (selfDragActive || state.grabbed) return;
    state.dragActive = true;
    state.dragKind = kind || 'file';
    sendToRenderer('buddy:drag', { active: true, kind: state.dragKind });
    pushState();
  } else {
    endSelfDrag();
    dragReleaseTimer = setTimeout(() => {
      state.dragActive = false;
      sendToRenderer('buddy:drag', { active: false, kind: state.dragKind });
      if (!state.menu && !state.pomoOpen && !state.shelfOpen && !state.clipboardOpen && !state.flowPrompt && !state.aiOpen) {
        setInteractive(false);
      }
      pushState();
    }, 180);
  }
}

function isTargetDisplayFullscreen() {
  if (fullscreenAllDisplays) return true;
  const { display } = resolveTargetDisplay();
  return fullscreenDisplays.has(display.id);
}

function syncFullscreenVisibility() {
  if (shuttingDown || isHibernated || !win || win.isDestroyed()) return;
  const shouldHide = isTargetDisplayFullscreen();
  if (shouldHide && !isFullscreenHidden) {
    stopWebSaver(false);
    isFullscreenHidden = true;
    if (state.aiOpen) closeQwenBar();
    closePanels();
    setInteractive(false);
    win.hide();
  } else if (!shouldHide && isFullscreenHidden) {
    isFullscreenHidden = false;
    applyOverlayFlags();
    win.showInactive();
  }
}

function updateFullscreenState(displays, allDisplays) {
  fullscreenDisplays = new Set(Array.isArray(displays) ? displays.map(Number) : []);
  fullscreenAllDisplays = Boolean(allDisplays);
  syncFullscreenVisibility();
}

async function startDragWatcher() {
  if (process.platform !== 'darwin' || config.shelf?.dragWatchEnabled === false) return;
  const src = path.join(__dirname, 'helpers', 'drag-watch.swift');
  const binPath = await ensureCompiledHelper(src, 'drag-watch', app.getPath('userData'));
  if (!binPath || shuttingDown) return;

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
  try {
    dragProc.kill();
  } catch {}
  dragProc = null;
}

function handleAccessoryEvent(payload) {
  const val = payload.value;
  if (val === 'none' || val === 'clear' || val === null) {
    state.manualAccessories.clear();
    return pushState();
  }
  if (Array.isArray(val)) {
    state.manualAccessories = new Set(val.filter((a) => VALID_ACCESSORIES.has(a)));
    return pushState();
  }
  if (typeof val === 'string' && VALID_ACCESSORIES.has(val)) {
    if (payload.enabled === false) {
      state.manualAccessories.delete(val);
    } else if (payload.enabled === true) {
      state.manualAccessories.add(val);
    } else if (state.manualAccessories.has(val)) {
      state.manualAccessories.delete(val);
    } else {
      state.manualAccessories.add(val);
    }
    pushState();
  }
}

function setPosture(nextPosture, opts = {}) {
  const valid = VALID_POSTURES.has(nextPosture) ? nextPosture : 'hang';
  state.posture = valid;
  pushState();
  sendToRenderer('buddy:event', { type: 'posture', value: valid, ...opts });
}

function clearTimers() {
  clearInterval(statusInterval);
  clearInterval(cursorInterval);
  clearInterval(heartbeatInterval);
  heartbeatInterval = null;
  clearTimeout(sayTimer);
  clearTimeout(exprTimer);
  clearTimeout(dragReleaseTimer);
  clearTimeout(syncDisplayTimer);
  statusInterval = null;
  cursorInterval = null;
  sayTimer = null;
  exprTimer = null;
  dragReleaseTimer = null;
  syncDisplayTimer = null;
}

function applyOverlayFlags() {
  if (!win || win.isDestroyed()) return;
  win.setAlwaysOnTop(true, 'status', 1);
  win.setVisibleOnAllWorkspaces(true, {
    visibleOnFullScreen: false,
    skipTransformProcessType: true,
  });
  if (!state.aiOpen && !state.grabbed) {
    lastInteractive = false;
    win.setIgnoreMouseEvents(true, { forward: true });
  }
}

async function syncDisplay() {
  if (!win || win.isDestroyed()) return;
  const metrics = await buildMetrics();
  applyOverlayFlags();
  win.setBounds(metrics.bounds);
  sendToRenderer('buddy:metrics', metrics);
  pushState(true);
  syncFullscreenVisibility();
}

function scheduleSyncDisplay(resetToPrimary = false) {
  if (resetToPrimary) preferredDisplayId = null;
  clearTimeout(syncDisplayTimer);
  syncDisplayTimer = setTimeout(() => {
    syncDisplay().catch((err) => console.error('[Display] sync failed:', err.message));
  }, 320);
}

async function hopDisplay(target = 'next') {
  const all = screen.getAllDisplays();
  if (all.length <= 1) {
    preferredDisplayId = null;
    return;
  }
  if (target === 'primary') {
    preferredDisplayId = null;
  } else {
    const cur = resolveTargetDisplay().display;
    const idx = all.findIndex((d) => d.id === cur.id);
    const next = all[(idx + 1) % all.length];
    preferredDisplayId = next.id === screen.getPrimaryDisplay().id ? null : next.id;
  }
  await syncDisplay();
  talk(`Swung to Display ${state.displayIndex}`, 'celebrate', 2000);
}

function createWindow(metrics) {
  win = new BrowserWindow({
    visualEffectState: "active",
    x: metrics.bounds.x,
    y: metrics.bounds.y,
    width: metrics.bounds.width,
    height: metrics.bounds.height,
    title: '',
    frame: false,
    transparent: true,
    hasShadow: false,
    backgroundColor: '#00000000',
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    closable: false,
    fullscreenable: false,
    skipTaskbar: true,
    focusable: false,
    acceptFirstMouse: true,
    alwaysOnTop: true,
    enableLargerThanScreen: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  applyOverlayFlags();
  win.setBounds(metrics.bounds);
  win.on('closed', () => {
    win = null;
  });
  return win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}

const VALID_SUITS = new Set([
  'classic', 'symbiote', 'noir', 'scarlet', 'mk2', 'secret-war', 'stark',
  'negative', 'insulated', 'punk', 'fear-itself', 'big-time', 'mk3',
  '2099-black', 'iron-spider', 'velocity', 'mk4', 'spirit', '2099-white', 'vintage',
]);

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
  if (shuttingDown || isHibernated || isFullscreenHidden) return;
  if (webSaverActive) stopWebSaver(false);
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
  if (shuttingDown || isHibernated || isFullscreenHidden) return;
  const now = new Date();
  const hour = now.getHours();

  // Auto-retire Batman mode in the morning (5 AM+)
  if (hour >= 5 && state.nightMode === 'batman') {
    setNightMode('none');
    return;
  }

  // After midnight (12:00 AM - 3:59 AM), prompt once per night when idle/free
  if (hour >= 0 && hour < 4) {
    const todayKey = getNightDateKey(now);
    if (state.nightPromptedDate === todayKey) return;
    if (state.nightMode !== 'none') return;
    if (webSaverActive || state.pomo.active || state.aiOpen || state.suitsOpen || state.grabbed || state.dragActive) {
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
    // Reopening the laptop lid after going to bed wakes Spidey right back up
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

function closePanels() {
  state.menu = false;
  state.pomoOpen = false;
  state.spotifyOpen = false;
  state.suitsOpen = false;
  state.shelfOpen = false;
  state.clipboardOpen = false;
  state.githubOpen = false;
  if (state.nightMode === 'ask') state.nightMode = 'none';
}

function registerCommandShortcut() {
  const primary = config.ai?.shortcut || 'Alt+Space';
  const fallback = config.ai?.fallbackShortcut || 'CommandOrControl+Shift+Space';
  const toggle = () => {
    if (state.aiOpen) closeQwenBar();
    else openQwenBar();
  };

  if (globalShortcut.register(primary, toggle)) {
    console.log(`[AI] Command bar shortcut registered: ${primary}`);
    return;
  }
  if (globalShortcut.register(fallback, toggle)) {
    console.log(`[AI] Command bar shortcut registered (fallback): ${fallback}`);
    return;
  }
  console.warn('[AI] Could not register global shortcut; open via Radial Menu → Qwen.');
}

function setupIpc() {
  ipcMain.on('buddy:ready', async () => {
    const metrics = await buildMetrics();
    sendToRenderer('buddy:metrics', metrics);
    pushState(true);
    bus.emit('clipboard:sync');
    if (pendingBootWelcome) {
      const greeting = pendingBootWelcome;
      pendingBootWelcome = null;
      setTimeout(() => triggerWelcomeRappel(greeting), 260);
    }
  });

  ipcMain.on('buddy:set-interactive', (_event, active) => {
    setInteractive(active);
  });

  ipcMain.on('buddy:pomo-action', (_event, action, payload) => {
    handlePomoAction(action, payload);
  });

  ipcMain.on('buddy:shelf-action', (_event, action, payload) => {
    if (action === 'add-files' || action === 'add-file-blobs' || action === 'add-text') {
      lastDirectDropAt = Date.now();
    }
    bus.emit('shelf:action', { action, payload });
  });

  ipcMain.on('buddy:clipboard-action', () => {});

  ipcMain.on('buddy:preset-action', (_event, name) => {
    closePanels();
    setInteractive(false);
    bus.emit('preset:run', { name });
  });

  ipcMain.on('buddy:open-external', (_event, rawUrl) => {
    if (typeof rawUrl === 'string' && /^https:\/\/(github\.com|www\.google\.com)\//i.test(rawUrl)) {
      shell.openExternal(rawUrl).catch(() => {});
    }
  });

  ipcMain.on('buddy:spotify-action', (_event, action) => {
    bus.emit('spotify:action', { action });
  });

  ipcMain.on('buddy:agent-action', (_event, action, payload) => {
    if (action === 'decide' && payload?.threadId) {
      bus.emit('agent:decide', {
        threadId: String(payload.threadId),
        decision: payload.decision === 'approved' ? 'approved' : 'denied',
      });
    } else if (action === 'dismiss' && payload?.threadId) {
      bus.emit('agent:dismiss', String(payload.threadId));
    }
  });

  ipcMain.on('buddy:ai-ask', (_event, prompt, opts) => {
    aiAgent?.ask(prompt, opts || {});
  });

  ipcMain.on('buddy:ai-confirm', (_event, id, approved) => {
    aiAgent?.resolveConfirmation(id, approved);
  });

  ipcMain.on('buddy:ai-close', () => {
    closeQwenBar();
  });

  ipcMain.on('buddy:start-drag', (event, id) => {
    let dragPayload = null;
    bus.emit('shelf:get-drag', id, (res) => {
      dragPayload = res;
    });
    if (!dragPayload || !dragPayload.file) return;

    selfDragActive = true;
    selfDragStartedAt = Date.now();
    sendToRenderer('buddy:event', { type: 'self-drag', active: true });

    const makeClickThrough = () => {
      if (selfDragActive && win && !win.isDestroyed()) {
        lastInteractive = false;
        win.setIgnoreMouseEvents(true, { forward: true });
      }
    };

    // Flip fullscreen overlay click-through so macOS drops land on Finder / Chrome / apps underneath
    clearTimeout(selfDragIgnoreTimer);
    selfDragIgnoreTimer = setTimeout(makeClickThrough, 16);

    try {
      event.sender.startDrag(dragPayload);
    } catch (err) {
      console.error('[shelf] startDrag error:', err.message);
      endSelfDrag();
      return;
    }

    makeClickThrough();
  });

  ipcMain.on('buddy:pick', (_event, action, payload) => {
    if (action === 'grab-start') {
      closePanels();
      state.grabbed = true;
      setInteractive(true);
      return pushState();
    }

    if (action === 'grab-end') {
      state.grabbed = false;
      if (payload?.posture && VALID_POSTURES.has(payload.posture)) {
        state.posture = payload.posture;
      }
      if (payload?.dizzy) {
        setTemporaryExpression('dizzy', 2400);
      } else if (payload?.snappedNotch) {
        setTemporaryExpression('happy', 1500);
      }
      pushState();
      return;
    }

    if (action === 'headpat') {
      setTemporaryExpression('heart', 2400);
      return;
    }

    if (action === 'sync-posture' && typeof payload === 'string' && VALID_POSTURES.has(payload)) {
      state.posture = payload;
      return pushState();
    }

    if (action === 'display-hop') {
      closePanels();
      hopDisplay('next').catch(() => {});
      return;
    }

    if (action === 'toggle') {
      if (state.aiOpen) {
        closeQwenBar();
        return;
      }
      const opening = !(state.menu || state.pomoOpen || state.spotifyOpen || state.suitsOpen || state.shelfOpen || state.clipboardOpen || state.githubOpen);
      closePanels();
      state.menu = opening;
      if (!opening) setInteractive(false);
      return pushState();
    }

    if (action === 'close-panels') {
      closePanels();
      setInteractive(false);
      return pushState();
    }

    if (action === 'qwen') {
      openQwenBar();
      return;
    }

    if (action === 'focus') {
      const opening = !state.pomoOpen;
      closePanels();
      state.pomoOpen = opening;
      if (!opening) setInteractive(false);
      return pushState(true);
    }

    if (action === 'spotify') {
      const opening = !state.spotifyOpen;
      closePanels();
      state.spotifyOpen = opening;
      if (!opening) setInteractive(false);
      return pushState(true);
    }

    if (action === 'suits') {
      const opening = !state.suitsOpen;
      closePanels();
      state.suitsOpen = opening;
      setInteractive(opening);
      return pushState(true);
    }

    if (action === 'set-suit') {
      const nextId = typeof payload === 'string' ? payload : payload?.id;
      if (state.nightMode === 'batman' || state.nightMode === 'ask') {
        state.nightMode = 'none';
      }
      if (setSuit(nextId, { temporary: false })) {
        sendToRenderer('buddy:event', { type: 'suit-changed', id: nextId });
      }
      return;
    }

    if (action === 'night-study') {
      state.nightPromptedDate = getNightDateKey();
      saveSuitPrefs();
      setNightMode('batman');
      return;
    }

    if (action === 'night-bed') {
      state.nightPromptedDate = getNightDateKey();
      saveSuitPrefs();
      setNightMode('bed');
      return;
    }

    if (action === 'night') {
      if (state.nightMode === 'batman' || state.nightMode === 'bed') {
        setNightMode('none');
      } else {
        triggerNightCheckin(true);
      }
      return;
    }

    if (action === 'night-wake') {
      setNightMode('none');
      return;
    }

    if (action === 'snag-accept') {
      if (payload?.id) commitPendingSnag(payload.id);
      return;
    }

    if (action === 'snag-reject') {
      if (payload?.id) cleanupPendingSnag(payload.id);
      return;
    }

    if (action === 'haptic') {
      triggerHaptic(payload?.pattern || 'alignment');
      return;
    }

    if (action === 'drag-out-end') {
      if (selfDragActive && Date.now() - selfDragStartedAt > 200) {
        endSelfDrag();
      }
      return;
    }

    if (action === 'weather-toggle-gear') {
      state.weather = { ...state.weather, gearEnabled: !state.weather.gearEnabled };
      bus.emit('weather:override', { gearEnabled: state.weather.gearEnabled });
      pushState(true);
      return;
    }

    if (action === 'shelf') {
      const opening = !state.shelfOpen;
      closePanels();
      state.shelfOpen = opening;
      if (!opening) setInteractive(false);
      return pushState();
    }

    if (action === 'github') {
      const opening = !state.githubOpen;
      closePanels();
      state.githubOpen = opening;
      if (!opening) setInteractive(false);
      return pushState(true);
    }

    if (action === 'clipboard') {
      const opening = !state.clipboardOpen;
      closePanels();
      state.clipboardOpen = opening;
      if (!opening) setInteractive(false);
      return pushState();
    }

    if (action === 'reset-mode') {
      closePanels();
      bus.emit('dotfiles:reset-mode');
      return;
    }

    if (action === 'flow-extend') {
      const extMins = config.timers.flowExtendMinutes || 15;
      startPomodoro({ workMinutes: extMins, breakMinutes: state.pomo.breakMinutes, phase: 'work' });
      return;
    }

    if (action === 'flow-break') {
      startPomodoro({
        workMinutes: state.pomo.workMinutes,
        breakMinutes: Math.max(5, state.pomo.breakMinutes || 5),
        phase: 'break',
      });
      return;
    }

    closePanels();
    setInteractive(false);

    if (action === 'stop') {
      handlePomoAction('stop');
    } else if (action === 'posture') {
      const next =
        typeof payload === 'string' && VALID_POSTURES.has(payload)
          ? payload
          : state.posture === 'patrol'
            ? 'hang'
            : 'patrol';
      setPosture(next);
    } else if (action === 'bye') {
      quitCleanly();
    } else {
      pushState();
    }
  });
}

function setupBusHandlers() {
  bus.on('buddy:toast', ({ text, expression, ms } = {}) => {
    talk(text || '', expression || 'happy', Number(ms) || 3000);
  });

  bus.on('buddy:comic', ({ text, expression, rappel, dropRatio, wave, durationMs } = {}) => {
    const dur = Math.max(2200, Number(durationMs) || 4800);
    setTemporaryExpression(expression || 'happy', dur + 200);
    sendToRenderer('buddy:welcome', {
      text: String(text || ''),
      rappel: Boolean(rappel),
      dropRatio: typeof dropRatio === 'number' ? dropRatio : 0.42,
      wave: Boolean(wave),
      durationMs: dur,
    });
  });

  bus.on('github:update', (gh) => {
    if (gh && typeof gh === 'object') {
      state.github = gh;
      pushState();
    }
  });

  bus.on('ai:open-bar', () => {
    openQwenBar();
  });

  bus.on('ai:update', (payload) => {
    if (!payload) return;
    if (typeof payload.busy === 'boolean') {
      state.aiBusy = payload.busy;
      pushState();
    }
    sendToRenderer('buddy:ai', { model: config.ai?.model || 'qwen3.5:9b', ...payload });
  });

  bus.on('shelf:changed', ({ count } = {}) => {
    state.shelfCount = Number(count) || 0;
    pushState();
  });

  bus.on('activity:update', (info) => {
    state.idleSeconds = Number(info.idleSeconds) || 0;
    state.activeInput = Boolean(info.activeInput);
    state.typing = state.activeInput && Date.now() - lastCursorMoveAt > 1000;
    state.isCodingApp = Boolean(info.isCodingApp);
    state.focusedApp = info.focusedApp || '';
    pushState();
  });

  bus.on('activity:app-override', (info) => {
    state.focusedApp = info.focusedApp || state.focusedApp;
    state.isCodingApp = Boolean(info.isCodingApp);
    pushState();
  });

  bus.on('spotify:update', (info) => {
    if (!info) return;
    state.spotify = info;
    state.mediaPlaying = Boolean(info.playing);
    state.mediaTitle = info.title ? (info.artist ? `${info.title} — ${info.artist}` : info.title) : '';
    pushState();
  });

  bus.on('weather:update', (info) => {
    if (!info) return;
    state.weather = { ...state.weather, ...info };
    pushState();
  });

  bus.on('dotfiles:state', (info) => {
    if (typeof info.workspace === 'string') state.workspace = info.workspace;
    if (typeof info.mode === 'string') state.aeroMode = info.mode;
    if (typeof info.mediaPlaying === 'boolean') state.mediaPlaying = info.mediaPlaying;
    if (typeof info.mediaTitle === 'string') state.mediaTitle = info.mediaTitle;
    pushState();
  });

  bus.on('terminal:state', (status) => {
    state.terminalStatus = status || null;
    pushState();
  });

  bus.on('agents:state', (list) => {
    state.agents = Array.isArray(list) ? list : [];
    pushState();
  });

  bus.on('vitals:update', (v) => {
    if (v && typeof v === 'object') {
      state.vitals = v;
      pushState();
    }
  });

  bus.on('event', (payload) => {
    if (payload.type === 'say') {
      talk(
        payload.text || '',
        payload.expression || payload.mood || 'happy',
        Number(payload.ms) || 4000
      );
    } else if (payload.type === 'expression' || payload.type === 'mood') {
      const ms = payload.ms === undefined ? 0 : Number(payload.ms);
      setTemporaryExpression(payload.value, Number.isFinite(ms) ? ms : 0);
    } else if (payload.type === 'accessory') {
      handleAccessoryEvent(payload);
    } else if (payload.type === 'posture' && VALID_POSTURES.has(payload.value)) {
      state.posture = payload.value;
      pushState();
    } else if (payload.type === 'swing' && VALID_POSTURES.has(payload.posture)) {
      state.posture = payload.posture;
      pushState();
    } else if (payload.type === 'welcome') {
      const mins = payload.minutes !== undefined
        ? Number(payload.minutes)
        : payload.hours !== undefined
          ? Number(payload.hours) * 60
          : null;
      const g = sessionStore
        ? sessionStore.buildGreeting('wake', Number.isFinite(mins) ? mins : null)
        : { text: 'Hi! Welcome back!' };
      triggerWelcomeRappel(g, true);
    } else if (payload.type === 'display') {
      hopDisplay(payload.value === 'primary' ? 'primary' : 'next').catch(() => {});
    } else if (payload.type === 'drag') {
      setDragState(Boolean(payload.active), payload.kind || 'file');
    } else if (payload.type === 'clipboard' && typeof payload.action === 'string') {
      bus.emit('clipboard:action', { action: payload.action });
    } else if (payload.type === 'suit') {
      if (payload.action === 'open') {
        closePanels();
        state.suitsOpen = true;
        setInteractive(true);
        pushState(true);
      } else if (payload.action === 'reset') {
        setSuit(null, { temporary: true });
      } else if (typeof payload.value === 'string') {
        setSuit(payload.value, { temporary: Boolean(payload.temporary) });
      }
    } else if (payload.type === 'night') {
      const act = String(payload.action || 'ask').toLowerCase();
      if (act === 'batman' || act === 'study') setNightMode('batman');
      else if (act === 'bed' || act === 'sleep') setNightMode('bed');
      else if (act === 'wake' || act === 'stop' || act === 'reset') setNightMode('none');
      else triggerNightCheckin(true);
    } else if (payload.type === 'weather') {
      bus.emit('weather:override', payload);
    } else if (payload.type === 'web-saver') {
      if (payload.action === 'stop') stopWebSaver(false);
      else startWebSaver(true);
    } else if (payload.type === 'quit') {
      quitCleanly();
    } else if (payload.type === 'preset') {
      bus.emit('preset:run', { name: payload.value || 'dev' });
    } else if (payload.type === 'qwen') {
      openQwenBar();
      if (typeof payload.prompt === 'string' && payload.prompt.trim()) {
        aiAgent?.ask(payload.prompt);
      }
    } else if (payload.type === 'shelf') {
      if (payload.open === true || payload.open === false) {
        closePanels();
        state.shelfOpen = payload.open;
        pushState();
      }
    } else if (payload.type === 'focus') {
      const act = payload.action || 'start';
      handlePomoAction(act, {
        workMinutes: payload.workMinutes ?? payload.minutes,
        breakMinutes: payload.breakMinutes ?? payload.restMinutes,
        autoRepeat: payload.autoRepeat,
        phase: payload.phase || 'work',
      });
    }
    sendToRenderer('buddy:event', payload);
  });
}

function startCursorLoop() {
  clearInterval(cursorInterval);
  cursorInterval = setInterval(() => {
    if (!win || win.isDestroyed() || isFullscreenHidden) return;
    if (
      !state.pomo.active &&
      !state.dragActive &&
      !state.aiOpen &&
      !state.grabbed &&
      powerMonitor.getSystemIdleTime() > config.timers.napAfterSeconds
    ) {
      return;
    }
    const pt = screen.getCursorScreenPoint();
    if (Math.abs(pt.x - lastCursorX) < 2 && Math.abs(pt.y - lastCursorY) < 2) return;
    lastCursorX = pt.x;
    lastCursorY = pt.y;
    lastCursorMoveAt = Date.now();
    sendToRenderer('buddy:cursor', { x: pt.x, y: pt.y });
  }, 33);
}

const INNOCENT_WHISTLE_LINES = [
  '♪ *whistles innocently* ♪',
  'Web? What web?! ♪',
  'Wasn’t me… just checking the ceiling!',
  '♪ Nothing to see here… ♪',
  'Just dusting for bugs… ♪',
];

function canAutoStartWebSaver() {
  if (webSaverActive || shuttingDown || isHibernated || isFullscreenHidden) return false;
  if (Date.now() < webSaverCooldownUntil) return false;
  if (state.pomo.active || state.aiOpen || state.suitsOpen || state.grabbed || state.dragActive) return false;
  if (state.agents.some((a) => a.status === 'waiting')) return false;
  const threshold = Number(config.timers?.webSaverAfterSeconds ?? 300);
  if (!Number.isFinite(threshold) || threshold <= 0) return false;
  return powerMonitor.getSystemIdleTime() >= threshold;
}

function startWebSaver(manual = false) {
  if (webSaverActive || shuttingDown || isHibernated || isFullscreenHidden) return;
  webSaverActive = true;
  clearTimeout(webSaverExprTimer);
  if (process.platform === "darwin" && win && !win.isDestroyed()) { try { win.setVibrancy("popover", { animationDuration: 550 }); } catch {} }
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
    if (!webSaverActive || shuttingDown || isHibernated || isFullscreenHidden) {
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
  if (process.platform === "darwin" && win && !win.isDestroyed()) { try { win.setVibrancy(null, { animationDuration: 260 }); win.setBackgroundColor("#00000000"); } catch {} }
  webSaverPoll = null;
  clearTimeout(webSaverExprTimer);
  webSaverCooldownUntil = Date.now() + 15000;

  if (caught) {
    const line = INNOCENT_WHISTLE_LINES[Math.floor(Math.random() * INNOCENT_WHISTLE_LINES.length)];
    setTemporaryExpression('shock', 1350);
    webSaverExprTimer = setTimeout(() => {
      if (!shuttingDown && !webSaverActive) {
        setTemporaryExpression('sweat', 4750);
      }
    }, 1250);
    sendToRenderer('buddy:event', { type: 'web-saver', phase: 'caught', line });
  } else {
    sendToRenderer('buddy:event', { type: 'web-saver', phase: 'abort' });
  }
  pushState(true);
}

function startStatusLoop() {
  statusInterval = setInterval(() => {
    if (state.pomo.active && !state.pomo.paused && getPomoRemainingMs() <= 0) {
      transitionPomoPhase(false);
      return;
    }
    if (canAutoStartWebSaver()) {
      startWebSaver(false);
      return;
    }
    pushState();
  }, 1000);
}

function triggerWelcomeRappel(greeting, force = false) {
  const now = Date.now();
  if (!force && now - lastGreetAt < 8000) return;
  lastGreetAt = now;
  state.posture = 'hang';
  closePanels();
  setTemporaryExpression('happy', 6200);
  sendToRenderer('buddy:welcome', {
    text: greeting?.text || 'Hi! Welcome back!',
    rappel: true,
    dropRatio: 0.46,
    wave: true,
    durationMs: 6000,
  });
}

function hibernateForSleep(reason = 'sleep') {
  sessionStore?.markSleep(reason);
  if (isHibernated) return;
  stopWebSaver(false);
  isHibernated = true;
  isFullscreenHidden = false;
  closePanels();
  clearInterval(cursorInterval);
  clearInterval(statusInterval);
  cursorInterval = null;
  statusInterval = null;
  stopDragWatcher();
  pluginManager?.pausePolling();
  if (win && !win.isDestroyed()) {
    win.hide();
  }
  console.log(`[Power] Hibernated (${reason})`);
}

async function wakeFromSleep(reason = 'wake') {
  const greeting = sessionStore?.buildGreeting('wake');
  const wasHibernated = isHibernated;
  isHibernated = false;

  if (wasHibernated) {
    await pluginManager?.resumePolling();
    startDragWatcher().catch(() => {});
    startStatusLoop();
    startCursorLoop();
  }

  await syncDisplay();
  if (win && !win.isDestroyed()) {
    if (isTargetDisplayFullscreen()) {
      isFullscreenHidden = true;
      win.hide();
    } else {
      isFullscreenHidden = false;
      win.showInactive();
    }
  }
  sessionStore?.markActive();

  // Trigger dramatic mid-screen rappel on actual lid-open resume or away >= 1 minute.
  if (reason === 'resume' || (greeting && greeting.awayMs >= 60000)) {
    setTimeout(() => triggerWelcomeRappel(greeting), 450);
  }
  console.log(`[Power] Woke up (${reason})`);
}

async function init() {
  if (process.platform === 'darwin' && app.dock) {
    app.dock.hide();
  }
  Menu.setApplicationMenu(null);

  sessionStore = new SessionStore(app.getPath('userData'));
  pendingBootWelcome = sessionStore.buildGreeting('boot');
  sessionStore.markActive();
  bus = new EventBus();
  aerospace = new Aerospace();
  aiAgent = new AIAgent({
    config,
    aerospace,
    bus,
    baseDir: __dirname,
    getStateSnapshot: () => getPublicState(),
  });
  server = new EventServer(bus, config.server);

  setupIpc();
  setupBusHandlers();

  const metrics = await buildMetrics();
  await createWindow(metrics);
  win.showInactive();

  registerCommandShortcut();

  try {
    await server.start();
  } catch (err) {
    console.error('[Server] Could not start:', err.message);
  }

  pluginManager = new PluginManager({
    bus,
    aerospace,
    aiAgent,
    sendToRenderer,
    config,
    getStateSnapshot: () => getPublicState(),
    userDataPath: app.getPath('userData'),
  });
  loadSuitPrefs();
  await pluginManager.initAll();

  initHapticHelper().catch(() => {});

  startDragWatcher().catch((err) => {
    console.error('[drag-watch] startup failed:', err.message);
  });

  screen.on('display-added', () => scheduleSyncDisplay(true));
  screen.on('display-removed', () => scheduleSyncDisplay(true));
  screen.on('display-metrics-changed', () => scheduleSyncDisplay(false));
  powerMonitor.on('suspend', () => {
    handleNightPowerEvent('suspend');
    hibernateForSleep('suspend');
  });
  powerMonitor.on('lock-screen', () => hibernateForSleep('lock'));
  powerMonitor.on('shutdown', () => sessionStore?.markSleep('shutdown'));
  powerMonitor.on('resume', () => {
    handleNightPowerEvent('wake');
    wakeFromSleep('resume').catch((e) => console.error('[Power] resume error:', e.message));
  });
  powerMonitor.on('unlock-screen', () => {
    handleNightPowerEvent('wake');
    wakeFromSleep('unlock').catch((e) => console.error('[Power] unlock error:', e.message));
  });

  heartbeatInterval = setInterval(() => {
    if (!isHibernated) {
      sessionStore?.markActive();
      checkMidnightRoutine();
    }
  }, 60000);

  startStatusLoop();
  startCursorLoop();
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.whenReady().then(init).catch((err) => {
    console.error('[Main] Startup failed:', err);
  });
}

function quitCleanly() {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log('[Main] Quit requested — shutting down cleanly.');
  try { sessionStore?.markSleep('quit'); } catch {}
  stopWebSaver(false);
  clearTimers();
  stopDragWatcher();
  try { globalShortcut.unregisterAll(); } catch {}
  try { pluginManager?.destroyAll(); } catch {}
  try { server?.stop?.(); } catch {}
  if (win && !win.isDestroyed()) {
    win.hide();
    win.destroy();
    win = null;
  }
  setTimeout(() => process.exit(0), 60);
}

process.on('SIGTERM', quitCleanly);
process.on('SIGINT', quitCleanly);

app.on('before-quit', (event) => {
  if (shuttingDown) return;
  event.preventDefault();
  quitCleanly();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
