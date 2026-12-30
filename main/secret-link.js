const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { safeStorage } = require('electron');

function encryptPayload(obj, keyBuf) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyBuf, iv);
  const ct = Buffer.concat([cipher.update(JSON.stringify(obj), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    v: 1,
    iv: iv.toString('base64'),
    ct: ct.toString('base64'),
    tag: tag.toString('base64'),
  };
}

function decryptPayload(blob, keyBuf) {
  if (!blob || !blob.iv || !blob.ct || !blob.tag) return null;
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    keyBuf,
    Buffer.from(blob.iv, 'base64')
  );
  decipher.setAuthTag(Buffer.from(blob.tag, 'base64'));
  const pt = Buffer.concat([
    decipher.update(Buffer.from(blob.ct, 'base64')),
    decipher.final(),
  ]);
  return JSON.parse(pt.toString('utf8'));
}

function getDateKey(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function pickLine(list) {
  if (!Array.isArray(list) || list.length === 0) return '';
  return String(list[Math.floor(Math.random() * list.length)] || '').trim();
}

function classifyWeather(info) {
  if (!info) return null;
  const raw = `${info.condition || ''} ${info.label || ''} ${info.icon || ''} ${info.description || ''}`.toLowerCase();
  const temp = typeof info.tempC === 'number'
    ? info.tempC
    : (typeof info.temp === 'number' ? info.temp : null);

  if (/(rain|drizzle|shower|storm|thunder)/.test(raw)) return 'rain';
  if (/(snow|sleet|blizzard|hail)/.test(raw)) return 'snow';
  if (temp !== null && temp <= 14) return 'cold';
  if (temp !== null && temp >= 35) return 'hot';
  return null;
}

function writeSecureJson(filePath, obj) {
  const json = JSON.stringify(obj);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  if (safeStorage.isEncryptionAvailable()) {
    fs.writeFileSync(filePath, safeStorage.encryptString(json));
  } else {
    fs.writeFileSync(filePath, Buffer.from(json, 'utf8'));
  }
}

function readSecureJson(filePath) {
  if (!fs.existsSync(filePath)) return null;
  const buf = fs.readFileSync(filePath);
  const json = safeStorage.isEncryptionAvailable()
    ? safeStorage.decryptString(buf)
    : buf.toString('utf8');
  return JSON.parse(json);
}

function createSecretLink({
  app,
  state,
  VALID_SUITS,
  setSuit,
  sendToRenderer,
  pushState,
  isSuppressed,
}) {
  const credPath = () => path.join(app.getPath('userData'), 'link.bin');
  const cfgCachePath = () => path.join(app.getPath('userData'), 'link-cfg.bin');
  const metaPath = () => path.join(app.getPath('userData'), 'link-meta.json');
  const logPath = () => path.join(app.getPath('userData'), 'link-log.jsonl');

  let creds = null; // { url, token, keyBuf, role }
  let remoteConfig = null;
  let pendingWeather = null;
  let meta = { lastMorningDate: '', lastWeatherKey: '', seenIds: [] };
  let seenSet = new Set();
  let inboxTimer = null;
  let configTimer = null;
  let polling = false;

  function appendLog(entry) {
    try {
      const p = logPath();
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.appendFileSync(
        p,
        JSON.stringify({ at: new Date().toISOString(), role: creds?.role || '', ...entry }) + '\n',
        'utf8'
      );
    } catch {}
  }

  function loadMeta() {
    try {
      const p = metaPath();
      if (fs.existsSync(p)) {
        const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
        meta = {
          lastMorningDate: String(parsed.lastMorningDate || ''),
          lastWeatherKey: String(parsed.lastWeatherKey || ''),
          seenIds: Array.isArray(parsed.seenIds) ? parsed.seenIds.slice(-120) : [],
        };
        seenSet = new Set(meta.seenIds);
      }
    } catch {}
  }

  function saveMeta() {
    try {
      const p = metaPath();
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, JSON.stringify(meta, null, 2), 'utf8');
    } catch {}
  }

  function rememberSeen(id) {
    if (!id || seenSet.has(id)) return false;
    seenSet.add(id);
    meta.seenIds.push(id);
    if (meta.seenIds.length > 120) {
      meta.seenIds = meta.seenIds.slice(-120);
      seenSet = new Set(meta.seenIds);
    }
    return true;
  }

  function getDefaultPingText() {
    if (creds?.role === 'her') {
      return remoteConfig?.pingBackText || 'Spidey-sense ping right back.';
    }
    return remoteConfig?.defaultPingText || 'Spidey-sense tingling.';
  }

  function loadCreds() {
    try {
      const parsed = readSecureJson(credPath());
      if (!parsed) return null;
      const keyBuf = Buffer.from(parsed.k || '', 'base64url');
      if (!parsed.u || !parsed.t || keyBuf.length !== 32) return null;
      return {
        url: String(parsed.u).replace(/\/+$/, ''),
        token: String(parsed.t),
        keyBuf,
        role: parsed.r === 'him' ? 'him' : 'her',
      };
    } catch {
      return null;
    }
  }

  function applyRemoteConfig(cfg, { isFreshPair = false, silent = false } = {}) {
    if (!cfg || typeof cfg !== 'object') return;
    remoteConfig = cfg;

    try { writeSecureJson(cfgCachePath(), cfg); } catch {}

    if (cfg.theme && typeof cfg.theme === 'object') {
      state.linkTheme = cfg.theme;
    }

    if (Array.isArray(cfg.suits) && cfg.suits.length > 0) {
      const validCustom = cfg.suits.filter((s) => s && typeof s.id === 'string' && s.id.trim());
      for (const s of validCustom) VALID_SUITS.add(s.id);
      state.customSuits = validCustom;
      if (!silent) {
        sendToRenderer('buddy:event', {
          type: 'link:config',
          suits: validCustom,
          theme: cfg.theme || null,
        });
      }
      pushState(true);

      if (isFreshPair && cfg.autoEquipSuit && VALID_SUITS.has(cfg.autoEquipSuit)) {
        setSuit(cfg.autoEquipSuit);
      }
    }

    if (pendingWeather) {
      const buffered = pendingWeather;
      pendingWeather = null;
      onWeatherUpdate(buffered);
    }
  }

  // Call synchronously before loadSuitPrefs() so saved custom suits validate on frame 1
  function preloadCachedConfig() {
    try {
      creds = loadCreds();
      state.linkActive = Boolean(creds);
      state.linkRole = creds?.role || '';
      if (!creds) return;
      const cached = readSecureJson(cfgCachePath());
      if (cached) applyRemoteConfig(cached, { silent: true });
    } catch {}
  }

  async function fetchConfig({ isFreshPair = false } = {}) {
    if (!creds) return false;
    try {
      const res = await fetch(`${creds.url}/config`, {
        headers: { Authorization: `Bearer ${creds.token}` },
      });
      if (!res.ok) return false;
      const data = await res.json();
      if (data && data.blob) {
        const cfg = decryptPayload(data.blob, creds.keyBuf);
        if (!cfg) return false;
        applyRemoteConfig(cfg, { isFreshPair });
      }
      return true;
    } catch {
      return false;
    }
  }

  async function pollInbox() {
    if (!creds || polling || (typeof isSuppressed === 'function' && isSuppressed())) return;
    polling = true;
    try {
      const res = await fetch(`${creds.url}/inbox/${creds.role}`, {
        headers: { Authorization: `Bearer ${creds.token}` },
      });
      if (!res.ok) return;
      const data = await res.json();
      const items = Array.isArray(data?.items) ? data.items : [];
      let metaDirty = false;

      for (const item of items) {
        const itemKey = item?.id ? String(item.id) : `${item?.ts || ''}:${item?.iv || ''}`;
        if (itemKey && seenSet.has(itemKey)) continue;

        try {
          const msg = decryptPayload(item, creds.keyBuf);
          if (!msg || !msg.kind) continue;

          if (rememberSeen(itemKey)) metaDirty = true;

          if (msg.kind === 'ping') {
            const text = msg.text || remoteConfig?.defaultPingText || 'Spidey-sense tingling.';
            appendLog({ dir: 'in', id: itemKey, kind: 'ping', text });
            sendToRenderer('buddy:event', {
              type: 'link:ping',
              text,
              ts: item.ts || Date.now(),
            });
          } else if (msg.kind === 'note') {
            const text = String(msg.text || '');
            appendLog({ dir: 'in', id: itemKey, kind: 'note', text });
            sendToRenderer('buddy:event', {
              type: 'link:note',
              text,
              ts: item.ts || Date.now(),
            });
          } else if (msg.kind === 'reaction') {
            const tag = String(msg.tag || 'heart');
            const text = String(msg.text || '');
            appendLog({ dir: 'in', id: itemKey, kind: 'reaction', tag, text });
            sendToRenderer('buddy:event', {
              type: 'link:reaction',
              tag,
              text,
              ts: item.ts || Date.now(),
            });
          }
        } catch {
          // Ignore blobs that fail GCM auth
        }
      }

      if (metaDirty) saveMeta();
    } catch {
    } finally {
      polling = false;
    }
  }

  async function sendEncrypted(payload) {
    if (!creds) return false;
    const peer = creds.role === 'her' ? 'him' : 'her';
    try {
      const blob = encryptPayload(payload, creds.keyBuf);
      const res = await fetch(`${creds.url}/inbox/${peer}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${creds.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(blob),
      });
      if (res.ok) {
        appendLog({
          dir: 'out',
          to: peer,
          kind: payload.kind,
          text: String(payload.text || ''),
          tag: payload.tag ? String(payload.tag) : undefined,
        });
      }
      return res.ok;
    } catch {
      return false;
    }
  }

  function checkFirstWake(delayMs = 4500) {
    if (!creds || creds.role !== 'her' || !remoteConfig) return;
    const now = new Date();
    if (now.getHours() < 5) return;
    const today = getDateKey(now);
    if (meta.lastMorningDate === today) return;

    const line = pickLine(remoteConfig.morningLines);
    if (!line) return;

    meta.lastMorningDate = today;
    saveMeta();
    setTimeout(() => {
      if (typeof isSuppressed === 'function' && isSuppressed()) return;
      appendLog({ dir: 'local', kind: 'morning', text: line });
      sendToRenderer('buddy:event', { type: 'link:morning', text: line });
    }, delayMs);
  }

  function onWeatherUpdate(info) {
    if (!creds || creds.role !== 'her') return;
    if (!remoteConfig?.weatherLines) {
      pendingWeather = info;
      return;
    }
    const category = classifyWeather(info);
    if (!category) return;
    const key = `${getDateKey()}:${category}`;
    if (meta.lastWeatherKey === key) return;

    const line = pickLine(remoteConfig.weatherLines[category]);
    if (!line) return;

    meta.lastWeatherKey = key;
    saveMeta();
    appendLog({ dir: 'local', kind: 'weather', category, text: line });
    sendToRenderer('buddy:event', { type: 'link:weather', category, text: line });
  }

  function startTimers() {
    stopTimers();
    if (!creds) return;
    inboxTimer = setInterval(() => { pollInbox(); }, 15000);
    configTimer = setInterval(() => { fetchConfig(); }, 10 * 60 * 1000);
  }

  function stopTimers() {
    if (inboxTimer) clearInterval(inboxTimer);
    if (configTimer) clearInterval(configTimer);
    inboxTimer = null;
    configTimer = null;
  }

  async function init() {
    loadMeta();
    if (!creds) creds = loadCreds();
    state.linkActive = Boolean(creds);
    state.linkRole = creds?.role || '';
    if (!creds) return;

    if (remoteConfig) {
      sendToRenderer('buddy:event', {
        type: 'link:config',
        suits: state.customSuits || [],
        theme: state.linkTheme || null,
      });
    }

    await fetchConfig();
    startTimers();
    pollInbox();
    checkFirstWake(5000);
  }

  async function pairWithCode(code) {
    try {
      const parsed = JSON.parse(Buffer.from(code.trim(), 'base64url').toString('utf8'));
      const keyBuf = Buffer.from(parsed.k || '', 'base64url');
      if (!parsed.u || !parsed.t || keyBuf.length !== 32) return false;

      creds = {
        url: String(parsed.u).replace(/\/+$/, ''),
        token: String(parsed.t),
        keyBuf,
        role: parsed.r === 'him' ? 'him' : 'her',
      };
      const ok = await fetchConfig({ isFreshPair: true });
      if (!ok) {
        creds = null;
        return false;
      }
      writeSecureJson(credPath(), { u: creds.url, t: creds.token, k: parsed.k, r: creds.role });
      state.linkActive = true;
      state.linkRole = creds.role;
      pushState(true);
      startTimers();
      pollInbox();
      sendToRenderer('buddy:event', {
        type: 'link:paired',
        role: creds.role,
        welcome: remoteConfig?.welcomeText || 'Encrypted link active.',
      });
      return true;
    } catch {
      creds = null;
      return false;
    }
  }

  function unlink() {
    stopTimers();
    creds = null;
    remoteConfig = null;
    pendingWeather = null;
    state.linkActive = false;
    state.linkRole = '';
    state.customSuits = [];
    state.linkTheme = null;
    try { fs.unlinkSync(credPath()); } catch {}
    try { fs.unlinkSync(cfgCachePath()); } catch {}
    pushState(true);
  }

  function tryHandleSearchCommand(prompt) {
    const clean = String(prompt || '').trim();
    if (clean === '/unlink') {
      unlink();
      sendToRenderer('buddy:event', { type: 'link:unlinked' });
      return true;
    }
    if (clean.startsWith('/link ')) {
      const code = clean.slice(6).trim();
      pairWithCode(code).then((ok) => {
        if (!ok) {
          sendToRenderer('buddy:event', { type: 'link:error', text: 'Invalid link code.' });
        }
      });
      return true;
    }
    if (creds && (clean === '/ping' || clean.startsWith('/ping '))) {
      const custom = clean.slice(5).trim();
      const text = custom || getDefaultPingText();
      sendEncrypted({ kind: 'ping', text, ts: Date.now() }).then((ok) => {
        sendToRenderer('buddy:event', ok
          ? { type: 'link:sent', kind: 'ping', text }
          : { type: 'link:error', text: 'Could not send ping.' }
        );
      });
      return true;
    }
    if (creds && (clean === '/note' || clean.startsWith('/note '))) {
      const text = clean.slice(5).trim();
      if (!text) {
        sendToRenderer('buddy:event', { type: 'link:error', text: 'Type a message after /note' });
        return true;
      }
      sendEncrypted({ kind: 'note', text, ts: Date.now() }).then((ok) => {
        sendToRenderer('buddy:event', ok
          ? { type: 'link:sent', kind: 'note', text }
          : { type: 'link:error', text: 'Could not send note.' }
        );
      });
      return true;
    }
    return false;
  }

  function handleAction(action, payload) {
    if (!creds) return;
    if (action === 'ping-back') {
      const text = payload?.text || getDefaultPingText();
      sendEncrypted({ kind: 'ping', text, ts: Date.now() });
    } else if (action === 'react') {
      sendEncrypted({
        kind: 'reaction',
        tag: String(payload?.tag || 'heart'),
        text: String(payload?.text || ''),
        ts: Date.now(),
      });
    }
  }

  return {
    preloadCachedConfig,
    init,
    stop: stopTimers,
    tryHandleSearchCommand,
    handleAction,
    handlePowerWake: () => {
      if (!creds) return;
      pollInbox();
      checkFirstWake(4500);
    },
    onWeatherUpdate,
    sendPing: (text) => sendEncrypted({ kind: 'ping', text: text || getDefaultPingText(), ts: Date.now() }),
    sendNote: (text) => sendEncrypted({ kind: 'note', text, ts: Date.now() }),
  };
}

module.exports = { createSecretLink };
