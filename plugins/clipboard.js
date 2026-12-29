const { clipboard } = require('electron');
const crypto = require('crypto');

const TRACKING_PARAMS = new Set([
  'fbclid', 'gclid', 'gclsrc', 'dclid', 'yclid', 'msclkid',
  'mc_cid', 'mc_eid', 'igshid', 'igsh', 'si', 'ref', 'ref_src',
  'ref_url', 'mkt_tok', 'vero_id', '_hsenc', '_hsmi', 'hsCtaTracking', 'spm',
]);

function isTrackingParam(key) {
  const k = key.toLowerCase();
  return k.startsWith('utm_') || TRACKING_PARAMS.has(k);
}

function classifySnippet(text) {
  const t = text.trim();
  if (/^https?:\/\/\S+$/i.test(t)) return 'URL';
  if (/^(Bearer\s+)?[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*$/.test(t)) return 'JWT';
  if (/^curl\s+/i.test(t)) return 'CURL';
  if (/^[\[{]/.test(t)) {
    try {
      JSON.parse(t);
      return 'JSON';
    } catch {}
  }
  if (/^\d{10}(\d{3})?$/.test(t)) return 'TIME';
  return 'TXT';
}

function formatJson(raw) {
  const parsed = JSON.parse(raw.trim());
  const pretty = JSON.stringify(parsed, null, 2);
  const lines = pretty.split('\n').length;
  return { output: pretty, message: `JSON formatted (${lines} lines).` };
}

function cleanUrls(raw) {
  let removed = 0;
  let changedUrls = 0;
  const output = raw.replace(/https?:\/\/[^\s"'<>]+/g, (match) => {
    let url;
    try {
      url = new URL(match);
    } catch {
      return match;
    }
    const toDelete = [];
    for (const key of url.searchParams.keys()) {
      if (isTrackingParam(key)) toDelete.push(key);
    }
    if (toDelete.length === 0) return match;
    for (const key of toDelete) {
      url.searchParams.delete(key);
      removed += 1;
    }
    changedUrls += 1;
    return url.toString();
  });

  if (changedUrls === 0) {
    return { output: raw, message: 'No tracking params found.', changed: false };
  }
  return {
    output,
    message: `Stripped ${removed} tracking param${removed === 1 ? '' : 's'}.`,
    changed: true,
  };
}

function decodeBase64UrlSegment(seg) {
  const norm = seg.replace(/-/g, '+').replace(/_/g, '/');
  const padded = norm + '='.repeat((4 - (norm.length % 4)) % 4);
  return Buffer.from(padded, 'base64').toString('utf8');
}

function decodeJwt(raw) {
  const cleaned = raw.trim().replace(/^Bearer\s+/i, '');
  const parts = cleaned.split('.');
  if (parts.length < 2 || parts.length > 3) {
    throw new Error('Clipboard is not a valid JWT.');
  }
  const header = JSON.parse(decodeBase64UrlSegment(parts[0]));
  const payload = JSON.parse(decodeBase64UrlSegment(parts[1]));
  const meta = {};
  let expNote = '';

  if (typeof payload.iat === 'number') {
    meta.issuedAt = new Date(payload.iat * 1000).toLocaleString();
  }
  if (typeof payload.exp === 'number') {
    const expDate = new Date(payload.exp * 1000);
    const expired = Date.now() > payload.exp * 1000;
    meta.expiresAt = expDate.toLocaleString();
    meta.expired = expired;
    expNote = expired ? ' · EXPIRED' : ' · valid';
  }

  const output = JSON.stringify(
    Object.keys(meta).length ? { header, payload, _dates: meta } : { header, payload },
    null,
    2
  );
  return { output, message: `JWT decoded (${header.alg || 'alg?'}${expNote}).` };
}

function decodeBase64(raw) {
  const cleaned = raw.trim().replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/_-]+=*$/.test(cleaned)) {
    throw new Error('Clipboard is not valid Base64.');
  }
  const output = decodeBase64UrlSegment(cleaned);
  return { output, message: `Base64 decoded (${output.length} chars).` };
}

function encodeBase64(raw) {
  const output = Buffer.from(raw, 'utf8').toString('base64');
  return { output, message: `Base64 encoded (${output.length} chars).` };
}

function convertTimestamp(raw) {
  const t = raw.trim();
  if (/^-?\d{10,13}$/.test(t)) {
    const num = Number(t);
    const ms = Math.abs(num) < 1e12 ? num * 1000 : num;
    const d = new Date(ms);
    if (Number.isNaN(d.getTime())) throw new Error('Invalid Unix timestamp.');
    const local = d.toLocaleString();
    const iso = d.toISOString();
    return {
      output: `${local}\nUTC: ${iso}`,
      message: `Local: ${local}`,
    };
  }
  const parsed = Date.parse(t);
  if (Number.isNaN(parsed)) {
    throw new Error('Copy a Unix timestamp (10/13 digits) or ISO date.');
  }
  const sec = Math.floor(parsed / 1000);
  return {
    output: String(sec),
    message: `Unix: ${sec} (copied)`,
  };
}

function tokenizeCurl(input) {
  const normalized = input.replace(/\\\r?\n/g, ' ');
  const tokens = [];
  let current = '';
  let quote = null;
  let hasToken = false;

  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized[i];
    if (quote === "'") {
      if (ch === "'") quote = null;
      else current += ch;
      continue;
    }
    if (quote === '"') {
      if (ch === '\\' && i + 1 < normalized.length) {
        current += normalized[i + 1];
        i += 1;
      } else if (ch === '"') {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      hasToken = true;
    } else if (ch === '\\' && i + 1 < normalized.length) {
      current += normalized[i + 1];
      hasToken = true;
      i += 1;
    } else if (/\s/.test(ch)) {
      if (hasToken) {
        tokens.push(current);
        current = '';
        hasToken = false;
      }
    } else {
      current += ch;
      hasToken = true;
    }
  }
  if (hasToken) tokens.push(current);
  return tokens;
}

function curlToFetch(raw) {
  const tokens = tokenizeCurl(raw.trim());
  if (tokens.length === 0 || !/^curl$/i.test(tokens[0])) {
    throw new Error('Clipboard does not start with curl.');
  }

  let url = '';
  let method = null;
  let forceGet = false;
  const headers = {};
  const dataParts = [];

  for (let i = 1; i < tokens.length; i += 1) {
    const t = tokens[i];
    const next = () => (i + 1 < tokens.length ? tokens[++i] : '');
    if (t === '-X' || t === '--request') method = next().toUpperCase();
    else if (t === '-H' || t === '--header') {
      const h = next();
      const idx = h.indexOf(':');
      if (idx > 0) headers[h.slice(0, idx).trim()] = h.slice(idx + 1).trim();
    } else if (['-d', '--data', '--data-raw', '--data-binary', '--data-urlencode'].includes(t)) {
      dataParts.push(next());
    } else if (t === '-u' || t === '--user') {
      headers.Authorization = `Basic ${Buffer.from(next()).toString('base64')}`;
    } else if (t === '-A' || t === '--user-agent') headers['User-Agent'] = next();
    else if (t === '-e' || t === '--referer') headers.Referer = next();
    else if (t === '-b' || t === '--cookie') headers.Cookie = next();
    else if (t === '--url') url = next();
    else if (t === '-G' || t === '--get') forceGet = true;
    else if (t === '-I' || t === '--head') method = 'HEAD';
    else if (['-L', '--location', '-s', '--silent', '--compressed', '-k', '--insecure', '-i', '--include'].includes(t)) continue;
    else if (!t.startsWith('-') && !url) url = t;
  }

  if (!url) throw new Error('No URL found in curl command.');

  let bodyStr = dataParts.join('&');
  if (forceGet && bodyStr) {
    const parsed = new URL(url);
    for (const [k, v] of new URLSearchParams(bodyStr).entries()) parsed.searchParams.append(k, v);
    url = parsed.toString();
    bodyStr = '';
  }

  const finalMethod = method || (bodyStr ? 'POST' : 'GET');
  const optsLines = [];
  if (finalMethod !== 'GET') optsLines.push(`  method: ${JSON.stringify(finalMethod)},`);
  if (Object.keys(headers).length > 0) {
    optsLines.push(`  headers: ${JSON.stringify(headers, null, 2).replace(/\n/g, '\n  ')},`);
  }

  if (bodyStr && finalMethod !== 'GET' && finalMethod !== 'HEAD') {
    const ct = Object.entries(headers).find(([k]) => k.toLowerCase() === 'content-type')?.[1] || '';
    if (ct.includes('json') || /^[\[{]/.test(bodyStr.trim())) {
      try {
        const obj = JSON.parse(bodyStr);
        optsLines.push(`  body: JSON.stringify(${JSON.stringify(obj, null, 2).replace(/\n/g, '\n  ')}),`);
      } catch {
        optsLines.push(`  body: ${JSON.stringify(bodyStr)},`);
      }
    } else {
      optsLines.push(`  body: ${JSON.stringify(bodyStr)},`);
    }
  }

  const output = optsLines.length > 0
    ? `fetch(${JSON.stringify(url)}, {\n${optsLines.join('\n')}\n});`
    : `fetch(${JSON.stringify(url)});`;

  return { output, message: `Converted curl → fetch (${finalMethod}).` };
}

module.exports = {
  name: 'clipboard',

  init(ctx) {
    this._ctx = ctx;
    this._timer = null;
    this._maxHistory = Number(ctx.config.clipboard?.maxHistory) || 10;
    this._pollMs = Number(ctx.config.clipboard?.pollIntervalMs) || 1500;
    if (!Array.isArray(this.history)) this.history = [];
    this._lastSeen = '';

    const pushHistory = () => {
      const payload = this.history.map(({ id, preview, kind, ts }) => ({ id, preview, kind, ts }));
      ctx.sendToRenderer('buddy:clipboard-history', payload);
    };

    const recordText = (raw) => {
      if (typeof raw !== 'string') return;
      const trimmed = raw.trim();
      if (!trimmed || raw.length > 65536) return;
      if (raw === this._lastSeen) return;
      this._lastSeen = raw;

      const existingIdx = this.history.findIndex((i) => i.text === raw);
      if (existingIdx >= 0) this.history.splice(existingIdx, 1);

      const oneLine = trimmed.replace(/\s+/g, ' ');
      this.history.unshift({
        id: crypto.randomUUID(),
        text: raw,
        preview: oneLine.length > 52 ? `${oneLine.slice(0, 51)}…` : oneLine,
        kind: classifySnippet(trimmed),
        ts: Date.now(),
      });
      if (this.history.length > this._maxHistory) {
        this.history.length = this._maxHistory;
      }
      pushHistory();
    };

    const poll = () => {
      try {
        recordText(clipboard.readText());
      } catch {}
    };

    this._onSync = () => pushHistory();

    this._onAction = ({ action, payload } = {}) => {
      if (action === 'history-copy') {
        const item = this.history.find((i) => i.id === payload?.id);
        if (!item) return;
        this._lastSeen = item.text;
        clipboard.writeText(item.text);
        this.history = [item, ...this.history.filter((i) => i.id !== item.id)];
        pushHistory();
        return ctx.bus.emit('buddy:toast', { text: 'Copied from history.', expression: 'happy', ms: 1800 });
      }
      if (action === 'history-remove') {
        this.history = this.history.filter((i) => i.id !== payload?.id);
        return pushHistory();
      }
      if (action === 'history-clear') {
        this.history = [];
        pushHistory();
        return ctx.bus.emit('buddy:toast', { text: 'Clipboard history cleared.', expression: 'neutral', ms: 1800 });
      }

      const raw = clipboard.readText();
      if (!raw || !raw.trim()) {
        return ctx.bus.emit('buddy:toast', { text: 'Clipboard is empty.', expression: 'thinking', ms: 2200 });
      }

      try {
        let res;
        if (action === 'json') res = formatJson(raw);
        else if (action === 'clean-url') res = cleanUrls(raw);
        else if (action === 'curl-to-fetch') res = curlToFetch(raw);
        else if (action === 'jwt') res = decodeJwt(raw);
        else if (action === 'base64-decode') res = decodeBase64(raw);
        else if (action === 'base64-encode') res = encodeBase64(raw);
        else if (action === 'timestamp') res = convertTimestamp(raw);
        else return;

        if (res.changed !== false) {
          clipboard.writeText(res.output);
          recordText(res.output);
        }
        ctx.bus.emit('buddy:toast', {
          text: res.message,
          expression: res.changed === false ? 'thinking' : 'celebrate',
          ms: 2800,
        });
      } catch (err) {
        ctx.bus.emit('buddy:toast', {
          text: err.message || 'Clipboard transform failed.',
          expression: 'sweat',
          ms: 3000,
        });
      }
    };

    ctx.bus.on('clipboard:action', this._onAction);
    ctx.bus.on('clipboard:sync', this._onSync);
    poll();
    this._timer = setInterval(poll, this._pollMs);
  },

  destroy() {
    clearInterval(this._timer);
    this._timer = null;
    if (this._ctx?.bus) {
      this._ctx.bus.removeListener('clipboard:action', this._onAction);
      this._ctx.bus.removeListener('clipboard:sync', this._onSync);
    }
  },
};
