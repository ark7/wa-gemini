#!/usr/bin/env node
/**
 * Generates multi-size Windows icon (installer/windows/wa-gemini.ico)
 * using pure Node.js (PNG-compressed ICO entries: 256, 48, 32, 16 px).
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_PATH = path.join(__dirname, 'wa-gemini.ico');

// Precompute CRC32 table for PNG chunks
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n += 1) {
  let c = n;
  for (let k = 0; k < 8; k += 1) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function blendPixel(rgba, offset, r, g, b, alpha) {
  const a = Math.max(0, Math.min(1, alpha));
  const inv = 1 - a;
  rgba[offset] = Math.round(r * a + rgba[offset] * inv);
  rgba[offset + 1] = Math.round(g * a + rgba[offset + 1] * inv);
  rgba[offset + 2] = Math.round(b * a + rgba[offset + 2] * inv);
  rgba[offset + 3] = Math.min(255, Math.round(255 * a + rgba[offset + 3] * inv));
}

function renderIconRgba(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const half = size / 2;
  const cornerRadius = size * 0.22;
  const boxHalf = size * 0.45;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const idx = (y * size + x) * 4;
      const px = x + 0.5;
      const py = y + 0.5;

      // Signed distance to rounded square background
      const qx = Math.abs(px - half) - (boxHalf - cornerRadius);
      const qy = Math.abs(py - half) - (boxHalf - cornerRadius);
      const dist =
        Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) +
        Math.min(Math.max(qx, qy), 0) -
        cornerRadius;

      if (dist <= 0.75) {
        const edgeAlpha = dist <= -0.5 ? 1 : Math.max(0, 0.75 - dist);
        // Emerald gradient (#10b981 top-left -> #047857 bottom-right)
        const t = (px + py) / (2 * size);
        const bgR = Math.round(16 * (1 - t) + 4 * t);
        const bgG = Math.round(185 * (1 - t) + 120 * t);
        const bgB = Math.round(129 * (1 - t) + 87 * t);
        rgba[idx] = bgR;
        rgba[idx + 1] = bgG;
        rgba[idx + 2] = bgB;
        rgba[idx + 3] = Math.round(255 * edgeAlpha);
      }

      // White speech bubble ring + core
      const nx = (px - half) / size;
      const ny = (py - half * 0.96) / size;
      const rOuter = Math.hypot(nx, ny);
      if (rOuter <= 0.29) {
        const ringAlpha = rOuter <= 0.27 ? 1 : (0.29 - rOuter) / 0.02;
        blendPixel(rgba, idx, 255, 255, 255, ringAlpha);
      }

      // Speech bubble tail (bottom-left diagonal)
      const tailDist =
        px / size >= 0.22 &&
        px / size <= 0.38 &&
        py / size >= 0.58 &&
        py / size <= 0.76 &&
        px / size + py / size >= 0.88 &&
        px / size + py / size <= 1.03;
      if (tailDist) {
        blendPixel(rgba, idx, 255, 255, 255, 1);
      }

      // Emerald 4-point AI spark inside white bubble
      const sx = Math.abs(nx);
      const sy = Math.abs(ny);
      const starCurve = Math.pow(sx / 0.16, 0.65) + Math.pow(sy / 0.16, 0.65);
      if (starCurve <= 1.0) {
        blendPixel(rgba, idx, 5, 150, 105, 1);
      }
    }
  }

  return rgba;
}

function encodePng(size, rgba) {
  const stride = size * 4;
  const raw = Buffer.alloc((stride + 1) * size);
  for (let y = 0; y < size; y += 1) {
    raw[y * (stride + 1)] = 0; // filter None
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function buildIco(sizes) {
  const entries = sizes.map((size) => {
    const png = encodePng(size, renderIconRgba(size));
    return { size, png };
  });

  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type 1 = ICO
  header.writeUInt16LE(entries.length, 4);

  const dir = Buffer.alloc(entries.length * 16);
  let offset = 6 + dir.length;

  entries.forEach((entry, i) => {
    const base = i * 16;
    dir[base] = entry.size >= 256 ? 0 : entry.size;
    dir[base + 1] = entry.size >= 256 ? 0 : entry.size;
    dir[base + 2] = 0;
    dir[base + 3] = 0;
    dir.writeUInt16LE(1, base + 4);
    dir.writeUInt16LE(32, base + 6);
    dir.writeUInt32LE(entry.png.length, base + 8);
    dir.writeUInt32LE(offset, base + 12);
    offset += entry.png.length;
  });

  return Buffer.concat([header, dir, ...entries.map((e) => e.png)]);
}

const icoBuffer = buildIco([256, 48, 32, 16]);
fs.writeFileSync(OUT_PATH, icoBuffer);
console.log(`Generated ${OUT_PATH} (${icoBuffer.length} bytes)`);
