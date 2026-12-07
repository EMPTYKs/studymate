#!/usr/bin/env node
/**
 * 项目自检：页面完整性、JSON 合法性、组件路径、事件处理函数、包体估算。
 * 用法：node scripts/check-project.mjs
 */
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';

const root = process.cwd();
const mp = join(root, 'miniprogram');
const problems = [];
const warnings = [];

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8').replace(/^﻿/, ''));
  } catch (err) {
    problems.push(`JSON 非法：${relative(root, file)} → ${err.message}`);
    return null;
  }
}

const appJson = readJson(join(mp, 'app.json'));
if (!appJson) {
  console.error(problems.join('\n'));
  process.exit(1);
}

const pageEntries = [];
for (const p of appJson.pages ?? []) pageEntries.push({ root: '', page: p });
for (const sp of appJson.subpackages ?? []) {
  for (const p of sp.pages ?? []) pageEntries.push({ root: sp.root, page: p });
}

function exists(file) {
  return existsSync(file);
}

for (const { root: spRoot, page } of pageEntries) {
  const base = join(mp, spRoot, page);
  const rel = relative(root, base);
  for (const ext of ['.ts', '.wxml', '.json']) {
    if (!exists(base + ext)) problems.push(`缺少页面文件：${rel}${ext}`);
  }
  const jsonFile = base + '.json';
  if (exists(jsonFile)) {
    const cfg = readJson(jsonFile);
    const using = cfg?.usingComponents ?? {};
    for (const [name, compPath] of Object.entries(using)) {
      if (typeof compPath !== 'string') continue;
      const target = compPath.startsWith('/')
        ? join(mp, compPath)
        : join(dirname(jsonFile), compPath);
      for (const ext of ['.ts', '.json', '.wxml']) {
        if (!exists(target + ext)) {
          problems.push(`组件缺失（${rel}）：${name} → ${relative(root, target + ext)}`);
        }
      }
    }
  }
}

// 事件处理器检查
const eventPattern = /\b(?:bind|catch)[a-zA-Z]+="([A-Za-z_][A-Za-z0-9_]*)"/g;
for (const { root: spRoot, page } of pageEntries) {
  const base = join(mp, spRoot, page);
  const wxml = exists(base + '.wxml') ? readFileSync(base + '.wxml', 'utf8') : '';
  const ts = exists(base + '.ts') ? readFileSync(base + '.ts', 'utf8') : '';
  const handlers = new Set();
  let match;
  while ((match = eventPattern.exec(wxml)) !== null) handlers.add(match[1]);
  for (const handler of handlers) {
    const re = new RegExp(`\\b${handler}\\s*[:(]`);
    if (!re.test(ts)) {
      problems.push(`事件处理函数缺失：${relative(root, base)}.wxml → ${handler}`);
    }
  }
}

// 所有 JSON 合法性
function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'miniprogram_npm') continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

const allFiles = walk(mp);
for (const file of allFiles.filter((f) => f.endsWith('.json'))) readJson(file);

// WXML 标签配对检查（简单栈校验）
const VOID_TAGS = new Set(['image', 'input', 'icon', 'progress', 'switch', 'slider', 'textarea', 'canvas', 'picker-view-column']);
for (const { root: spRoot, page } of pageEntries) {
  const base = join(mp, spRoot, page);
  if (!exists(base + '.wxml')) continue;
  const source = readFileSync(base + '.wxml', 'utf8').replace(/<!--[\s\S]*?-->/g, '');
  const stack = [];
  const tagPattern = /<(\/?)([a-zA-Z][\w-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/g;
  let tag;
  let ok = true;
  while ((tag = tagPattern.exec(source)) !== null) {
    const [, closing, name, , selfClose] = tag;
    if (selfClose === '/' || VOID_TAGS.has(name)) continue;
    if (closing === '/') {
      const top = stack.pop();
      if (top !== name) {
        problems.push(`WXML 标签不匹配：${relative(root, base + '.wxml')}，关闭 </${name}> 时栈顶为 </${top ?? '空'}>`);
        ok = false;
        break;
      }
    } else {
      stack.push(name);
    }
  }
  if (ok && stack.length > 0) {
    problems.push(`WXML 标签未闭合：${relative(root, base + '.wxml')}，剩余 ${stack.slice(-5).join(' > ')}`);
  }
}

// WXSS 花括号配对 + 残留 rpx 检查
for (const file of allFiles.filter((f) => f.endsWith('.wxss'))) {
  const source = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  let depth = 0;
  for (const ch of source) {
    if (ch === '{') depth++;
    else if (ch === '}') depth--;
    if (depth < 0) break;
  }
  if (depth !== 0) {
    problems.push(`WXSS 花括号不平衡：${relative(root, file)}（差值 ${depth}）`);
  }
  if (/\d(?:\.\d+)?rpx/.test(source)) {
    warnings.push(`WXSS 仍含 rpx 单位：${relative(root, file)}`);
  }
}

// WXML 内联样式残留 rpx 检查 + 本地图片引用检查
for (const file of allFiles.filter((f) => f.endsWith('.wxml'))) {
  const source = readFileSync(file, 'utf8').replace(/<!--[\s\S]*?-->/g, '');
  if (/\d(?:\.\d+)?rpx/.test(source)) {
    warnings.push(`WXML 内联样式仍含 rpx：${relative(root, file)}`);
  }
  const imgPattern = /src="(\/images\/[^"{}]+)"/g;
  let img;
  while ((img = imgPattern.exec(source)) !== null) {
    const target = join(mp, img[1]);
    if (!exists(target)) {
      problems.push(`WXML 图片不存在：${relative(root, file)} → ${img[1]}`);
    }
  }
}

// app.json 页面是否包含 tabBar
const tabPages = (appJson.tabBar?.list ?? []).map((t) => t.pagePath);
for (const t of tabPages) {
  if (!(appJson.pages ?? []).includes(t)) {
    problems.push(`tabBar 页面不在主包 pages 中：${t}`);
  }
}
for (const item of appJson.tabBar?.list ?? []) {
  for (const key of ['iconPath', 'selectedIconPath']) {
    const icon = item[key];
    if (!icon) {
      problems.push(`tabBar 缺少图标：${item.pagePath}.${key}`);
      continue;
    }
    const iconFile = join(mp, icon);
    if (!exists(iconFile)) {
      problems.push(`tabBar 图标不存在：${relative(root, iconFile)}`);
      continue;
    }
    const iconSize = statSync(iconFile).size;
    if (iconSize > 40 * 1024) {
      problems.push(`tabBar 图标超过 40KB：${relative(root, iconFile)}（${iconSize} 字节）`);
    }
  }
}

// 包体估算（源码字节，未压缩）
function dirSize(dir) {
  if (!exists(dir)) return 0;
  let total = 0;
  for (const file of walk(dir)) {
    const st = statSync(file);
    if (st.isFile()) total += st.size;
  }
  return total;
}

const subRoots = (appJson.subpackages ?? []).map((s) => s.root);
const subSizeMap = new Map();
for (const spRoot of subRoots) {
  subSizeMap.set(spRoot, dirSize(join(mp, spRoot)));
}
const totalMp = dirSize(mp);
const subTotal = Array.from(subSizeMap.values()).reduce((a, b) => a + b, 0);
const mainSize = totalMp - subTotal;

const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
console.log('== 页面与组件 ==');
console.log(`页面数量：${pageEntries.length}`);
console.log('== 包体估算（源码未压缩）==');
console.log(`主包：${kb(mainSize)}（目标 ≤ 1.5 MB）`);
for (const [name, size] of subSizeMap) console.log(`分包 ${name}：${kb(size)}`);
console.log(`合计：${kb(totalMp)}`);
if (mainSize > 1.5 * 1024 * 1024) {
  warnings.push(`主包源码估算超过 1.5MB（${kb(mainSize)}），需在开发者工具中确认实际包体。`);
}

console.log('== 检查结果 ==');
if (problems.length === 0) console.log('✓ 页面、JSON、组件与事件检查通过');
else for (const p of problems) console.log('✗ ' + p);
for (const w of warnings) console.log('! ' + w);

if (problems.length > 0) process.exit(1);