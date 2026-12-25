import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ICONS_DIR = path.resolve(__dirname, '..', 'icons');

/* Tabella CRC32 per chunk PNG standard */
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  crcTable[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filtro None
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0))
  ]);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function sampleChip(px, py, cx, cy, R, palette) {
  const dx = px - cx;
  const dy = py - cy;
  const d = Math.hypot(dx, dy);
  if (d > R) return null;

  // Bordo oro esterno
  if (d > R * 0.945) return palette.gold;

  // Fascia esterna con 6 tacche da casinò
  if (d > R * 0.65) {
    const angle = (Math.atan2(dy, dx) + Math.PI * 2) % (Math.PI * 2);
    const sector = (angle / (Math.PI * 2)) * 6;
    const frac = sector - Math.floor(sector);
    if (frac < 0.28) return palette.stripe;
    return palette.base;
  }

  // Anello oro interno
  if (d > R * 0.595) return palette.gold;

  // Disco centrale con piccolo anello tratteggiato decorativo
  if (d > R * 0.47 && d < R * 0.505) {
    const angle = (Math.atan2(dy, dx) + Math.PI * 2) % (Math.PI * 2);
    const dash = (angle / (Math.PI * 2)) * 18;
    if (dash - Math.floor(dash) < 0.5) return palette.gold;
  }

  // Simbolo centrale stilizzato a diamante (seme di quadri da carte!)
  const ax = Math.abs(dx) / (R * 0.26);
  const ay = Math.abs(dy) / (R * 0.33);
  if (ax + ay <= 1.0) {
    return palette.symbol;
  }

  return palette.inner;
}

/**
 * Campionamento colore in coordinate normalizzate [0, 1] x [0, 1]
 */
function sampleScene(u, v, maskable) {
  // Arrotondamento angoli per icona non-maskable
  if (!maskable) {
    const margin = 0.21;
    const qx = Math.max(0, Math.abs(u - 0.5) - (0.5 - margin));
    const qy = Math.max(0, Math.abs(v - 0.5) - (0.5 - margin));
    if (Math.hypot(qx, qy) > margin) {
      return [0, 0, 0, 0];
    }
  }

  // Sfondo tappeto verde casinò radiale
  const distCenter = Math.hypot(u - 0.5, v - 0.42);
  const t = Math.min(1, distCenter / 0.72);
  let r = lerp(20, 6, t);
  let g = lerp(108, 38, t);
  let b = lerp(59, 20, t);

  // Cornice sottile oro sul tappeto
  const pad = maskable ? 0.11 : 0.055;
  const bx = Math.abs(u - 0.5);
  const by = Math.abs(v - 0.5);
  const borderTarget = 0.5 - pad;
  if (!maskable) {
    const rCorner = 0.17;
    const cx = Math.max(0, bx - (borderTarget - rCorner));
    const cy = Math.max(0, by - (borderTarget - rCorner));
    const cornerDist = Math.hypot(cx, cy);
    if (
      bx <= borderTarget &&
      by <= borderTarget &&
      Math.abs(cornerDist - rCorner) < 0.008 &&
      (cx > 0 || cy > 0)
    ) {
      r = lerp(r, 240, 0.45);
      g = lerp(g, 201, 0.45);
      b = lerp(b, 92, 0.45);
    } else if (
      ((Math.abs(bx - borderTarget) < 0.006 && by <= borderTarget - rCorner) ||
        (Math.abs(by - borderTarget) < 0.006 && bx <= borderTarget - rCorner))
    ) {
      r = lerp(r, 240, 0.45);
      g = lerp(g, 201, 0.45);
      b = lerp(b, 92, 0.45);
    }
  }

  const scale = maskable ? 0.84 : 1.0;
  const c1x = 0.5 + (0.39 - 0.5) * scale;
  const c1y = 0.5 + (0.38 - 0.5) * scale;
  const c1R = 0.225 * scale;

  const c2x = 0.5 + (0.575 - 0.5) * scale;
  const c2y = 0.5 + (0.585 - 0.5) * scale;
  const c2R = 0.255 * scale;

  // Ombra fiche 1 (posteriore Nera/Oro)
  const sh1 = Math.hypot(u - c1x, v - (c1y + 0.025));
  if (sh1 < c1R * 1.06) {
    const k = Math.max(0, 1 - sh1 / (c1R * 1.06)) * 0.42;
    r *= 1 - k;
    g *= 1 - k;
    b *= 1 - k;
  }

  const blackChip = sampleChip(u, v, c1x, c1y, c1R, {
    base: [26, 26, 30],
    inner: [39, 39, 45],
    stripe: [240, 201, 92],
    gold: [240, 201, 92],
    symbol: [240, 201, 92]
  });
  if (blackChip) {
    [r, g, b] = blackChip;
  }

  // Ombra fiche 2 (anteriore Rossa/Bianca/Oro)
  const sh2 = Math.hypot(u - c2x, v - (c2y + 0.028));
  if (sh2 < c2R * 1.06 && Math.hypot(u - c2x, v - c2y) > c2R) {
    const k = Math.max(0, 1 - (sh2 - c2R * 0.85) / (c2R * 0.25)) * 0.45;
    r *= 1 - Math.min(0.45, Math.max(0, k));
    g *= 1 - Math.min(0.45, Math.max(0, k));
    b *= 1 - Math.min(0.45, Math.max(0, k));
  }

  const redChip = sampleChip(u, v, c2x, c2y, c2R, {
    base: [202, 30, 30],
    inner: [155, 24, 24],
    stripe: [252, 251, 247],
    gold: [250, 218, 125],
    symbol: [252, 251, 247]
  });
  if (redChip) {
    [r, g, b] = redChip;
  }

  return [Math.round(r), Math.round(g), Math.round(b), 255];
}

function renderIconPng(size, maskable = false) {
  const buf = Buffer.alloc(size * size * 4);
  // Supersampling 2x2 per bordi morbidi e anti-aliasing pulito
  const offsets = [0.25, 0.75];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let sr = 0;
      let sg = 0;
      let sb = 0;
      let sa = 0;

      for (const oy of offsets) {
        for (const ox of offsets) {
          const u = (x + ox) / size;
          const v = (y + oy) / size;
          const [r, g, b, a] = sampleScene(u, v, maskable);
          sr += r * (a / 255);
          sg += g * (a / 255);
          sb += b * (a / 255);
          sa += a;
        }
      }

      const idx = (y * size + x) * 4;
      const avgA = sa / 4;
      if (avgA <= 0) {
        buf[idx] = 0;
        buf[idx + 1] = 0;
        buf[idx + 2] = 0;
        buf[idx + 3] = 0;
      } else {
        const alphaNorm = avgA / 255;
        buf[idx] = Math.min(255, Math.round(sr / 4 / alphaNorm));
        buf[idx + 1] = Math.min(255, Math.round(sg / 4 / alphaNorm));
        buf[idx + 2] = Math.min(255, Math.round(sb / 4 / alphaNorm));
        buf[idx + 3] = Math.round(avgA);
      }
    }
  }

  return encodePng(size, size, buf);
}

fs.mkdirSync(ICONS_DIR, { recursive: true });
fs.writeFileSync(path.join(ICONS_DIR, 'icon-180.png'), renderIconPng(180, false));
fs.writeFileSync(path.join(ICONS_DIR, 'icon-192.png'), renderIconPng(192, false));
fs.writeFileSync(path.join(ICONS_DIR, 'icon-512.png'), renderIconPng(512, false));
fs.writeFileSync(path.join(ICONS_DIR, 'icon-maskable-512.png'), renderIconPng(512, true));

console.log('Icone PNG fiches generate con successo in icons/');
