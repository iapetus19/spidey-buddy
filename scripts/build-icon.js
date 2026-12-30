const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const SIZE = 1024;
const OUT = path.resolve(__dirname, '..', 'build', 'icon.png');

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function roundedRectDist(px, py, cx, cy, hw, hh, r) {
  const qx = Math.abs(px - cx) - hw + r;
  const qy = Math.abs(py - cy) - hh + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

function blend(row, idx, r, g, b, a) {
  if (a <= 0) return;
  const srcA = clamp(a, 0, 1);
  const dstA = row[idx + 3] / 255;
  const outA = srcA + dstA * (1 - srcA);
  if (outA <= 0) return;
  row[idx] = Math.round((r * srcA + row[idx] * dstA * (1 - srcA)) / outA);
  row[idx + 1] = Math.round((g * srcA + row[idx + 1] * dstA * (1 - srcA)) / outA);
  row[idx + 2] = Math.round((b * srcA + row[idx + 2] * dstA * (1 - srcA)) / outA);
  row[idx + 3] = Math.round(outA * 255);
}

// Evaluate angled Spider-Man eye lens signed distance in symmetric left-side coords
function eyeAlpha(sx, y, pad) {
  const ax = 290, ay = 438;
  const bx = 472, by = 576;
  const dx = bx - ax, dy = by - ay;
  const len = Math.hypot(dx, dy);
  const tx = dx / len, ty = dy / len;
  const nx = -ty, ny = tx;

  const px = sx - ax, py = y - ay;
  const u = (px * tx + py * ty) / len;
  const v = px * nx + py * ny;

  const uPad = pad / len;
  if (u < -uPad || u > 1 + uPad) return 0;

  const uc = clamp(u, 0, 1);
  const s = Math.sin(Math.PI * uc);
  const vTop = -14 * s - pad;
  const vBot = 132 * Math.pow(s, 0.78) * (1.1 - 0.22 * uc) + pad;

  const dVert = Math.min(v - vTop, vBot - v);
  const dHorz = Math.min((u + uPad) * len, (1 + uPad - u) * len);
  const d = Math.min(dVert, dHorz);
  return clamp(d / 3.0 + 0.5, 0, 1);
}

const rows = [];
for (let y = 0; y < SIZE; y++) {
  const row = Buffer.alloc(1 + SIZE * 4, 0);
  for (let x = 0; x < SIZE; x++) {
    const idx = 1 + x * 4;

    // macOS squircle-ish padded tile (824x824 centered)
    const dTile = roundedRectDist(x, y, 512, 512, 412, 412, 184);
    const tileA = clamp(0.5 - dTile / 2.5, 0, 1);
    if (tileA <= 0) continue;

    // Matte warm-espresso base with soft crimson vignette
    const grad = Math.hypot((x - 512) / 520, (y - 460) / 520);
    const glow = clamp(1 - grad, 0, 1) * 0.24;
    const bgR = Math.round(29 + glow * 130);
    const bgG = Math.round(32 + glow * 20);
    const bgB = Math.round(33 + glow * 16);
    blend(row, idx, bgR, bgG, bgB, tileA);

    // Subtle matte border ring
    if (dTile > -10 && dTile < 0) {
      blend(row, idx, 80, 73, 69, tileA * 0.55);
    }

    // Spidey head silhouette (slightly narrower at chin)
    const chinNarrow = y > 520 ? (y - 520) / 1400 : 0;
    const rx = 286 * (1 - chinNarrow);
    const ry = 326;
    const headD = (Math.hypot((x - 512) / rx, (y - 518) / ry) - 1) * 290;

    // Dark head outline
    const outlineA = clamp(0.5 - (headD - 20) / 3.0, 0, 1);
    if (outlineA > 0) blend(row, idx, 21, 21, 30, outlineA * tileA);

    // Crimson mask fill + subtle lighting
    const fillA = clamp(0.5 - headD / 3.0, 0, 1);
    if (fillA > 0) {
      const shade = clamp((512 - y) / 480, -0.35, 0.28);
      const spec = Math.hypot((x - 425) / 130, (y - 315) / 95);
      const hi = clamp(1 - spec, 0, 1) * 0.26;
      const r = clamp(Math.round(204 + shade * 38 + hi * 55), 0, 255);
      const g = clamp(Math.round(36 + shade * 14 + hi * 75), 0, 255);
      const b = clamp(Math.round(29 + shade * 10 + hi * 68), 0, 255);
      blend(row, idx, r, g, b, fillA * tileA);

      // Subtle mask webbing centered at nose (512, 558)
      const wx = x - 512;
      const wy = y - 558;
      const wr = Math.hypot(wx, wy);
      const ang = Math.atan2(wy, wx);
      const spokeStep = Math.PI / 4;
      const nearSpoke = Math.abs(((ang + Math.PI) % spokeStep) - spokeStep / 2);
      const spokeDist = Math.abs(Math.sin(nearSpoke - spokeStep / 2)) * wr;
      const ringDist = Math.min(
        Math.abs(wr - 96),
        Math.abs(wr - 178),
        Math.abs(wr - 262)
      );
      if (spokeDist < 4.5 || ringDist < 4.2) {
        blend(row, idx, 42, 16, 16, fillA * tileA * 0.42);
      }
    }

    // Symmetrical angled lenses
    const sx = x <= 512 ? x : 1024 - x;
    const eyeOuter = eyeAlpha(sx, y, 22);
    if (eyeOuter > 0) blend(row, idx, 21, 21, 30, eyeOuter * tileA);
    const eyeInner = eyeAlpha(sx, y, 0);
    if (eyeInner > 0) blend(row, idx, 251, 241, 199, eyeInner * tileA);
  }
  rows.push(row);
}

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

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0);
ihdr.writeUInt32BE(SIZE, 4);
ihdr[8] = 8;
ihdr[9] = 6;

const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const png = Buffer.concat([
  sig,
  chunk('IHDR', ihdr),
  chunk('IDAT', zlib.deflateSync(Buffer.concat(rows))),
  chunk('IEND', Buffer.alloc(0)),
]);

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, png);
console.log('[build-icon] Wrote build/icon.png (' + Math.round(png.length / 1024) + ' KB)');
