const zlib = require('zlib');

// Minimal zero-dependency 18x18 monochrome template PNG (Spidey mask silhouette)
function createMaskTemplateIcon(nativeImage) {
  const size = 18;
  const rows = [];
  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(1 + size * 4, 0);
    for (let x = 0; x < size; x++) {
      const dx = (x - 8.5) / 6.2;
      const dy = (y - 9.0) / 7.2;
      const insideHead = dx * dx + dy * dy <= 1.0;
      // Cut out two angled Spidey eye lenses
      const leftEye = x >= 4 && x <= 7 && y >= 7 && y <= 10 && (x + y >= 12 && x + y <= 16);
      const rightEye = x >= 10 && x <= 13 && y >= 7 && y <= 10 && ((17 - x) + y >= 12 && (17 - x) + y <= 16);
      if (insideHead && !leftEye && !rightEye) {
        const idx = 1 + x * 4;
        row[idx] = 0;
        row[idx + 1] = 0;
        row[idx + 2] = 0;
        row[idx + 3] = 255;
      }
    }
    rows.push(row);
  }

  const raw = Buffer.concat(rows);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA

  function crc32(buf) {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
      c ^= buf[i];
      for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
    return (c ^ 0xffffffff) >>> 0;
  }

  function chunk(type, data) {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const t = Buffer.from(type, 'ascii');
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
    return Buffer.concat([len, t, data, crcBuf]);
  }

  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const png = Buffer.concat([
    sig,
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);

  const img = nativeImage.createFromBuffer(png);
  img.setTemplateImage(true);
  return img;
}

function createTray({
  app,
  Tray,
  Menu,
  nativeImage,
  version,
  onOpenPanel,
  onHopDisplay,
  onCheckUpdates,
  onQuit,
}) {
  let tray = null;

  function buildMenu() {
    const login = app.getLoginItemSettings?.() || { openAtLogin: false };
    return Menu.buildFromTemplate([
      { label: `Spidey Buddy v${version}`, enabled: false },
      { type: 'separator' },
      { label: 'Suit Wardrobe', click: () => onOpenPanel('suits') },
      { label: 'Drop Shelf', click: () => onOpenPanel('shelf') },
      { label: 'Pomodoro Focus', click: () => onOpenPanel('pomo') },
      { label: 'Switch Display', click: () => onHopDisplay() },
      { type: 'separator' },
      {
        label: 'Launch at Login',
        type: 'checkbox',
        checked: Boolean(login.openAtLogin),
        click: (item) => {
          try {
            app.setLoginItemSettings({ openAtLogin: item.checked });
          } catch {}
        },
      },
      { label: 'Check for Updates...', click: () => onCheckUpdates() },
      { type: 'separator' },
      { label: 'Quit Spidey', click: () => onQuit() },
    ]);
  }

  function initTray() {
    if (tray || process.platform !== 'darwin') return tray;
    const icon = createMaskTemplateIcon(nativeImage);
    tray = new Tray(icon);
    tray.setToolTip(`Spidey Buddy v${version}`);
    tray.on('click', () => tray.popUpContextMenu(buildMenu()));
    tray.on('right-click', () => tray.popUpContextMenu(buildMenu()));
    app.on('before-quit', destroyTray);
    return tray;
  }

  function destroyTray() {
    if (tray && !tray.isDestroyed()) {
      tray.destroy();
    }
    tray = null;
  }

  return { initTray, destroyTray };
}

module.exports = { createTray };
