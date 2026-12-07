#!/usr/bin/env node
/**
 * 生成底部 tabBar 图标（81x81 PNG，透明背景）。
 * 纯 Node 实现，无第三方依赖；正常态灰色，选中态品牌蓝。
 */
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const SIZE = 81;
const SS = 4;
const OUT = join(process.cwd(), 'miniprogram', 'images', 'tabbar');
const NORMAL = '#98A2B3';
const ACTIVE = '#3D6BFF';

const inTriangle = (px, py, ax, ay, bx, by, cx, cy) => {
  const d1 = (px - bx) * (ay - by) - (ax - bx) * (py - by);
  const d2 = (px - cx) * (by - cy) - (bx - cx) * (py - cy);
  const d3 = (px - ax) * (cy - ay) - (cx - ax) * (py - ay);
  const neg = (d1 < 0) || (d2 < 0) || (d3 < 0);
  const pos = (d1 > 0) || (d2 > 0) || (d3 > 0);
  return !(neg && pos);
};

const inRoundedRect = (px, py, x, y, w, h, r) => {
  if (px < x || py < y || px > x + w || py > y + h) return false;
  const cx = Math.max(x + r, Math.min(px, x + w - r));
  const cy = Math.max(y + r, Math.min(py, y + h - r));
  return (px - cx) ** 2 + (py - cy) ** 2 <= r * r;
};

const inCircle = (px, py, cx, cy, r) => (px - cx) ** 2 + (py - cy) ** 2 <= r * r;

const inRing = (px, py, cx, cy, r, t) => {
  const d = Math.hypot(px - cx, py - cy);
  return d <= r + t / 2 && d >= r - t / 2;
};

const inSegment = (px, py, x1, y1, x2, y2, t) => {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  let u = lenSq === 0 ? 0 : ((px - x1) * dx + (py - y1) * dy) / lenSq;
  u = Math.max(0, Math.min(1, u));
  const x = x1 + u * dx;
  const y = y1 + u * dy;
  return (px - x) ** 2 + (py - y) ** 2 <= (t / 2) ** 2;
};

const ICONS = {
  home: (x, y) => {
    const roof = inTriangle(x, y, 40.5, 10, 7, 38, 74, 38);
    const body = inRoundedRect(x, y, 17, 34, 47, 35, 4);
    const door = inRoundedRect(x, y, 34, 51, 13, 18, 4);
    return (roof || body) && !door;
  },
  specialty: (x, y) =>
    inRing(x, y, 40.5, 40.5, 28, 5) ||
    inRing(x, y, 40.5, 40.5, 15.5, 4) ||
    inCircle(x, y, 40.5, 40.5, 5),
  banks: (x, y) =>
    inRoundedRect(x, y, 15, 14, 51, 13, 4) ||
    inRoundedRect(x, y, 15, 33, 51, 13, 4) ||
    inRoundedRect(x, y, 15, 52, 51, 13, 4),
  review: (x, y) =>
    inRing(x, y, 40.5, 40.5, 28, 5) ||
    inSegment(x, y, 40.5, 40.5, 40.5, 22, 5) ||
    inSegment(x, y, 40.5, 40.5, 53, 48, 5),
  profile: (x, y) =>
    inCircle(x, y, 40.5, 27, 12.5) ||
    inRoundedRect(x, y, 15, 45, 51, 26, 13),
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
    const rowStart = y * (SIZE * 4 + 1);
    raw[rowStart] = 0;
    for (let x = 0; x < SIZE; x++) {
      let hits = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const px = x + (sx + 0.5) / SS;
          const py = y + (sy + 0.5) / SS;
          if (inside(px, py)) hits++;
        }
      }
      const alpha = Math.round((hits / (SS * SS)) * 255);
      const offset = rowStart + 1 + x * 4;
      raw[offset] = r;
      raw[offset + 1] = g;
      raw[offset + 2] = b;
      raw[offset + 3] = alpha;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(SIZE, 0);
  ihdr.writeUInt32BE(SIZE, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync(OUT, { recursive: true });
for (const [name, inside] of Object.entries(ICONS)) {
  writeFileSync(join(OUT, `${name}.png`), renderPng(inside, NORMAL));
  writeFileSync(join(OUT, `${name}-active.png`), renderPng(inside, ACTIVE));
}
console.log(`Generated ${Object.keys(ICONS).length * 2} icons in miniprogram/images/tabbar`);