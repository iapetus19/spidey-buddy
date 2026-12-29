const { app, clipboard, nativeImage } = require('electron');
const { execFile } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { ensureCompiledHelper } = require('../core/swift-helper');

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.heic', '.heif', '.tiff', '.tif', '.bmp', '.gif']);
const MIME_BY_EXT = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
  '.tiff': 'image/tiff',
  '.tif': 'image/tiff',
  '.bmp': 'image/bmp',
  '.gif': 'image/gif',
};

const FALLBACK_ICON_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAQAAAC1+jfqAAAAOklEQVR42mNk+M9QzwAEjDgBozAKRhkG4P8PYhD8R5VHF0fWg81gXBg1fNQ8NAxK0lCNo+ahYVCSAgA3vRwR3W6h3AAAAABJRU5ErkJggg==';

const CWEBP_PATHS = ['/opt/homebrew/bin/cwebp', '/usr/local/bin/cwebp'];

function execText(cmd, args, timeout = 20000) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) return reject(new Error(stderr?.trim() || err.message));
      resolve(stdout.trim());
    });
  });
}

function uniqueOutputPath(origPath, suffix, ext) {
  const dir = path.dirname(origPath);
  const base = path.basename(origPath, path.extname(origPath));
  let candidate = path.join(dir, `${base}${suffix}${ext}`);
  let n = 2;
  while (fs.existsSync(candidate)) {
    candidate = path.join(dir, `${base}${suffix}-${n}${ext}`);
    n += 1;
  }
  return candidate;
}

module.exports = {
  name: 'drop-shelf',

  init(ctx) {
    this._ctx = ctx;
    this.items = [];
    this.icons = new Map();
    this.fallbackIcon = nativeImage.createFromDataURL(FALLBACK_ICON_DATA_URL);
    this.ocrBinaryPromise = null;

    this._onAction = (payload) => this.handleAction(payload);
    this._onGetDrag = (id, reply) => reply(this.getDragPayload(id));

    ctx.bus.on('shelf:action', this._onAction);
    ctx.bus.on('shelf:get-drag', this._onGetDrag);
    this.syncRenderer();
  },

  getMaxItems() {
    return Number(this._ctx.config.shelf?.maxItems) || 12;
  },

  serializeItems() {
    return this.items.map(({ id, kind, name, ext, path: filePath, preview }) => ({
      id,
      kind,
      name,
      ext: ext || '',
      path: filePath || '',
      preview: preview || '',
    }));
  },

  syncRenderer() {
    this._ctx.sendToRenderer('buddy:shelf', this.serializeItems());
    this._ctx.bus.emit('shelf:changed', { count: this.items.length });
  },

  getDragPayload(id) {
    const item = this.items.find((i) => i.id === id);
    if (!item || !item.path || !fs.existsSync(item.path)) return null;
    const icon = this.icons.get(id) || this.fallbackIcon;
    return { file: item.path, icon };
  },

  toast(text, expression = 'happy', ms = 2800) {
    this._ctx.bus.emit('buddy:toast', { text, expression, ms });
  },

  async addFiles(paths = []) {
    const list = Array.isArray(paths) ? paths : [];
    let added = 0;
    for (const rawPath of list) {
      if (typeof rawPath !== 'string' || !rawPath.trim()) continue;
      const resolved = path.resolve(rawPath);
      if (!fs.existsSync(resolved)) continue;
      if (this.items.some((i) => i.path === resolved)) continue;

      const ext = path.extname(resolved).toLowerCase();
      const kind = IMAGE_EXTS.has(ext) ? 'image' : 'file';
      const id = crypto.randomUUID();
      this.items.unshift({
        id,
        kind,
        path: resolved,
        name: path.basename(resolved),
        ext,
      });

      // Pre-cache icon so macOS webContents.startDrag() runs synchronously.
      app
        .getFileIcon(resolved, { size: 'normal' })
        .then((img) => {
          if (img && !img.isEmpty()) this.icons.set(id, img);
        })
        .catch(() => {});

      added += 1;
    }

    while (this.items.length > this.getMaxItems()) {
      const dropped = this.items.pop();
      this.icons.delete(dropped.id);
    }

    if (added > 0) {
      this.syncRenderer();
      this.toast(
        added === 1 ? `Caught ${this.items[0].name}` : `Caught ${added} items`,
        'celebrate',
        2600
      );
    }
  },

  addText(rawText) {
    const text = String(rawText || '').trim();
    if (!text) return;
    const id = crypto.randomUUID();
    const firstLine = text.split(/\r?\n/)[0].slice(0, 42);
    this.items.unshift({
      id,
      kind: 'text',
      name: firstLine + (text.length > 42 ? '…' : ''),
      preview: text.slice(0, 200),
      content: text,
    });

    while (this.items.length > this.getMaxItems()) {
      const dropped = this.items.pop();
      this.icons.delete(dropped.id);
    }

    this.syncRenderer();
    this.explainItem(id);
  },

  async runOcr(id) {
    const item = this.items.find((i) => i.id === id);
    if (!item || item.kind !== 'image' || !fs.existsSync(item.path)) {
      return this.toast('Image not found.', 'sweat', 2200);
    }

    this.toast('Reading text…', 'thinking', 6000);

    try {
      const src = path.join(__dirname, '..', 'helpers', 'vision-ocr.swift');
      if (!this.ocrBinaryPromise) {
        this.ocrBinaryPromise = ensureCompiledHelper(src, 'vision-ocr', this._ctx.userDataPath);
      }
      const ocrBin = await this.ocrBinaryPromise;

      let text = '';
      if (ocrBin) {
        text = await execText(ocrBin, [item.path], 20000);
      } else {
        // Graceful fallback if Command Line Tools (swiftc) are not installed.
        text = await execText('/usr/bin/shortcuts', ['run', 'Extract Text', '-i', item.path], 20000);
      }

      if (!text) {
        return this.toast('No text detected.', 'thinking', 2500);
      }

      clipboard.writeText(text);
      const chars = text.length;
      this.toast(`OCR copied (${chars} chars).`, 'celebrate', 3000);
    } catch (err) {
      this.toast('OCR failed (install Xcode CLT or "Extract Text" shortcut).', 'sweat', 3800);
      console.error('[drop-shelf] OCR error:', err.message);
    }
  },

  async compressImage(id) {
    const item = this.items.find((i) => i.id === id);
    if (!item || item.kind !== 'image' || !fs.existsSync(item.path)) {
      return this.toast('Image not found.', 'sweat', 2200);
    }

    const origSize = fs.statSync(item.path).size;
    const outPath = uniqueOutputPath(item.path, '-compressed', '.webp');
    const quality = Number(this._ctx.config.shelf?.webpQuality) || 82;
    const cwebp = CWEBP_PATHS.find((p) => fs.existsSync(p));

    if (cwebp) {
      this.toast('Compressing WebP…', 'thinking', 5000);
      try {
        await execText(cwebp, ['-q', String(quality), item.path, '-o', outPath], 30000);
        const newSize = fs.statSync(outPath).size;
        const pct = Math.max(0, Math.round((1 - newSize / origSize) * 100));
        clipboard.writeText(outPath);
        this.toast(`Saved WebP (${pct}% smaller). Path copied.`, 'celebrate', 3400);
        return;
      } catch (err) {
        console.error('[drop-shelf] cwebp failed, using canvas fallback:', err.message);
      }
    }

    // Fallback: encode WebP via Electron's built-in Chromium canvas.
    const maxBytes = Number(this._ctx.config.shelf?.maxInlineImageBytes) || 20 * 1024 * 1024;
    if (origSize > maxBytes) {
      return this.toast('Image >20 MB. Install webp (brew install webp).', 'sweat', 3600);
    }

    try {
      const mime = MIME_BY_EXT[item.ext] || 'image/png';
      const base64 = fs.readFileSync(item.path).toString('base64');
      this.toast('Compressing WebP…', 'thinking', 5000);
      this._ctx.sendToRenderer('buddy:compress-request', {
        id,
        mime,
        base64,
        quality: quality / 100,
      });
    } catch (err) {
      this.toast('WebP compression failed.', 'sweat', 3000);
      console.error('[drop-shelf] read error:', err.message);
    }
  },

  saveWebpFromRenderer(id, base64) {
    const item = this.items.find((i) => i.id === id);
    if (!item || !item.path || !base64) return;
    try {
      const origSize = fs.statSync(item.path).size;
      const outPath = uniqueOutputPath(item.path, '-compressed', '.webp');
      const buf = Buffer.from(base64, 'base64');
      fs.writeFileSync(outPath, buf);
      const pct = Math.max(0, Math.round((1 - buf.length / origSize) * 100));
      clipboard.writeText(outPath);
      this.toast(`Saved WebP (${pct}% smaller). Path copied.`, 'celebrate', 3400);
    } catch (err) {
      this.toast('Failed to save WebP.', 'sweat', 3000);
      console.error('[drop-shelf] save WebP error:', err.message);
    }
  },

  async explainItem(id) {
    const item = this.items.find((i) => i.id === id);
    if (!item || !item.content) return;
    const res = await this._ctx.aiAgent?.explainText(item.content);
    this.toast(res?.summary || 'Queued for Qwen.', 'thinking', 3400);
  },

  async handleAction({ action, payload } = {}) {
    if (action === 'add-files') {
      await this.addFiles(payload?.paths || []);
    } else if (action === 'add-text') {
      this.addText(payload?.text || '');
    } else if (action === 'remove') {
      const idx = this.items.findIndex((i) => i.id === payload?.id);
      if (idx >= 0) {
        const [removed] = this.items.splice(idx, 1);
        this.icons.delete(removed.id);
        this.syncRenderer();
      }
    } else if (action === 'clear') {
      this.items = [];
      this.icons.clear();
      this.syncRenderer();
      this.toast('Web-Hammock cleared.', 'neutral', 1800);
    } else if (action === 'copy') {
      const item = this.items.find((i) => i.id === payload?.id);
      if (!item) return;
      clipboard.writeText(item.kind === 'text' ? item.content : item.path);
      this.toast(item.kind === 'text' ? 'Copied text.' : 'Copied path.', 'happy', 1800);
    } else if (action === 'ocr') {
      await this.runOcr(payload?.id);
    } else if (action === 'compress') {
      await this.compressImage(payload?.id);
    } else if (action === 'save-webp') {
      this.saveWebpFromRenderer(payload?.id, payload?.base64);
    } else if (action === 'explain') {
      await this.explainItem(payload?.id);
    }
  },

  destroy() {
    if (this._ctx?.bus) {
      this._ctx.bus.removeListener('shelf:action', this._onAction);
      this._ctx.bus.removeListener('shelf:get-drag', this._onGetDrag);
    }
    this.icons.clear();
  },
};
