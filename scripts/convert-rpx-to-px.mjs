#!/usr/bin/env node
/**
 * 将 WXSS / WXML 内联样式中的 rpx 统一换算为 px（设计基准 375px，1rpx = 0.5px）。
 * 原因：iPad / PC 微信中小程序窗口较宽，rpx 会按窗口宽度放大，导致字号与卡片过大。
 * 换算后由 app.wxss 的媒体查询负责宽屏排版与字号提升。
 */
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';

const root = join(process.cwd(), 'miniprogram');
const files = [];

function walk(dir) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      if (name === 'node_modules' || name === 'miniprogram_npm') continue;
      walk(full);
    } else if (['.wxss', '.wxml'].includes(extname(name))) {
      files.push(full);
    }
  }
}

walk(root);

let total = 0;
let changedFiles = 0;
for (const file of files) {
  const source = readFileSync(file, 'utf8');
  let count = 0;
  const next = source.replace(/(-?\d+(?:\.\d+)?)rpx/g, (_, raw) => {
    count++;
    const px = Math.round(Number(raw) * 5) / 10;
    return `${Number.isInteger(px) ? px : px.toFixed(1)}px`;
  });
  if (count > 0) {
    writeFileSync(file, next);
    changedFiles++;
    total += count;
  }
}
console.log(`Converted ${total} rpx values in ${changedFiles} files to px`);