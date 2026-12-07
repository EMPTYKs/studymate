#!/usr/bin/env node
/**
 * 生成应用内线性图标（96x96 PNG，透明背景）。
 * 用于首页快捷入口、专项、我的菜单、家长中心等，替换文字占位图标。
 */
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const SIZE = 96;
const SS = 4;
const OUT = join(process.cwd(), 'miniprogram', 'images', 'icons');
const WHITE = '#FFFFFF';
const BRAND = '#3D6BFF';

const inCircle = (x, y, cx, cy, r) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
const inRing = (x, y, cx, cy, r, t) => {
  const d = Math.hypot(x - cx, y - cy);
  return d <= r + t / 2 && d >= r - t / 2;
};
const inRRect = (x, y, rx, ry, w, h, r) => {
  if (x < rx || y < ry || x > rx + w || y > ry + h) return false;
  const cx = Math.max(rx + r, Math.min(x, rx + w - r));
  const cy = Math.max(ry + r, Math.min(y, ry + h - r));
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
};
const inStrokeRRect = (x, y, rx, ry, w, h, r, t) =>
  inRRect(x, y, rx, ry, w, h, r) &&
  !inRRect(x, y, rx + t / 2, ry + t / 2, w - t, h - t, Math.max(1, r - t / 2));
const inSeg = (x, y, x1, y1, x2, y2, t) => {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = dx * dx + dy * dy;
  let u = len === 0 ? 0 : ((x - x1) * dx + (y - y1) * dy) / len;
  u = Math.max(0, Math.min(1, u));
  const px = x1 + u * dx;
  const py = y1 + u * dy;
  return (x - px) ** 2 + (y - py) ** 2 <= (t / 2) ** 2;
};
const inPoly = (x, y, points) => {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i];
    const [xj, yj] = points[j];
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
};
const inStar4 = (x, y, cx, cy, r) =>
  Math.pow(Math.abs(x - cx), 0.62) + Math.pow(Math.abs(y - cy), 0.62) <= Math.pow(r, 0.62);
const inArcRing = (x, y, cx, cy, r, t, from, to) => {
  if (!inRing(x, y, cx, cy, r, t)) return false;
  let angle = Math.atan2(y - cy, x - cx);
  if (angle < 0) angle += Math.PI * 2;
  let a0 = from < 0 ? from + Math.PI * 2 : from;
  let a1 = to < 0 ? to + Math.PI * 2 : to;
  if (a0 <= a1) return angle >= a0 && angle <= a1;
  return angle >= a0 || angle <= a1;
};

const ICONS = {
  calculator: (x, y) =>
    inStrokeRRect(x, y, 18, 10, 60, 76, 10, 6) ||
    inRRect(x, y, 28, 22, 40, 15, 4) ||
    inCircle(x, y, 34, 54, 4) ||
    inCircle(x, y, 48, 54, 4) ||
    inCircle(x, y, 62, 54, 4) ||
    inCircle(x, y, 34, 70, 4) ||
    inCircle(x, y, 48, 70, 4) ||
    inCircle(x, y, 62, 70, 4),
  library: (x, y) =>
    inStrokeRRect(x, y, 16, 16, 64, 16, 4, 5) ||
    inStrokeRRect(x, y, 16, 40, 64, 16, 4, 5) ||
    inStrokeRRect(x, y, 16, 64, 64, 16, 4, 5),
  refresh: (x, y) =>
    inRing(x, y, 48, 48, 28, 6) ||
    inPoly(x, y, [
      [66, 12],
      [82, 16],
      [72, 30],
    ]),
  sparkle: (x, y) =>
    inStar4(x, y, 42, 52, 28) || inStar4(x, y, 74, 24, 11),
  import: (x, y) =>
    inSeg(x, y, 20, 58, 20, 76, 6) ||
    inSeg(x, y, 20, 76, 76, 76, 6) ||
    inSeg(x, y, 76, 76, 76, 58, 6) ||
    inSeg(x, y, 48, 14, 48, 54, 6) ||
    inSeg(x, y, 34, 42, 48, 56, 6) ||
    inSeg(x, y, 62, 42, 48, 56, 6),
  chart: (x, y) =>
    inSeg(x, y, 16, 80, 84, 80, 6) ||
    inRRect(x, y, 24, 52, 14, 24, 3) ||
    inRRect(x, y, 42, 32, 14, 44, 3) ||
    inRRect(x, y, 60, 44, 14, 32, 3),
  user: (x, y) =>
    inCircle(x, y, 48, 30, 15) ||
    inRRect(x, y, 18, 54, 60, 28, 14),
  lock: (x, y) =>
    inArcRing(x, y, 48, 38, 17, 6, Math.PI, Math.PI * 2) ||
    inStrokeRRect(x, y, 24, 42, 48, 40, 8, 6) ||
    inCircle(x, y, 48, 58, 5) ||
    inSeg(x, y, 48, 62, 48, 70, 5),
  backup: (x, y) =>
    inCircle(x, y, 30, 38, 12) ||
    inCircle(x, y, 48, 30, 17) ||
    inCircle(x, y, 66, 38, 12) ||
    inRRect(x, y, 24, 38, 48, 16, 8) ||
    inSeg(x, y, 48, 54, 48, 78, 6) ||
    inSeg(x, y, 36, 68, 48, 80, 6) ||
    inSeg(x, y, 60, 68, 48, 80, 6),
  pencil: (x, y) =>
    inPoly(x, y, [
      [30, 64],
      [60, 22],
      [74, 32],
      [44, 74],
    ]) ||
    inPoly(x, y, [
      [30, 64],
      [44, 74],
      [24, 82],
    ]),
  text: (x, y) =>
    inSeg(x, y, 22, 28, 74, 28, 6) ||
    inSeg(x, y, 30, 48, 66, 48, 6) ||
    inSeg(x, y, 22, 68, 74, 68, 6),
  sun: (x, y) => {
    let d = inRing(x, y, 48, 48, 14, 5);
    for (let i = 0; i < 8; i++) {
      const a = (Math.PI / 4) * i;
      d =
        d ||
        inSeg(
          x,
          y,
          48 + Math.cos(a) * 24,
          48 + Math.sin(a) * 24,
          48 + Math.cos(a) * 32,
          48 + Math.sin(a) * 32,
          5,
        );
    }
    return d;
  },
  compass: (x, y) =>
    inRing(x, y, 48, 48, 28, 6) ||
    inPoly(x, y, [
      [48, 26],
      [58, 56],
      [48, 48],
      [38, 56],
    ]),
  shield: (x, y) => {
    const shield = inPoly(x, y, [
      [48, 12],
      [78, 24],
      [72, 56],
      [48, 84],
      [24, 56],
      [18, 24],
    ]);
    const check =
      inSeg(x, y, 34, 46, 44, 57, 7) || inSeg(x, y, 44, 57, 64, 34, 7);
    return shield && !check;
  },
  info: (x, y) =>
    inRing(x, y, 48, 48, 30, 6) ||
    inCircle(x, y, 48, 32, 4) ||
    inSeg(x, y, 48, 44, 48, 66, 6),
  check: (x, y) =>
    inSeg(x, y, 22, 50, 40, 68, 7) || inSeg(x, y, 40, 68, 76, 28, 7),
  clock: (x, y) =>
    inRing(x, y, 48, 48, 28, 6) ||
    inSeg(x, y, 48, 48, 48, 28, 6) ||
    inSeg(x, y, 48, 48, 64, 56, 6),
  shapes: (x, y) =>
    inStrokeRRect(x, y, 14, 50, 32, 30, 5, 5) ||
    inCircle(x, y, 68, 64, 15) ||
    inPoly(x, y, [
      [58, 18],
      [78, 46],
      [38, 46],
    ]),
  sliders: (x, y) =>
    inSeg(x, y, 18, 28, 78, 28, 6) ||
    inSeg(x, y, 18, 48, 78, 48, 6) ||
    inSeg(x, y, 18, 68, 78, 68, 6) ||
    inCircle(x, y, 38, 28, 8) ||
    inCircle(x, y, 62, 48, 8) ||
    inCircle(x, y, 46, 68, 8),
  puzzle: (x, y) =>
    inRRect(x, y, 16, 16, 26, 26, 6) ||
    inRRect(x, y, 54, 16, 26, 26, 6) ||
    inRRect(x, y, 16, 54, 26, 26, 6) ||
    inRRect(x, y, 54, 54, 26, 26, 6),
  close: (x, y) =>
    inSeg(x, y, 26, 26, 70, 70, 7) || inSeg(x, y, 70, 26, 26, 70, 7),
  play: (x, y) => inPoly(x, y, [[36, 22], [76, 48], [36, 74]]),
  arrowRight: (x, y) =>
    inSeg(x, y, 28, 48, 68, 48, 7) ||
    inSeg(x, y, 54, 34, 68, 48, 7) ||
    inSeg(x, y, 54, 62, 68, 48, 7),
};

function crcTable() {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
}
const CRC_TABLE = crcTable();
function crc32(buffer) {
  let c = 0xffffffff;
  for (const byte of buffer) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([length, typeBuf, data, crc]);
}
function parseHex(hex) {
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
}
function renderPng(inside, hexColor) {
  const [r, g, b] = parseHex(hexColor);
  const raw = Buffer.alloc((SIZE * 4 + 1) * SIZE);
  for (let y = 0; y < SIZE; y++) {
    const row = y * (SIZE * 4 + 1);
    raw[row] = 0;
    for (let x = 0; x < SIZE; x++) {
      let hits = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          if (inside(x + (sx + 0.5) / SS, y + (sy + 0.5) / SS)) hits++;
        }
      }
      const alpha = Math.round((hits / (SS * SS)) * 255);
      const off = row + 1 + x * 4;
      raw[off] = r;
      raw[off + 1] = g;
      raw[off + 2] = b;
      raw[off + 3] = alpha;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(SIZE, 0);
  ihdr.writeUInt32BE(SIZE, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync(OUT, { recursive: true });
for (const [name, inside] of Object.entries(ICONS)) {
  writeFileSync(join(OUT, `${name}-white.png`), renderPng(inside, WHITE));
  writeFileSync(join(OUT, `${name}-brand.png`), renderPng(inside, BRAND));
}
console.log(`Generated ${Object.keys(ICONS).length * 2} app icons in miniprogram/images/icons`);