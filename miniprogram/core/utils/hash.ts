/**
 * 稳定序列化 + FNV-1a 内容指纹，用于题库去重。
 * 不用于安全场景。
 */

export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value) ?? 'null';
  }
  if (Array.isArray(value)) {
    return '[' + value.map((v) => stableStringify(v)).join(',') + ']';
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  const parts: string[] = [];
  for (const key of keys) {
    if (obj[key] === undefined) continue;
    parts.push(JSON.stringify(key) + ':' + stableStringify(obj[key]));
  }
  return '{' + parts.join(',') + '}';
}

export function fnv1a32(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/** 规范化内容指纹：忽略题号、版本号、展示顺序等非内容字段。 */
export function questionFingerprint(question: {
  subject?: string;
  type?: string;
  content?: unknown;
  interaction?: unknown;
}): string {
  const normalized = {
    subject: question.subject ?? '',
    type: question.type ?? '',
    content: stripVolatile(question.content),
    interaction: stripVolatile(question.interaction),
  };
  return fnv1a32(stableStringify(normalized));
}

function stripVolatile(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripVolatile);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      if (key === 'id' || key === 'revision') continue;
      out[key] = stripVolatile((value as Record<string, unknown>)[key]);
    }
    return out;
  }
  return value;
}

/** 文本相似度（Jaccard + 长度比），用于疑似重复提示，不自动删除。 */
export function textSimilarity(a: string, b: string): number {
  const norm = (s: string) => s.replace(/\s+/g, '').toLowerCase();
  const x = norm(a);
  const y = norm(b);
  if (!x && !y) return 1;
  if (!x || !y) return 0;
  if (x === y) return 1;
  const grams = (s: string): Set<string> => {
    const set = new Set<string>();
    for (let i = 0; i < s.length - 1; i++) set.add(s.slice(i, i + 2));
    if (s.length === 1) set.add(s);
    return set;
  };
  const gx = grams(x);
  const gy = grams(y);
  let inter = 0;
  gx.forEach((g) => {
    if (gy.has(g)) inter++;
  });
  const union = gx.size + gy.size - inter;
  const jaccard = union === 0 ? 0 : inter / union;
  const lengthRatio = Math.min(x.length, y.length) / Math.max(x.length, y.length);
  return Math.round((jaccard * 0.7 + lengthRatio * 0.3) * 1000) / 1000;
}