/** 唯一 ID 生成（时间戳 + 计数器 + 随机段）。 */

let counter = 0;

export function createId(prefix: string): string {
  counter = (counter + 1) % 100000;
  const time = Date.now().toString(36);
  const rand = Math.floor(Math.random() * 46656)
    .toString(36)
    .padStart(3, '0');
  return `${prefix}_${time}${counter.toString(36)}${rand}`;
}

/** 确定性 ID（用于每日任务等幂等场景）。 */
export function deterministicId(prefix: string, parts: Array<string | number>): string {
  const raw = parts.join('|');
  let hash = 0x811c9dc5;
  for (let i = 0; i < raw.length; i++) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `${prefix}_${hash.toString(16)}`;
}