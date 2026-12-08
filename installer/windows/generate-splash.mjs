#!/usr/bin/env node
/**
 * Generates a clean 24-bit uncompressed Windows BMP splash screen
 * (installer/windows/portable-splash.bmp, 480x240) for NSIS Portable startup
 * using pure Node.js (zero native/external dependencies).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_PATH = path.join(__dirname, 'portable-splash.bmp');

const WIDTH = 480;
const HEIGHT = 240;

// Compact 5x7 uppercase/lowercase bitmap font for crisp native splash text
const FONT_5X7 = {
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
  '.': ['00000', '00000', '00000', '00000', '00000', '01100', '01100'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  '&': ['01100', '10010', '10100', '01000', '10101', '10010', '01101'],
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01111', '10000', '10000', '10000', '10000', '10000', '01111'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01111', '10000', '10000', '10111', '10001', '10001', '01110'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
};

function createCanvas(w, h) {
  return Buffer.alloc(w * h * 3); // RGB top-to-bottom
}

function setPixel(rgb, x, y, r, g, b, alpha = 1) {
  if (x < 0 || y < 0 || x >= WIDTH || y >= HEIGHT) return;
  const idx = (y * WIDTH + x) * 3;
  const a = Math.max(0, Math.min(1, alpha));
  const inv = 1 - a;
  rgb[idx] = Math.round(r * a + rgb[idx] * inv);
  rgb[idx + 1] = Math.round(g * a + rgb[idx + 1] * inv);
  rgb[idx + 2] = Math.round(b * a + rgb[idx + 2] * inv);
}

function drawRoundedRect(rgb, x0, y0, w, h, radius, colorFn) {
  const cx = x0 + w / 2;
  const cy = y0 + h / 2;
  const hw = w / 2;
  const hh = h / 2;
  for (let y = Math.floor(y0) - 1; y <= Math.ceil(y0 + h) + 1; y += 1) {
    for (let x = Math.floor(x0) - 1; x <= Math.ceil(x0 + w) + 1; x += 1) {
      const qx = Math.abs(x + 0.5 - cx) - (hw - radius);
      const qy = Math.abs(y + 0.5 - cy) - (hh - radius);
      const dist =
        Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) +
        Math.min(Math.max(qx, qy), 0) -
        radius;
      if (dist <= 0.75) {
        const alpha = dist <= -0.5 ? 1 : Math.max(0, 0.75 - dist);
        const [r, g, b] = colorFn(x, y);
        setPixel(rgb, x, y, r, g, b, alpha);
      }
    }
  }
}

function drawTextCentered(rgb, text, centerX, topY, scale, color) {
  const upper = text.toUpperCase();
  const charW = 5 * scale;
  const gap = Math.max(1, scale);
  const totalW = upper.length * charW + Math.max(0, upper.length - 1) * gap;
  let cursorX = Math.round(centerX - totalW / 2);

  for (const ch of upper) {
    const glyph = FONT_5X7[ch] || FONT_5X7[' '];
    for (let row = 0; row < glyph.length; row += 1) {
      for (let col = 0; col < glyph[row].length; col += 1) {
        if (glyph[row][col] !== '1') continue;
        for (let sy = 0; sy < scale; sy += 1) {
          for (let sx = 0; sx < scale; sx += 1) {
            setPixel(rgb, cursorX + col * scale + sx, topY + row * scale + sy, color[0], color[1], color[2], 1);
          }
        }
      }
    }
    cursorX += charW + gap;
  }
}

function drawLineSegment(rgb, x1, y1, x2, y2, thickness, color) {
  const minX = Math.floor(Math.min(x1, x2) - thickness - 1);
  const maxX = Math.ceil(Math.max(x1, x2) + thickness + 1);
  const minY = Math.floor(Math.min(y1, y2) - thickness - 1);
  const maxY = Math.ceil(Math.max(y1, y2) + thickness + 1);
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy || 1;
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / lenSq));
      const dist = Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy));
      if (dist <= thickness + 0.7) {
        const alpha = dist <= thickness - 0.5 ? 1 : Math.max(0, thickness + 0.7 - dist);
        setPixel(rgb, x, y, color[0], color[1], color[2], alpha);
      }
    }
  }
}

function encodeBmp24(rgb, width, height) {
  const rowStride = Math.ceil((width * 3) / 4) * 4;
  const pixelBytes = rowStride * height;
  const fileSize = 54 + pixelBytes;
  const buf = Buffer.alloc(fileSize);

  // BITMAPFILEHEADER (14 bytes)
  buf.write('BM', 0, 'ascii');
  buf.writeUInt32LE(fileSize, 2);
  buf.writeUInt32LE(0, 6);
  buf.writeUInt32LE(54, 10);

  // BITMAPINFOHEADER (40 bytes)
  buf.writeUInt32LE(40, 14);
  buf.writeInt32LE(width, 18);
  buf.writeInt32LE(height, 22); // positive = bottom-up rows
  buf.writeUInt16LE(1, 26); // planes
  buf.writeUInt16LE(24, 28); // bpp
  buf.writeUInt32LE(0, 30); // BI_RGB uncompressed
  buf.writeUInt32LE(pixelBytes, 34);
  buf.writeInt32LE(2835, 38); // 72 DPI X
  buf.writeInt32LE(2835, 42); // 72 DPI Y
  buf.writeUInt32LE(0, 46);
  buf.writeUInt32LE(0, 50);

  for (let y = 0; y < height; y += 1) {
    const srcRow = (height - 1 - y) * width * 3;
    const dstRow = 54 + y * rowStride;
    for (let x = 0; x < width; x += 1) {
      const si = srcRow + x * 3;
      const di = dstRow + x * 3;
      buf[di] = rgb[si + 2]; // B
      buf[di + 1] = rgb[si + 1]; // G
      buf[di + 2] = rgb[si]; // R
    }
  }
  return buf;
}

function renderSplash() {
  const rgb = createCanvas(WIDTH, HEIGHT);

  // Soft dark-slate to deep-emerald background gradient
  for (let y = 0; y < HEIGHT; y += 1) {
    for (let x = 0; x < WIDTH; x += 1) {
      const t = (x * 0.4 + y * 0.6) / (WIDTH * 0.4 + HEIGHT * 0.6);
      const r = Math.round(15 * (1 - t) + 6 * t);
      const g = Math.round(23 * (1 - t) + 54 * t);
      const b = Math.round(42 * (1 - t) + 46 * t);
      setPixel(rgb, x, y, r, g, b, 1);
    }
  }

  // Subtle emerald border frame
  for (let x = 0; x < WIDTH; x += 1) {
    for (let d = 0; d < 2; d += 1) {
      setPixel(rgb, x, d, 16, 185, 129, 0.75);
      setPixel(rgb, x, HEIGHT - 1 - d, 16, 185, 129, 0.75);
    }
  }
  for (let y = 0; y < HEIGHT; y += 1) {
    for (let d = 0; d < 2; d += 1) {
      setPixel(rgb, d, y, 16, 185, 129, 0.75);
      setPixel(rgb, WIDTH - 1 - d, y, 16, 185, 129, 0.75);
    }
  }

  // Centered emerald icon badge
  const badgeSize = 68;
  const badgeX = Math.round((WIDTH - badgeSize) / 2);
  const badgeY = 34;
  drawRoundedRect(rgb, badgeX, badgeY, badgeSize, badgeSize, 16, (x, y) => {
    const t = ((x - badgeX) + (y - badgeY)) / (2 * badgeSize);
    return [
      Math.round(16 * (1 - t) + 4 * t),
      Math.round(185 * (1 - t) + 120 * t),
      Math.round(129 * (1 - t) + 87 * t),
    ];
  });

  // Crisp white "W" emblem inside badge
  const wColor = [255, 255, 255];
  const bx = badgeX;
  const by = badgeY;
  drawLineSegment(rgb, bx + 16, by + 19, bx + 24, by + 49, 3.3, wColor);
  drawLineSegment(rgb, bx + 24, by + 49, bx + 34, by + 30, 3.1, wColor);
  drawLineSegment(rgb, bx + 34, by + 30, bx + 44, by + 49, 3.1, wColor);
  drawLineSegment(rgb, bx + 44, by + 49, bx + 52, by + 19, 3.3, wColor);

  // Title: WA-GEMINI
  drawTextCentered(rgb, 'WA-GEMINI', WIDTH / 2, 120, 4, [248, 250, 252]);

  // Subtitle: AI SALES & SUPERVISOR
  drawTextCentered(rgb, 'AI SALES & SUPERVISOR', WIDTH / 2, 162, 2, [167, 243, 208]);

  // Status line: MEMBUKA APLIKASI PORTABLE...
  drawTextCentered(rgb, 'MEMBUKA APLIKASI PORTABLE...', WIDTH / 2, 194, 2, [148, 163, 184]);

  // Accent progress bar strip at bottom
  drawRoundedRect(rgb, 140, 218, 200, 5, 2, () => [16, 185, 129]);

  return encodeBmp24(rgb, WIDTH, HEIGHT);
}

const bmp = renderSplash();
fs.writeFileSync(OUT_PATH, bmp);
console.log(`[splash] Generated ${OUT_PATH} (${WIDTH}x${HEIGHT} 24-bit BMP, ${(bmp.length / 1024).toFixed(1)} KB)`);
