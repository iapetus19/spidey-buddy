const { app, clipboard, nativeImage } = require('electron');
const { execFile } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { ensureCompiledHelper } = require('../core/swift-helper');

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.heic', '.heif', '.tiff', '.tif', '.bmp', '.gif']);
const NATIVE_THUMB_EXTS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.bmp', '.tiff', '.tif']);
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
const EXT_BY_MIME = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/bmp': '.bmp',
  'image/tiff': '.tiff',
  'application/pdf': '.pdf',
  'text/plain': '.txt',
};

const MAX_STASH_BYTES = 150 * 1024 * 1024; // Copy files up to 150 MB into local vault

const FALLBACK_ICON_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAATklEQVR42u3OMQEAAAgDINc/9K3hH4i0AUnfS5sAAQIECBAgQIAAAQIECBAgQIAAAQIECBAgQIAAAQIECBAgQIAAAQIECBAgQIAAAQIPgAM3dQAB5n9s9gAAAABJRU5ErkJggg==';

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

function sanitizeFileName(raw, fallback = 'dropped-file') {
  const base = path.basename(String(raw || '').trim() || fallback);
  const cleaned = base.replace(/[\/:*?"<>|\x00-\x1f]/g, '_').replace(/^\.+$/, '');
  return cleaned || fallback;
}

function timestampSlug() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
}

function hashBufferSha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function hashFileSha256(filePath) {
  let fd = null;
  try {
    const st = fs.statSync(filePath);
    if (!st.isFile() || st.size > MAX_STASH_BYTES) return '';
    const hash = crypto.createHash('sha256');
    fd = fs.openSync(filePath, 'r');
    const buf = Buffer.allocUnsafe(65536);
    let bytesRead = 0;
    while ((bytesRead = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
      hash.update(buf.subarray(0, bytesRead));
    }
    return hash.digest('hex');
  } catch {
    return '';
  } finally {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch {}
    }
  }
}

module.exports = {
  name: 'drop-shelf',

  init(ctx) {
    this._ctx = ctx;
    this.items = [];
    this.icons = new Map();
    this.fallbackIcon = nativeImage.createFromDataURL(FALLBACK_ICON_DATA_URL);
    this.ocrBinaryPromise = null;

    this.stashDir = path.join(ctx.userDataPath, 'shelf-stash');
    this.indexFile = path.join(ctx.userDataPath, 'shelf-index.json');
    try {
      fs.mkdirSync(this.stashDir, { recursive: true });
    } catch {}

    this._loadPersisted();

    this._onAction = (payload) => this.handleAction(payload);
    this._onGetDrag = (id, reply) => reply(this.getDragPayload(id));

    ctx.bus.on('shelf:action', this._onAction);
    ctx.bus.on('shelf:get-drag', this._onGetDrag);
    this.syncRenderer();
  },

  getMaxItems() {
    return Number(this._ctx.config.shelf?.maxItems) || 12;
  },

  _loadPersisted() {
    try {
      if (!fs.existsSync(this.indexFile)) return;
      const parsed = JSON.parse(fs.readFileSync(this.indexFile, 'utf8'));
      if (!Array.isArray(parsed)) return;
      const seenHashes = new Set();
      const kept = [];
      let cleaned = false;

      for (const item of parsed) {
        if (!item || !item.id) continue;
        if (item.kind === 'text') {
          if (!item.content) continue;
          const h = item.hash || `txt:${hashBufferSha256(Buffer.from(String(item.content), 'utf8'))}`;
          if (seenHashes.has(h)) {
            cleaned = true;
            continue;
          }
          seenHashes.add(h);
          kept.push({ ...item, hash: h });
          continue;
        }

        if (!item.path || !fs.existsSync(item.path)) continue;
        const h = item.hash || hashFileSha256(item.path);
        if (h && seenHashes.has(h)) {
          this._cleanupItemFiles(item);
          cleaned = true;
          continue;
        }
        if (h) seenHashes.add(h);
        kept.push({ ...item, hash: h });
      }

      this.items = kept;
      if (cleaned) this._savePersisted();

      for (const item of this.items) {
        if (item.kind !== 'text' && item.path) {
          this._cacheIcon(item).catch(() => {});
        }
      }
    } catch {}
  },

    _savePersisted() {
    try {
      fs.mkdirSync(path.dirname(this.indexFile), { recursive: true });
      fs.writeFileSync(this.indexFile, JSON.stringify(this.items, null, 2), 'utf8');
    } catch {}
  },

  _cleanupItemFiles(item) {
    if (!item || !item.stashed || !item.stashEntryDir) return;
    try {
      const resolvedDir = path.resolve(item.stashEntryDir);
      const resolvedRoot = path.resolve(this.stashDir);
      if (resolvedDir.startsWith(resolvedRoot + path.sep)) {
        fs.rmSync(resolvedDir, { recursive: true, force: true });
      }
    } catch {}
  },

  async _cacheIcon(item) {
    if (!item || !item.path || !fs.existsSync(item.path)) return;
    try {
      if (item.kind === 'image' && NATIVE_THUMB_EXTS.has(item.ext)) {
        const img = nativeImage.createFromPath(item.path);
        if (img && !img.isEmpty()) {
          const sz = img.getSize();
          const resized =
            sz.width >= sz.height
              ? img.resize({ width: Math.min(64, Math.max(24, sz.width)) })
              : img.resize({ height: Math.min(64, Math.max(24, sz.height)) });
          if (resized && !resized.isEmpty()) {
            this.icons.set(item.id, resized);
            return;
          }
        }
      }
    } catch {}

    try {
      const icon = await app.getFileIcon(item.path, { size: 'normal' });
      if (icon && !icon.isEmpty()) {
        this.icons.set(item.id, icon);
      }
    } catch {}
  },

  _stashFileCopy(srcPath, id) {
    const baseName = sanitizeFileName(path.basename(srcPath));
    const entryDir = path.join(this.stashDir, id);
    const destPath = path.join(entryDir, baseName);

    try {
      const st = fs.statSync(srcPath);
      if (st.isFile() && st.size <= MAX_STASH_BYTES) {
        fs.mkdirSync(entryDir, { recursive: true });
        fs.copyFileSync(srcPath, destPath);
        return { path: destPath, stashed: true, stashEntryDir: entryDir, name: baseName };
      }
      if (st.isDirectory()) {
        fs.mkdirSync(entryDir, { recursive: true });
        fs.cpSync(srcPath, destPath, { recursive: true, dereference: false });
        return { path: destPath, stashed: true, stashEntryDir: entryDir, name: baseName };
      }
    } catch (err) {
      console.error('[drop-shelf] stash copy failed, keeping original path:', err.message);
      try { fs.rmSync(entryDir, { recursive: true, force: true }); } catch {}
    }

    return { path: srcPath, stashed: false, stashEntryDir: '', name: baseName };
  },

  serializeItems() {
    return this.items.map(({ id, kind, name, ext, path: filePath, preview, stashed }) => ({
      id,
      kind,
      name,
      ext: ext || '',
      path: filePath || '',
      preview: preview || '',
      stashed: Boolean(stashed),
    }));
  },

  syncRenderer() {
    this._savePersisted();
    this._ctx.sendToRenderer('buddy:shelf', this.serializeItems());
    this._ctx.bus.emit('shelf:changed', { count: this.items.length });
  },

  getDragPayload(id) {
    const item = this.items.find((i) => i.id === id);
    if (!item || !item.path || !fs.existsSync(item.path)) return null;
    let icon = this.icons.get(id);
    if (!icon || icon.isEmpty()) {
      if (item.kind === 'image' && NATIVE_THUMB_EXTS.has(item.ext)) {
        try {
          const img = nativeImage.createFromPath(item.path);
          if (img && !img.isEmpty()) {
            icon = img.resize({ width: 56 });
            this.icons.set(id, icon);
          }
        } catch {}
      }
    }
    if (!icon || icon.isEmpty()) icon = this.fallbackIcon;
    return { file: item.path, icon };
  },

  toast(text, expression = 'happy', ms = 2800) {
    this._ctx.bus.emit('buddy:toast', { text, expression, ms });
  },

  _trimToLimit() {
    while (this.items.length > this.getMaxItems()) {
      const dropped = this.items.pop();
      this.icons.delete(dropped.id);
      this._cleanupItemFiles(dropped);
    }
  },

  async addFiles(paths = [], opts = {}) {
    const list = Array.isArray(paths) ? paths : [];
    const silent = Boolean(opts.silent);
    const cleanupSource = Boolean(opts.cleanupSource);
    let added = 0;
    let skippedDupes = 0;
    let touched = false;
    const iconPromises = [];

    for (const rawPath of list) {
      if (typeof rawPath !== 'string' || !rawPath.trim()) continue;
      const resolved = path.resolve(rawPath);
      if (!fs.existsSync(resolved)) continue;

      const srcHash = hashFileSha256(resolved);

      // Deduplicate by exact file content hash OR matching path (prevents storing identical files twice)
      const existingIdx = this.items.findIndex((i) => {
        if (i.kind === 'text' || !i.path || !fs.existsSync(i.path)) return false;
        if (srcHash && i.hash && i.hash === srcHash) return true;
        return i.origPath === resolved || i.path === resolved;
      });
      if (existingIdx >= 0) {
        const [existing] = this.items.splice(existingIdx, 1);
        if (srcHash && !existing.hash) existing.hash = srcHash;
        this.items.unshift(existing);
        skippedDupes += 1;
        touched = true;
        if (cleanupSource && path.resolve(existing.path) !== resolved) {
          try { fs.unlinkSync(resolved); } catch {}
        }
        continue;
      }

      const id = crypto.randomUUID();
      const stored = this._stashFileCopy(resolved, id);
      if (cleanupSource && stored.stashed) {
        try { fs.unlinkSync(resolved); } catch {}
      }

      const ext = path.extname(stored.path).toLowerCase();
      const kind = IMAGE_EXTS.has(ext) ? 'image' : 'file';
      const displayName =
        cleanupSource && /^spidey-snag-/i.test(stored.name)
          ? `Screenshot-${timestampSlug()}${ext || '.png'}`
          : stored.name;

      const item = {
        id,
        kind,
        path: stored.path,
        origPath: cleanupSource ? '' : resolved,
        stashed: stored.stashed,
        stashEntryDir: stored.stashEntryDir,
        name: displayName,
        ext,
        hash: srcHash || hashFileSha256(stored.path),
      };
      this.items.unshift(item);
      iconPromises.push(this._cacheIcon(item));
      added += 1;
      touched = true;
    }

    this._trimToLimit();

    if (added > 0) {
      await Promise.race([
        Promise.allSettled(iconPromises),
        new Promise((r) => setTimeout(r, 250)),
      ]);
    }

    if (touched) {
      this.syncRenderer();
      if (!silent) {
        if (added > 0 && skippedDupes > 0) {
          this.toast(`Stashed ${added} (${skippedDupes} already held)`, 'celebrate', 2600);
        } else if (added > 0) {
          this.toast(
            added === 1 ? `Stashed ${this.items[0].name}` : `Stashed ${added} items`,
            'celebrate',
            2600
          );
        } else if (skippedDupes > 0) {
          this.toast('Already on shelf — moved to top!', 'thinking', 2000);
        }
      }
    }
  },

    async addFileBlobs(blobs = []) {
    const list = Array.isArray(blobs) ? blobs : [];
    let added = 0;
    let skippedDupes = 0;
    let touched = false;
    const iconPromises = [];

    for (const blob of list) {
      if (!blob || typeof blob.base64 !== 'string' || !blob.base64.length) continue;
      const buf = Buffer.from(blob.base64, 'base64');
      const blobHash = hashBufferSha256(buf);

      const existingIdx = this.items.findIndex(
        (i) => i.kind !== 'text' && i.hash === blobHash && i.path && fs.existsSync(i.path)
      );
      if (existingIdx >= 0) {
        const [existing] = this.items.splice(existingIdx, 1);
        this.items.unshift(existing);
        skippedDupes += 1;
        touched = true;
        continue;
      }

      const id = crypto.randomUUID();
      const mime = String(blob.type || '').toLowerCase();
      const inferredExt = EXT_BY_MIME[mime] || '';
      let baseName = sanitizeFileName(blob.name || '', `Screenshot-${timestampSlug()}${inferredExt || '.png'}`);
      if (!path.extname(baseName) && inferredExt) {
        baseName += inferredExt;
      }

      const entryDir = path.join(this.stashDir, id);
      const destPath = path.join(entryDir, baseName);
      try {
        fs.mkdirSync(entryDir, { recursive: true });
        fs.writeFileSync(destPath, buf);
      } catch (err) {
        console.error('[drop-shelf] failed saving blob:', err.message);
        continue;
      }

      const ext = path.extname(destPath).toLowerCase();
      const kind = IMAGE_EXTS.has(ext) ? 'image' : 'file';
      const item = {
        id,
        kind,
        path: destPath,
        origPath: '',
        stashed: true,
        stashEntryDir: entryDir,
        name: baseName,
        ext,
        hash: blobHash,
      };
      this.items.unshift(item);
      iconPromises.push(this._cacheIcon(item));
      added += 1;
      touched = true;
    }

    this._trimToLimit();

    if (added > 0) {
      await Promise.race([
        Promise.allSettled(iconPromises),
        new Promise((r) => setTimeout(r, 250)),
      ]);
    }

    if (touched) {
      this.syncRenderer();
      if (added > 0) {
        this.toast(
          added === 1 ? `Stashed ${this.items[0].name}` : `Stashed ${added} items`,
          'celebrate',
          2600
        );
      } else if (skippedDupes > 0) {
        this.toast('Already on shelf — moved to top!', 'thinking', 2000);
      }
    }
  },

    async pasteFromClipboard() {
    // 1. Check macOS copied file URL first
    try {
      const fileUrl = clipboard.read('public.file-url');
      if (fileUrl && fileUrl.startsWith('file://')) {
        const decoded = decodeURIComponent(fileUrl.replace(/^file:\/\//, ''));
        if (decoded && fs.existsSync(decoded)) {
          await this.addFiles([decoded]);
          return;
        }
      }
    } catch {}

    // 2. Check clipboard image (e.g. macOS Cmd+Ctrl+Shift+4 screenshot)
    try {
      const img = clipboard.readImage();
      if (img && !img.isEmpty()) {
        const png = img.toPNG();
        if (png && png.length > 0) {
          await this.addFileBlobs([
            {
              name: `Screenshot-${timestampSlug()}.png`,
              type: 'image/png',
              base64: png.toString('base64'),
            },
          ]);
          return;
        }
      }
    } catch {}

    // 3. Fallback to clipboard text (or file path pasted as text)
    const text = (clipboard.readText() || '').trim();
    if (text) {
      if ((text.startsWith('/') || text.startsWith('~/')) && !text.includes('\n')) {
        const expanded = text.startsWith('~/') ? path.join(app.getPath('home'), text.slice(2)) : text;
        if (fs.existsSync(expanded)) {
          await this.addFiles([expanded]);
          return;
        }
      }
      this.addText(text);
      return;
    }

    this.toast('Clipboard is empty.', 'thinking', 2000);
  },

  addText(rawText, opts = {}) {
    const text = String(rawText || '').trim();
    if (!text) return;
    const textHash = `txt:${hashBufferSha256(Buffer.from(text, 'utf8'))}`;
    const existingIdx = this.items.findIndex(
      (i) => i.kind === 'text' && (i.hash === textHash || i.content === text)
    );
    if (existingIdx >= 0) {
      const [existing] = this.items.splice(existingIdx, 1);
      this.items.unshift(existing);
      this.syncRenderer();
      if (!opts.silent) this.toast('Already on shelf — moved to top!', 'thinking', 2000);
      return;
    }

    const id = crypto.randomUUID();
    const firstLine = text.split(/\r?\n/)[0].slice(0, 42);
    this.items.unshift({
      id,
      kind: 'text',
      name: firstLine + (text.length > 42 ? '…' : ''),
      preview: text.slice(0, 200),
      content: text,
      hash: textHash,
    });

    this._trimToLimit();
    this.syncRenderer();
    if (!opts.silent) this.explainItem(id);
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
    const baseOutSource = item.origPath && fs.existsSync(path.dirname(item.origPath)) ? item.origPath : item.path;
    const outPath = uniqueOutputPath(baseOutSource, '-compressed', '.webp');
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
      const baseOutSource = item.origPath && fs.existsSync(path.dirname(item.origPath)) ? item.origPath : item.path;
      const outPath = uniqueOutputPath(baseOutSource, '-compressed', '.webp');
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
      await this.addFiles(payload?.paths || [], {
        silent: Boolean(payload?.silent),
        cleanupSource: Boolean(payload?.cleanupSource),
      });
    } else if (action === 'add-file-blobs') {
      await this.addFileBlobs(payload?.files || []);
    } else if (action === 'paste') {
      await this.pasteFromClipboard();
    } else if (action === 'add-text') {
      this.addText(payload?.text || '', { silent: Boolean(payload?.silent) });
    } else if (action === 'remove') {
      const idx = this.items.findIndex((i) => i.id === payload?.id);
      if (idx >= 0) {
        const [removed] = this.items.splice(idx, 1);
        this.icons.delete(removed.id);
        this._cleanupItemFiles(removed);
        this.syncRenderer();
      }
    } else if (action === 'clear') {
      for (const item of this.items) this._cleanupItemFiles(item);
      this.items = [];
      this.icons.clear();
      this.syncRenderer();
      this.toast('Web-Hammock cleared.', 'neutral', 1800);
    } else if (action === 'copy') {
      const item = this.items.find((i) => i.id === payload?.id);
      if (!item) return;
      if (item.kind === 'text') {
        clipboard.writeText(item.content);
        this.toast('Copied text.', 'happy', 1800);
      } else if (item.kind === 'image' && fs.existsSync(item.path)) {
        const img = nativeImage.createFromPath(item.path);
        if (img && !img.isEmpty()) {
          clipboard.writeImage(img);
          this.toast('Copied image! Press ⌘V anywhere.', 'happy', 2200);
          return;
        }
        clipboard.writeText(item.path);
        this.toast('Copied image path.', 'happy', 1800);
      } else {
        clipboard.writeText(item.path);
        this.toast('Copied file path.', 'happy', 1800);
      }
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
