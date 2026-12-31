#!/usr/bin/env node
/*
 * Generates the PWA icons with zero dependencies (pure Node: zlib + a tiny PNG encoder).
 * Output goes to public/icons/. Re-run with `npm run icons` after changing the design.
 *
 *   icon-192.png, icon-512.png            regular icons
 *   icon-maskable-512.png                 safe-zone padded for Android adaptive masks
 *   apple-touch-icon.png                  180×180 for iOS home screen
 *   favicon.svg / icons.svg               vector versions
 */
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, '..', 'public', 'icons');
mkdirSync(outDir, { recursive: true });

const BG_TOP = [19, 32, 47];
const BG_BOTTOM = [5, 7, 10];
const YELLOW = [255, 194, 14];
const WHITE = [244, 246, 248];

/** Colour of a pixel in normalised coords (0..1). `maskable` shrinks the artwork into the safe zone. */
function shade(u, v, maskable) {
  const s = maskable ? 0.64 : 1; // Android adaptive-icon safe zone is the central ~60%
  const x = (u - 0.5) / s + 0.5;
  const y = (v - 0.5) / s + 0.5;

  const t = Math.min(1, Math.max(0, v));
  let col = BG_TOP.map((c, i) => c + (BG_BOTTOM[i] - c) * t);

  // Diagonal "street" band: a yellow stripe sloping up to the right.
  const band = Math.abs((x - 0.5) * 1.0 + (y - 0.5) * 1.6 + 0.02);
  if (x > 0.12 && x < 0.88 && y > 0.12 && y < 0.88) {
    if (band < 0.11) col = YELLOW;
    // Dashed white centre line inside the band.
    const dash = Math.abs((x - 0.5) * 1.0 + (y - 0.5) * 1.6 + 0.02);
    if (dash < 0.012 && Math.floor((x + y) * 9) % 2 === 0) col = WHITE;
  }
  return col;
}

function crc32(buf) {
  let table = crc32.table;
  if (!table) {
    table = crc32.table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (const b of buf) crc = table[(crc ^ b) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function encodePNG(size, maskable) {
  const raw = Buffer.alloc((size * 3 + 1) * size);
  let o = 0;
  for (let y = 0; y < size; y++) {
    raw[o++] = 0; // filter: none
    for (let x = 0; x < size; x++) {
      // 4× supersampling for smooth diagonal edges.
      let r = 0, g = 0, b = 0;
      for (let sy = 0; sy < 2; sy++) {
        for (let sx = 0; sx < 2; sx++) {
          const [pr, pg, pb] = shade((x + (sx + 0.5) / 2) / size, (y + (sy + 0.5) / 2) / size, maskable);
          r += pr; g += pg; b += pb;
        }
      }
      raw[o++] = Math.round(r / 4);
      raw[o++] = Math.round(g / 4);
      raw[o++] = Math.round(b / 4);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type: RGB
  ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#132f47"/>
      <stop offset="1" stop-color="#05070a"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="96" fill="url(#bg)"/>
  <path d="M96 416 L336 96 L416 96 L176 416 Z" fill="#ffc20e"/>
  <path d="M250 300 L300 230" stroke="#f4f6f8" stroke-width="10" stroke-dasharray="26 18" stroke-linecap="round"/>
</svg>
`;

writeFileSync(join(outDir, 'icon-192.png'), encodePNG(192, false));
writeFileSync(join(outDir, 'icon-512.png'), encodePNG(512, false));
writeFileSync(join(outDir, 'icon-maskable-512.png'), encodePNG(512, true));
writeFileSync(join(outDir, 'apple-touch-icon.png'), encodePNG(180, false));
writeFileSync(join(outDir, 'icons.svg'), SVG);
writeFileSync(join(outDir, 'favicon.svg'), SVG);
console.log('[KX] icons written to public/icons/');
