/** 题目文本与答案的规范化工具。 */

export function normalizeText(input: string): string {
  return input.normalize('NFKC').replace(/\s+/g, ' ').trim();
}

export function normalizeAnswer(input: string, caseSensitive = false): string {
  let text = normalizeText(input)
    .replace(/[，,]/g, ',')
    .replace(/[。.]/g, '.')
    .replace(/[：:]/g, ':')
    .replace(/[；;]/g, ';');
  if (!caseSensitive) text = text.toLowerCase();
  return text;
}

/** 数值答案归一：去千分位、单位与多余空白。 */
export function normalizeNumber(input: string): string {
  return normalizeText(input)
    .replace(/[,，\s]/g, '')
    .replace(/度$/, '')
    .replace(/厘米$|cm$/i, '')
    .replace(/米$|m$/i, '')
    .replace(/千克$|kg$/i, '')
    .replace(/克$|g$/i, '')
    .replace(/元$/, '')
    .replace(/岁$/, '')
    .replace(/个$/, '');
}

export function toNumber(input: string): number | null {
  const normalized = normalizeNumber(input);
  if (!/^[+-]?(\d+(\.\d+)?|\.\d+)([eE][+-]?\d+)?$/.test(normalized)) return null;
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}

/** 将用户输入中的全角数字转换为半角（NFKC 已覆盖多数情况）。 */
export function toHalfWidth(input: string): string {
  return input.replace(/[！-～]/g, (ch) =>
    String.fromCharCode(ch.charCodeAt(0) - 0xfee0),
  );
}

/** 判断两个文本答案是否等价（支持同义答案、大小写策略）。 */
export function textMatches(
  input: string,
  expected: string,
  options?: { caseSensitive?: boolean; alternatives?: string[] },
): boolean {
  const caseSensitive = options?.caseSensitive ?? false;
  const target = normalizeAnswer(input, caseSensitive);
  const candidates = [expected, ...(options?.alternatives ?? [])].map((v) =>
    normalizeAnswer(v, caseSensitive),
  );
  return candidates.includes(target);
}

/** 提取所有文本（用于相似度与搜索）。 */
export function blocksToPlainText(
  blocks: Array<{ type: string; value?: string; rows?: string[][]; headers?: string[] }>,
): string {
  const parts: string[] = [];
  for (const block of blocks) {
    if (block.type === 'table') {
      if (block.headers) parts.push(block.headers.join(' '));
      if (block.rows) parts.push(block.rows.map((r) => r.join(' ')).join(' '));
    } else if (block.value) {
      parts.push(block.value);
    }
  }
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

/** 截断过长文本用于列表展示。 */
export function truncate(input: string, max = 60): string {
  return input.length <= max ? input : input.slice(0, max - 1) + '…';
}