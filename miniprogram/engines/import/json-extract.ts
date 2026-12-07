/**
 * 宽松 JSON 识别：
 * 从 AI 回复、聊天文本、Markdown 代码块中提取 JSON，
 * 修复常见脏格式，并尽量适配成 DPQB 3.0 结构（仍需通过 validateDpqb）。
 *
 * 只做结构转换与修复，不虚构答案；缺失答案的题目会被校验器隔离。
 */
import type { Stage, Term } from '../../core/domain/types';
import { fnv1a32 } from '../../core/utils/hash';
import { inferAnswerRuleFromValue } from './answer-infer';

export interface LooseContext {
  subject: string;
  stage: Stage;
  grade: number;
  term: Term;
  title?: string;
}

export interface LooseJsonResult {
  raw?: Record<string, unknown>;
  notes: string[];
  warnings: string[];
  candidateCount: number;
  error?: string;
}

const ID_PATTERN = /^[A-Za-z0-9_.:-]{1,96}$/;
const BLOCK_TYPES = new Set([
  'text', 'rich_text', 'math', 'chemistry', 'pinyin', 'phonetic', 'image',
  'diagram', 'table', 'audio', 'material_ref', 'code', 'line_break',
]);
const QUESTION_TYPES = new Set([
  'single_choice', 'multiple_choice', 'true_false', 'fill_blank', 'number_input',
  'fraction_input', 'ordering', 'matching', 'short_answer', 'essay', 'listening',
]);
const TYPE_ALIASES: Record<string, string> = {
  choice: 'single_choice',
  select: 'single_choice',
  single: 'single_choice',
  singlechoice: 'single_choice',
  multiple: 'multiple_choice',
  multichoice: 'multiple_choice',
  multi: 'multiple_choice',
  judge: 'true_false',
  boolean: 'true_false',
  truefalse: 'true_false',
  fill: 'fill_blank',
  blank: 'fill_blank',
  blanks: 'fill_blank',
  fillblank: 'fill_blank',
  numeric: 'number_input',
  number: 'number_input',
  numberinput: 'number_input',
  fraction: 'fraction_input',
  fractioninput: 'fraction_input',
  sort: 'ordering',
  ordering: 'ordering',
  match: 'matching',
  matching: 'matching',
  short: 'short_answer',
  shortanswer: 'short_answer',
  essay: 'essay',
  writing: 'essay',
  listening: 'listening',
};

type Obj = Record<string, unknown>;

function isRecord(value: unknown): value is Obj {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function textOf(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

function dedupe(list: string[]): string[] {
  return Array.from(new Set(list));
}

// —— 候选提取 ——

interface Candidate {
  raw: string;
  source: 'fence' | 'inline' | 'whole';
}

function collectCandidates(text: string): Candidate[] {
  const list: Candidate[] = [];
  const seen = new Set<string>();
  const push = (raw: string, source: Candidate['source']) => {
    const trimmed = raw.trim();
    if (trimmed.length < 2) return;
    if (!/[\[{｛［]/.test(trimmed)) return;
    if (seen.has(trimmed)) return;
    seen.add(trimmed);
    list.push({ raw: trimmed, source });
  };

  const fence = /```[a-zA-Z0-9_-]*\s*\r?\n?([\s\S]*?)```/g;
  let match: RegExpExecArray | null;
  while ((match = fence.exec(text)) !== null) {
    push(match[1], 'fence');
  }

  const trimmedText = text.trim();
  if (trimmedText.startsWith('{') || trimmedText.startsWith('[')) {
    push(trimmedText, 'whole');
  }

  // 扫描所有平衡的 {} / []，用于夹杂说明文字的 AI 回复
  const max = Math.min(text.length, 8 * 1024 * 1024);
  let scanned = 0;
  for (let i = 0; i < max; i++) {
    const ch = text[i];
    if (ch !== '{' && ch !== '[' && ch !== '｛' && ch !== '［') continue;
    const end = findBalancedEnd(text, i, max);
    if (end > i) {
      push(text.slice(i, end + 1), 'inline');
      scanned++;
      if (scanned > 120) break;
    }
  }
  if (trimmedText.startsWith('```') && list.length === 0) {
    const open = trimmedText.indexOf('\n');
    if (open > 0) push(trimmedText.slice(open + 1).replace(/```\s*$/, ''), 'fence');
  }

  // 保留所有候选；嵌套关系在成功解析后再过滤
  return list;
}

function findBalancedEnd(text: string, start: number, max: number): number {
  let depth = 0;
  let quote: string | null = null;
  let quoteClose = '';
  for (let i = start; i < max; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === '\\') {
        i++;
        continue;
      }
      if (ch === quoteClose) {
        quote = null;
        quoteClose = '';
      }
      continue;
    }
    if (ch === '/' && text[i + 1] === '/') {
      const lineEnd = text.indexOf('\n', i + 2);
      if (lineEnd < 0) return -1;
      i = lineEnd;
      continue;
    }
    if (ch === '/' && text[i + 1] === '*') {
      const blockEnd = text.indexOf('*/', i + 2);
      if (blockEnd < 0) return -1;
      i = blockEnd + 1;
      continue;
    }
    if (ch === '"') {
      quote = '"';
      quoteClose = '"';
      continue;
    }
    if (ch === "'") {
      quote = "'";
      quoteClose = "'";
      continue;
    }
    if (ch === '“') {
      quote = '“';
      quoteClose = '”';
      continue;
    }
    if (ch === '‘') {
      quote = '‘';
      quoteClose = '’';
      continue;
    }
    if (ch === '{' || ch === '[' || ch === '｛' || ch === '［') depth++;
    else if (ch === '}' || ch === ']' || ch === '｝' || ch === '］') {
      depth--;
      if (depth === 0) return i;
      if (depth < 0) return -1;
    }
  }
  return -1;
}

// —— 脏格式修复 ——

export function repairLooseJson(raw: string): { text: string; notes: string[]; error?: string } {
  const notes: string[] = [];
  const note = (message: string) => {
    if (!notes.includes(message)) notes.push(message);
  };
  let text = raw.replace(/^﻿/, '').replace(/\r\n?/g, '\n').trim();
  if (!text) return { text: '', notes, error: 'JSON 内容为空' };

  // 去掉代码围栏残留
  if (text.startsWith('```')) {
    text = text.replace(/^```[a-zA-Z0-9_-]*\s*\n?/, '').replace(/```\s*$/, '').trim();
    note('已移除 Markdown 代码围栏');
  }

  let out = '';
  let i = 0;
  let quote: string | null = null;
  let quoteClose = '';
  const fullWidthMap: Record<string, string> = {
    '｛': '{',
    '｝': '}',
    '［': '[',
    '］': ']',
    '：': ':',
    '，': ',',
    '；': ';',
    '（': '(',
    '）': ')',
  };

  while (i < text.length) {
    const ch = text[i];
    const next = text[i + 1];

    if (quote) {
      if (ch === '\\') {
        const escaped = text[i + 1];
        if (escaped === undefined) {
          out += '\\\\';
          i++;
          continue;
        }
        if (escaped === '\n' || escaped === '\r') {
          if (escaped === '\r' && text[i + 2] === '\n') i++;
          i += 2;
          note('已移除字符串内的续行反斜杠');
          continue;
        }
        if (quoteClose === "'" && escaped === "'") {
          out += "'";
          i += 2;
          continue;
        }
        if (quoteClose === "'" && escaped === '"') {
          out += '\\"';
          i += 2;
          continue;
        }
        out += '\\' + escaped;
        i += 2;
        continue;
      }
      if (ch === quoteClose) {
        out += '"';
        quote = null;
        quoteClose = '';
        i++;
        continue;
      }
      if (ch === '"' && quoteClose !== '"') {
        out += '\\"';
        i++;
        continue;
      }
      if (ch === '\n') {
        out += '\\n';
        note('已转义字符串内的换行');
        i++;
        continue;
      }
      if (ch === '\t') {
        out += '\\t';
        note('已转义字符串内的制表符');
        i++;
        continue;
      }
      out += ch;
      i++;
      continue;
    }

    if (ch === '"' || ch === "'" || ch === '“' || ch === '‘') {
      quote = ch;
      quoteClose = ch === '"' ? '"' : ch === "'" ? "'" : ch === '“' ? '”' : '’';
      out += '"';
      if (ch !== '"') {
        note(
          ch === "'"
            ? '已把单引号字符串转换为标准双引号'
            : '已把中文引号字符串转换为标准双引号',
        );
      }
      i++;
      continue;
    }
    if (ch === '”' || ch === '’') {
      out += '"';
      note('已修复不配对的引号');
      i++;
      continue;
    }
    if (ch === '/' && next === '/') {
      while (i < text.length && text[i] !== '\n') i++;
      note('已移除 JSON 中的单行注释');
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i++;
      i += 2;
      note('已移除 JSON 中的块注释');
      continue;
    }
    if (ch === '\\' && (next === '\n' || next === '\r')) {
      // 复制聊天/代码编辑器时常出现的行尾续行反斜杠
      if (next === '\r' && text[i + 2] === '\n') i++;
      i += 2;
      note('已移除行尾续行反斜杠');
      continue;
    }
    if (ch === '&') {
      const entity = text.slice(i, i + 6).toLowerCase();
      if (entity === '&#x20;' || entity === '&nbsp;') {
        out += ' ';
        i += 6;
        note('已还原空白字符实体');
        continue;
      }
      if (text.slice(i, i + 5).toLowerCase() === '&#32;') {
        out += ' ';
        i += 5;
        note('已还原空白字符实体');
        continue;
      }
    }
    if (fullWidthMap[ch]) {
      out += fullWidthMap[ch];
      note('已修复全角标点');
      i++;
      continue;
    }
    out += ch;
    i++;
  }

  if (quote) {
    return { text: out, notes, error: 'JSON 字符串未闭合，可能被截断' };
  }

  // 在字符串外做剩余修复
  out = mapOutsideStrings(out, (chunk) =>
    chunk
      .replace(/\bTrue\b/g, 'true')
      .replace(/\bFalse\b/g, 'false')
      .replace(/\bNone\b/g, 'null')
      .replace(/,\s*(?=[}\]])/g, '')
      .replace(
        /([{,]\s*)([A-Za-z_$一-鿿][\w$一-鿿]*)(\s*:)/g,
        '$1"$2"$3',
      ),
  );
  if (/\b(True|False|None)\b/.test(out)) note('已把 Python 字面量转为 JSON');
  if (/,\s*[}\]]/.test(out)) note('已移除尾随逗号');

  return { text: out, notes };
}

/** 仅对字符串之外的片段执行替换，避免破坏正文内容。 */
function mapOutsideStrings(text: string, fn: (chunk: string) => string): string {
  let out = '';
  let chunk = '';
  let quote = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (!quote) {
      if (ch === '"') {
        out += fn(chunk);
        chunk = '';
        out += ch;
        quote = true;
      } else {
        chunk += ch;
      }
    } else {
      out += ch;
      if (ch === '\\') {
        if (i + 1 < text.length) {
          out += text[i + 1];
          i++;
        }
      } else if (ch === '"') {
        quote = false;
      }
    }
  }
  out += fn(chunk);
  return out;
}

// —— 结构适配 ——

function sanitizeId(rawId: string, index: number, used: Set<string>, warnings: string[]): string {
  let id = rawId;
  if (!ID_PATTERN.test(id)) {
    id = `q_auto_${index + 1}_${fnv1a32(rawId)}`;
    warnings.push(`题目 ID「${rawId}」不符合协议，已自动改为 ${id}`);
  }
  let final = id;
  let suffix = 2;
  while (used.has(final)) {
    final = `${id}_${suffix}`;
    suffix++;
  }
  used.add(final);
  return final;
}

function normalizeType(declared: string, options: unknown[], answerValue: unknown, contentText: string): string {
  const lower = declared.toLowerCase().replace(/[\s_-]/g, '');
  const mapped = TYPE_ALIASES[lower] ?? declared;
  if (QUESTION_TYPES.has(mapped)) return mapped;
  if (options.length >= 2) {
    return Array.isArray(answerValue) && answerValue.length > 1 ? 'multiple_choice' : 'single_choice';
  }
  const answerText = textOf(answerValue).trim();
  if (
    typeof answerValue === 'boolean' ||
    /^(对|错|正确|错误|√|×|✓|✗|T|F|true|false|是|否)$/i.test(answerText)
  ) {
    return 'true_false';
  }
  if (/^[+-]?\d+(\.\d+)?$/.test(answerText)) return 'number_input';
  if (/^[+-]?\d+\s*\/\s*\d+$/.test(answerText)) return 'fraction_input';
  if (/（\s*）|\(\s*\)|＿|___|____/.test(contentText)) return 'fill_blank';
  if (/简答|作文|论述|表达/.test(declared)) return 'short_answer';
  return 'fill_blank';
}

function normalizeOptions(raw: Obj, interaction: Obj | null): Array<{ id: string; text: string; assetId?: string }> {
  const rawOptions =
    raw.options ?? raw.choices ?? raw['选项'] ?? interaction?.options;
  const source = Array.isArray(rawOptions)
    ? rawOptions
    : isRecord(rawOptions)
      ? Object.entries(rawOptions).map(([id, value]) => ({ id, text: textOf(value) }))
      : [];
  const result: Array<{ id: string; text: string; assetId?: string }> = [];
  source.forEach((opt, index) => {
    if (isRecord(opt)) {
      const text = textOf(opt.text ?? opt.label ?? opt.value ?? opt.content ?? opt['内容']);
      const assetId = asString(opt.assetId) ?? undefined;
      let id = asString(opt.id ?? opt.key ?? opt.label ?? '') ?? '';
      if (!/^[A-Za-z0-9_.:-]{1,20}$/.test(id)) id = String.fromCharCode(65 + index);
      if (!text && !assetId) return;
      result.push({ id, text, assetId });
      return;
    }
    const text = textOf(opt).trim();
    if (!text) return;
    const prefixed = text.match(/^([A-Ha-h])\s*[.、．)）]\s*(.+)$/);
    if (prefixed) {
      result.push({ id: prefixed[1].toUpperCase(), text: prefixed[2].trim() });
    } else {
      result.push({ id: String.fromCharCode(65 + index), text });
    }
  });
  return result;
}

function answerParts(value: unknown): string[] {
  if (value === undefined || value === null) return [];
  if (Array.isArray(value)) return value.map(textOf).map((s) => s.trim()).filter(Boolean);
  if (isRecord(value)) return Object.values(value).map(textOf).filter(Boolean);
  const text = textOf(value).trim();
  if (!text) return [];
  const parts = text.split(/[|｜]/).map((s) => s.trim()).filter(Boolean);
  return parts.length ? parts : [text];
}

function mapChoiceValues(
  values: string[],
  options: Array<{ id: string; text: string }>,
): string[] {
  const ids = new Set(options.map((o) => o.id));
  const idByLower = new Map(options.map((o) => [o.id.toLowerCase(), o.id]));
  const textToId = new Map(options.map((o) => [o.text.trim(), o.id]));
  const result: string[] = [];
  for (const value of values) {
    const trimmed = String(value).trim();
    if (!trimmed) continue;
    if (ids.has(trimmed)) {
      result.push(trimmed);
      continue;
    }
    if (idByLower.has(trimmed.toLowerCase())) {
      result.push(idByLower.get(trimmed.toLowerCase()) as string);
      continue;
    }
    if (textToId.has(trimmed)) {
      result.push(textToId.get(trimmed) as string);
      continue;
    }
    if (/^\d+$/.test(trimmed)) {
      const index = Number(trimmed);
      if (index >= 1 && index <= options.length) {
        result.push(options[index - 1].id);
        continue;
      }
      if (index === 0 && options[0]) {
        result.push(options[0].id);
        continue;
      }
    }
    if (/^[A-Ha-h]+$/.test(trimmed)) {
      trimmed
        .toUpperCase()
        .split('')
        .forEach((ch) => {
          if (ids.has(ch)) result.push(ch);
          else {
            const index = ch.charCodeAt(0) - 65;
            if (options[index]) result.push(options[index].id);
          }
        });
      continue;
    }
    const chineseLetter = trimmed.match(/^(?:选项|答案|正确选项)\s*([A-Ha-h])$/);
    if (chineseLetter) {
      const upper = chineseLetter[1].toUpperCase();
      if (ids.has(upper)) {
        result.push(upper);
        continue;
      }
      const index = upper.charCodeAt(0) - 65;
      if (options[index]) {
        result.push(options[index].id);
        continue;
      }
    }
    const phraseLetter = trimmed.match(
      /^(?:正确答案|答案|正确选项|选项)?\s*(?:是|为)?\s*([A-Ha-h])(?:[.、．)）]|$|[一-鿿])/,
    );
    if (phraseLetter) {
      const upper = phraseLetter[1].toUpperCase();
      if (ids.has(upper)) {
        result.push(upper);
        continue;
      }
      const index = upper.charCodeAt(0) - 65;
      if (options[index]) {
        result.push(options[index].id);
        continue;
      }
    }
    const prefixed = trimmed.match(/^([A-Ha-h])\s*[.、．)）:：\s]/);
    if (prefixed) {
      const upper = prefixed[1].toUpperCase();
      if (ids.has(upper)) {
        result.push(upper);
        continue;
      }
      const index = upper.charCodeAt(0) - 65;
      if (options[index]) {
        result.push(options[index].id);
        continue;
      }
    }
    result.push(trimmed);
  }
  return Array.from(new Set(result));
}

function ensureKnowledgePoint(
  ref: unknown,
  state: { kps: Map<string, Obj>; warnings: string[] },
): string | null {
  if (isRecord(ref)) {
    const name = asString(ref.name ?? ref.title ?? ref.label) ?? '';
    let id = asString(ref.id) ?? (name ? `kp_auto_${fnv1a32(name)}` : '');
    if (!id) return null;
    if (!state.kps.has(id)) {
      state.kps.set(id, {
        id,
        name: name || id,
        subject: asString(ref.subject) ?? undefined,
        prerequisiteIds: asArray(ref.prerequisiteIds).map(textOf),
      });
    }
    return id;
  }
  const text = textOf(ref).trim();
  if (!text) return null;
  if (ID_PATTERN.test(text) && state.kps.has(text)) return text;
  const id = `kp_auto_${fnv1a32(text)}`;
  if (!state.kps.has(id)) {
    state.kps.set(id, { id, name: text, subject: undefined });
  }
  return id;
}

function normalizeContent(raw: Obj): Array<Obj> {
  const result: Array<Obj> = [];
  const pushText = (value: string) => {
    if (value.trim()) result.push({ type: 'text', value });
  };
  const content = raw.content ?? raw['内容'];
  if (typeof content === 'string') {
    pushText(content);
  } else if (Array.isArray(content)) {
    for (const item of content) {
      if (typeof item === 'string') {
        pushText(item);
        continue;
      }
      if (!isRecord(item)) continue;
      const type = asString(item.type);
      if (type && BLOCK_TYPES.has(type)) {
        result.push({ ...item });
      } else {
        const value = asString(item.value ?? item.text ?? item.content);
        if (value) pushText(value);
      }
    }
  } else if (isRecord(content)) {
    const type = asString(content.type);
    if (type && BLOCK_TYPES.has(type)) result.push({ ...content });
    else {
      const value = asString(content.value ?? content.text);
      if (value) pushText(value);
    }
  }
  if (result.length === 0) {
    const stem = asString(
      raw.stem ?? raw.text ?? raw.question ?? raw.title ?? raw['题干'] ?? raw['题目'] ?? raw['问题'],
    );
    if (stem) pushText(stem);
  }
  return result;
}

const QUESTION_ANSWER_KEYS = [
  'answer',
  'answerKey',
  'answerText',
  'answer_text',
  'answerValue',
  'answerIds',
  'answer_ids',
  'correctAnswer',
  'correct_answer',
  'correctanswer',
  'correctAnswers',
  'correctOption',
  'correct_option',
  'correctOptionIds',
  'correct_option_ids',
  'correctOptions',
  'correct_options',
  'rightAnswer',
  'right_answer',
  'solution',
  'expected',
  'correct',
  '答案',
  '正确答案',
  '参考答案',
  '标准答案',
  '正确选项',
  '正确选项ID',
];

const QUESTION_ANSWER_INDEX_KEYS = [
  'answerIndex',
  'answer_index',
  'correctIndex',
  'correct_index',
  'correctOptionIndex',
  'correct_option_index',
];

function unwrapAnswerValue(value: unknown): unknown {
  if (!isRecord(value)) return value;
  if (typeof value.rule === 'string') return value;
  for (const key of [
    'answer',
    'correctAnswer',
    'correct_answer',
    'value',
    'correct',
    'optionId',
    'optionIds',
    'option',
    'options',
    'selectedOption',
    'selectedOptions',
    'selected',
    'id',
    'label',
    'text',
    '答案',
    '正确答案',
  ]) {
    if (value[key] !== undefined) return unwrapAnswerValue(value[key]);
  }
  return value;
}

/** 在题目本体、interaction、analysis、meta 中寻找答案。 */
function readQuestionAnswer(raw: Obj): unknown {
  const containers: Obj[] = [raw];
  for (const key of ['interaction', 'analysis', 'meta', 'answerKey']) {
    if (isRecord(raw[key])) containers.push(raw[key] as Obj);
  }
  for (const container of containers) {
    for (const key of QUESTION_ANSWER_KEYS) {
      const value = container[key];
      if (value !== undefined && value !== null && value !== '') {
        return unwrapAnswerValue(value);
      }
    }
    for (const key of QUESTION_ANSWER_INDEX_KEYS) {
      const value = container[key];
      if (typeof value === 'number' && Number.isFinite(value)) {
        return { __optionIndex: value };
      }
    }
  }
  if (isRecord(raw.answerKey)) {
    return unwrapAnswerValue(raw.answerKey.answer ?? raw.answerKey.value ?? raw.answerKey);
  }
  // 最后兜底：从解析文本中提取“正确答案是 B”“答案：24”等明确表述
  const explanationText = [
    asString(raw.explanation),
    asString(raw.analysis),
    asString(raw['解析']),
    asString(raw['答案解析']),
  ]
    .filter((text): text is string => !!text)
    .join(' ');
  if (explanationText) {
    const match = explanationText.match(
      /(?:正确答案|答案|正确选项)\s*(?:是|为|[:：])\s*([A-Ha-h]|[+-]?\d+(?:\.\d+)?|对|错)/,
    );
    if (match) return match[1];
  }
  return undefined;
}

interface NormalizedQuestion {
  question: Obj;
  answerKey?: Obj;
  explanation?: Obj;
  rubric?: Obj;
}

function normalizeQuestion(
  rawInput: Obj,
  index: number,
  ctx: LooseContext,
  answerValueInput: unknown,
  explanationRaw: unknown,
  rubricRaw: unknown,
  state: {
    usedIds: Set<string>;
    kps: Map<string, Obj>;
    warnings: string[];
    notes: string[];
  },
): NormalizedQuestion | null {
  let raw = rawInput;
  if (isRecord(raw.question)) {
    // 兼容 { question: {...}, answer: "A", explanation: "..." } 包装
    const inner: Obj = { ...(raw.question as Obj) };
    for (const key of Object.keys(raw)) {
      if (key === 'question') continue;
      if (inner[key] === undefined) inner[key] = raw[key];
    }
    raw = inner;
  }
  const originalId =
    asString(raw.id ?? raw.questionId ?? raw.qid ?? raw['编号']) ?? `q_auto_${index + 1}`;
  const id = sanitizeId(originalId, index, state.usedIds, state.warnings);
  let answerValue = unwrapAnswerValue(answerValueInput);
  if (answerValue === undefined) {
    answerValue = readQuestionAnswer(raw);
  }
  const content = normalizeContent(raw);
  if (content.length === 0) {
    state.warnings.push(`题目 ${originalId} 缺少题干，已跳过`);
    return null;
  }
  const contentText = content
    .map((block) => textOf(block.value ?? ''))
    .join(' ');

  const interactionRaw = isRecord(raw.interaction) ? raw.interaction : null;
  const options = normalizeOptions(raw, interactionRaw);
  if (
    isRecord(answerValue) &&
    typeof answerValue.__optionIndex === 'number' &&
    options.length > 0
  ) {
    const indexValue = Math.floor(answerValue.__optionIndex);
    answerValue = options[indexValue]?.id ?? options[indexValue - 1]?.id ?? undefined;
  }
  const declaredType = asString(raw.type ?? raw.questionType ?? raw['题型']) ?? '';
  const type = normalizeType(declaredType, options, answerValue, contentText);

  const revision = Math.max(1, Math.floor(asNumber(raw.revision) ?? 1));
  const difficultyRaw = asNumber(raw.difficulty ?? raw['难度']);
  const difficulty = Math.min(
    5,
    Math.max(1, Math.floor(difficultyRaw === null ? 2 : difficultyRaw)),
  );
  const scoreRaw = asNumber(raw.score ?? raw['分值'] ?? raw['分数']);
  const score = scoreRaw !== null && scoreRaw > 0 ? scoreRaw : 5;

  const interaction: Obj = { ...(interactionRaw ?? {}), type };
  if (
    (type === 'single_choice' || type === 'multiple_choice' || type === 'listening') &&
    options.length > 0
  ) {
    interaction.options = options;
  }
  if (type === 'fill_blank') {
    const parts = answerParts(answerValue);
    const declaredBlanks = asArray(interactionRaw?.blanks ?? raw.blanks);
    const blankCount = Math.max(1, parts.length || declaredBlanks.length || 1);
    interaction.blanks = Array.from({ length: blankCount }, (_, i) => {
      const declared = declaredBlanks[i];
      if (isRecord(declared)) {
        return {
          id: asString(declared.id) ?? `b${i + 1}`,
          label: asString(declared.label) ?? undefined,
          kind: asString(declared.kind) ?? 'text',
          unit: asString(declared.unit) ?? undefined,
          placeholder: asString(declared.placeholder) ?? undefined,
        };
      }
      return { id: `b${i + 1}`, kind: 'text' };
    });
  }
  if (type === 'ordering') {
    const items = asArray(interactionRaw?.items ?? raw.items).map(textOf).filter(Boolean);
    if (items.length > 0) interaction.items = items;
  }
  if (type === 'true_false' || type === 'number_input' || type === 'fraction_input' || type === 'essay' || type === 'short_answer') {
    delete interaction.options;
  }

  let answerRule: Obj | null = null;
  if (answerValue !== undefined && answerValue !== null) {
    if (isRecord(answerValue) && typeof answerValue.rule === 'string') {
      answerRule = { ...answerValue };
    } else if (type === 'fill_blank') {
      const parts = answerParts(answerValue);
      const blanks = asArray(interaction.blanks);
      answerRule = {
        rule: 'blanks',
        blanks: blanks.map((spec, i) => ({
          id: (isRecord(spec) ? asString(spec.id) : null) ?? `b${i + 1}`,
          rule: 'text',
          value: parts[i] ?? '',
        })),
      };
    } else if (type === 'number_input' && typeof answerValue === 'number') {
      answerRule = { rule: 'number', value: String(answerValue), tolerance: 0 };
    } else {
      answerRule = inferAnswerRuleFromValue(answerValue, type) as Obj;
    }
  } else if (type === 'short_answer' || type === 'essay') {
    answerRule = { rule: 'manual' };
  }

  if (answerRule?.rule === 'choice') {
    const values = asArray(answerRule.values).map(textOf);
    answerRule.values = mapChoiceValues(values, options);
  }

  const kpIds: string[] = [];
  for (const ref of asArray(
    raw.knowledgePointIds ?? raw.knowledgePoints ?? raw.kps ?? raw['知识点'],
  )) {
    const kp = ensureKnowledgePoint(ref, state);
    if (kp) kpIds.push(kp);
  }
  for (const kpId of kpIds) {
    if (!state.kps.has(kpId)) {
      state.kps.set(kpId, { id: kpId, name: kpId });
      state.warnings.push(`知识点 ${kpId} 未定义，已自动补全名称`);
    }
  }

  const question: Obj = {
    id,
    revision,
    subject: asString(raw.subject ?? raw['学科'] ?? raw['科目']) ?? ctx.subject,
    type,
    difficulty,
    score,
    knowledgePointIds: Array.from(new Set(kpIds)),
    content,
    interaction,
    source: 'ai_generated',
    verificationStatus: 'unverified',
  };
  const speech = isRecord(raw.speech) ? raw.speech : null;
  if (speech && asString(speech.language) && asString(speech.text)) {
    question.speech = {
      language: asString(speech.language),
      text: asString(speech.text),
      readOptions: speech.readOptions === true,
    };
  }
  if (asString(raw.materialId)) question.materialId = asString(raw.materialId);
  if (asString(raw.parentId)) question.parentId = asString(raw.parentId);
  if (Array.isArray(raw.tags)) question.tags = raw.tags.map(textOf).filter(Boolean);
  if (isRecord(raw.extensions)) question.extensions = raw.extensions;

  const normalized: NormalizedQuestion = { question };
  if (answerRule) {
    normalized.answerKey = { questionId: id, revision, answer: answerRule };
  } else {
    state.warnings.push(
      `题目 ${originalId} 未识别到答案字段（支持 answer/correctAnswer/正确答案/correctOption/answerIndex，或顶层 answers/answerKeys），导入时会被隔离`,
    );
  }

  let explanationValue =
    explanationRaw ??
    raw.explanation ??
    raw.analysis ??
    raw['解析'] ??
    raw['答案解析'];
  if (isRecord(explanationValue) && explanationValue.summary === undefined) {
    const text = asString(explanationValue.text ?? explanationValue.content);
    if (text) explanationValue = text;
  }
  if (typeof explanationValue === 'string' && explanationValue.trim()) {
    normalized.explanation = {
      questionId: id,
      revision,
      summary: explanationValue.trim(),
    };
  } else if (isRecord(explanationValue)) {
    const summary = asString(explanationValue.summary ?? explanationValue.text ?? '') ?? '';
    if (summary || Array.isArray(explanationValue.steps)) {
      normalized.explanation = {
        questionId: id,
        revision,
        summary,
        steps: asArray(explanationValue.steps).map(textOf),
        commonMistakes: asArray(explanationValue.commonMistakes).map(textOf),
      };
    }
  }

  const rubricValue = rubricRaw ?? raw.rubric ?? raw['评分细则'];
  if (isRecord(rubricValue)) {
    const items = asArray(rubricValue.items)
      .filter(isRecord)
      .map((item) => ({
        id: asString(item.id) ?? `r${fnv1a32(textOf(item.label))}`,
        label: textOf(item.label ?? item.text),
        points: asNumber(item.points ?? item.score) ?? 0,
      }));
    if (items.length > 0) {
      normalized.rubric = {
        questionId: id,
        revision,
        fullScore: asNumber(rubricValue.fullScore) ?? score,
        items,
        referenceAnswer: asString(rubricValue.referenceAnswer ?? rubricValue.answer) ?? undefined,
      };
    }
  }

  return normalized;
}

function buildAnswerMap(source: unknown): Map<string, unknown> {
  const map = new Map<string, unknown>();
  if (Array.isArray(source)) {
    for (const item of source) {
      if (!isRecord(item)) continue;
      const qid =
        asString(item.questionId ?? item.question_id ?? item.id ?? item.qid ?? item['题号']) ??
        (typeof item.questionNumber === 'number' ? String(item.questionNumber) : null) ??
        (typeof item.index === 'number' ? String(item.index) : null);
      if (!qid) continue;
      const value =
        item.answer ??
        item.correctAnswer ??
        item.correct_answer ??
        item.correctOption ??
        item.correct_option ??
        item.correctOptions ??
        item.correct_options ??
        item.rightAnswer ??
        item.right_answer ??
        item.answerText ??
        item.answer_text ??
        item.solution ??
        item.expected ??
        item['答案'] ??
        item['正确答案'] ??
        item['参考答案'];
      if (value !== undefined) map.set(qid, value);
      else if (typeof item.rule === 'string') map.set(qid, item);
      else if (item.value !== undefined) map.set(qid, item);
    }
  } else if (isRecord(source)) {
    for (const [key, value] of Object.entries(source)) map.set(key, value);
  }
  return map;
}

function buildExplanationMap(source: unknown): Map<string, unknown> {
  const map = new Map<string, unknown>();
  if (Array.isArray(source)) {
    for (const item of source) {
      if (!isRecord(item)) continue;
      const qid = asString(item.questionId ?? item.id ?? item.qid);
      if (qid) map.set(qid, item);
    }
  } else if (isRecord(source)) {
    for (const [key, value] of Object.entries(source)) map.set(key, value);
  }
  return map;
}

function buildRubricMap(source: unknown): Map<string, unknown> {
  const map = new Map<string, unknown>();
  if (Array.isArray(source)) {
    for (const item of source) {
      if (!isRecord(item)) continue;
      const qid = asString(item.questionId ?? item.id ?? item.qid);
      if (qid) map.set(qid, item);
    }
  } else if (isRecord(source)) {
    for (const [key, value] of Object.entries(source)) map.set(key, value);
  }
  return map;
}

function pickQuestionsArray(value: Obj): unknown[] | null {
  for (const key of [
    'questions',
    '题目',
    '试题',
    '问题列表',
    'questionList',
    'question_list',
    'items',
    'list',
  ]) {
    if (Array.isArray(value[key])) return value[key] as unknown[];
  }
  return null;
}

function unwrapObject(value: Obj): Obj | null {
  if (pickQuestionsArray(value) || value.format === 'DPQB') {
    return value;
  }
  const bankField = value.bank ?? value['题库'];
  const bankQuestions = isRecord(bankField) ? pickQuestionsArray(bankField) : null;
  if (bankQuestions) {
    return { ...value, questions: bankQuestions };
  }
  for (const key of [
    'data',
    'result',
    'output',
    'response',
    'payload',
    'questionBank',
    'content',
    '题库',
  ]) {
    const nested = value[key];
    if (isRecord(nested) && (pickQuestionsArray(nested) || nested.format === 'DPQB')) {
      return nested;
    }
    if (typeof nested === 'string' && /[\[{｛［]/.test(nested)) {
      const repaired = repairLooseJson(nested);
      if (!repaired.error) {
        try {
          const parsed = JSON.parse(repaired.text) as unknown;
          if (
            isRecord(parsed) &&
            (pickQuestionsArray(parsed) || parsed.format === 'DPQB')
          ) {
            return parsed;
          }
        } catch {
          // ignore
        }
      }
    }
  }
  return null;
}

function coerceFromArray(
  value: unknown[],
  ctx: LooseContext,
  notes: string[],
  warnings: string[],
): Obj | null {
  if (value.length === 0) return null;
  const dpqbDocs = value.filter(
    (item) => isRecord(item) && (item.format === 'DPQB' || Array.isArray(item.questions)),
  ) as Obj[];
  if (dpqbDocs.length > 0) {
    notes.push('已在数组中找到 DPQB/题库对象');
    return coerceFromObject(dpqbDocs[0], ctx, notes, warnings);
  }

  const questions: unknown[] = [];
  const answerKeys: unknown[] = [];
  const explanations: unknown[] = [];
  for (const item of value) {
    if (!isRecord(item)) continue;
    if (isRecord(item.question)) {
      // 兼容 { question: {...}, answer: "A", explanation: "..." } 包装
      const inner: Obj = { ...(item.question as Obj) };
      for (const key of Object.keys(item)) {
        if (key === 'question') continue;
        if (inner[key] === undefined) inner[key] = item[key];
      }
      questions.push(inner);
      continue;
    }
    if (isRecord(item.answerKey) && item.questionId) {
      answerKeys.push(item.answerKey);
      continue;
    }
    if (isRecord(item.explanation) && item.questionId) {
      explanations.push(item.explanation);
      continue;
    }
    if (
      item.type !== undefined ||
      item.content !== undefined ||
      item.stem !== undefined ||
      item.question !== undefined
    ) {
      questions.push(item);
      if (isRecord(item.answerKey)) answerKeys.push(item.answerKey);
      if (isRecord(item.explanation)) explanations.push(item.explanation);
    }
  }
  if (questions.length === 0) return null;
  notes.push(`已识别 ${questions.length} 道独立题目并自动组包`);
  return coerceFromObject(
    { questions, answerKeys, explanations },
    ctx,
    notes,
    warnings,
  );
}

function coerceFromObject(
  value: Obj,
  ctx: LooseContext,
  notes: string[],
  warnings: string[],
): Obj | null {
  const unwrapped = unwrapObject(value);
  if (unwrapped && unwrapped !== value) {
    notes.push('已从外层字段中解包题库 JSON');
    return coerceFromObject(unwrapped, ctx, notes, warnings);
  }

  const questionsField =
    value.questions ??
    value['题目'] ??
    value['试题'] ??
    value['问题列表'] ??
    value.questionList ??
    value.question_list ??
    value.items ??
    value.list;
  let questionsRaw: unknown[] | null = Array.isArray(questionsField)
    ? questionsField
    : isRecord(questionsField)
      ? Object.values(questionsField)
      : isRecord(value.bank) && Array.isArray(value.bank.questions)
        ? value.bank.questions
        : isRecord(value['题库']) && Array.isArray(value['题库'].questions)
          ? (value['题库'] as Obj).questions as unknown[]
          : value.type !== undefined ||
              value.question !== undefined ||
              value.stem !== undefined ||
              value.options !== undefined ||
              value['题干'] !== undefined ||
              value['题目'] !== undefined ||
              value['选项'] !== undefined
            ? [value]
            : null;
  if (typeof questionsField === 'string') {
    const repaired = repairLooseJson(questionsField);
    if (!repaired.error) {
      try {
        const parsed = JSON.parse(repaired.text) as unknown;
        if (Array.isArray(parsed)) {
          questionsRaw = parsed;
          notes.push('已解析 questions 字段中的 JSON 字符串');
        }
      } catch {
        // ignore
      }
    }
  }
  if (!questionsRaw || questionsRaw.length === 0) return null;

  const bankCandidate = value.bank ?? value['题库'];
  const bankRaw = isRecord(bankCandidate) ? bankCandidate : {};
  const state = {
    usedIds: new Set<string>(),
    kps: new Map<string, Obj>(),
    warnings,
    notes,
  };

  // 预载知识点
  const kpSource = value.knowledgePoints ?? value['知识点'];
  if (Array.isArray(kpSource)) {
    for (const kp of kpSource) ensureKnowledgePoint(kp, state);
  } else if (isRecord(kpSource)) {
    for (const [id, name] of Object.entries(kpSource)) {
      if (!state.kps.has(id)) {
        state.kps.set(id, { id, name: textOf(name) || id });
      }
    }
  }

  const answerMap = buildAnswerMap(
    value.answerKeys ??
      value.answers ??
      value.correctAnswers ??
      value.correct_answers ??
      value.solutions ??
      value['答案'] ??
      value['正确答案'] ??
      value['参考答案'] ??
      value.answer,
  );
  const orderedAnswerSource = [
    value.answers,
    value.correctAnswers,
    value.correct_answers,
    value.solutions,
    value['答案'],
    value['正确答案'],
    value['参考答案'],
    value.answer,
    value.answerKeys,
  ].find(
    (item) =>
      Array.isArray(item) &&
      item.length > 0 &&
      item.some((entry) => !isRecord(entry)),
  );
  const orderedAnswers =
    Array.isArray(orderedAnswerSource) ? (orderedAnswerSource as unknown[]) : null;
  const explanationMap = buildExplanationMap(
    value.explanations ?? value.analysis ?? value['解析'] ?? value['答案解析'],
  );
  const rubricMap = buildRubricMap(value.rubrics ?? value['评分细则']);

  const questions: Obj[] = [];
  const answerKeys: Obj[] = [];
  const explanations: Obj[] = [];
  const rubrics: Obj[] = [];

  questionsRaw.slice(0, 5000).forEach((raw, index) => {
    if (!isRecord(raw)) {
      warnings.push(`第 ${index + 1} 个题目不是对象，已跳过`);
      return;
    }
    const originalId =
      asString(raw.id ?? raw.questionId ?? raw.qid) ?? `q_auto_${index + 1}`;
    let answerValue = answerMap.has(originalId)
      ? answerMap.get(originalId)
      : undefined;
    if (
      answerValue === undefined &&
      orderedAnswers &&
      orderedAnswers.length === questionsRaw.length
    ) {
      answerValue = orderedAnswers[index];
    }
    if (answerValue === undefined) {
      const zeroBased = answerMap.has('0');
      answerValue = zeroBased
        ? answerMap.get(String(index))
        : answerMap.get(String(index + 1)) ?? answerMap.get(String(index));
    }
    const normalized = normalizeQuestion(
      raw,
      index,
      ctx,
      answerValue,
      explanationMap.get(originalId),
      rubricMap.get(originalId),
      state,
    );
    if (!normalized) return;
    questions.push(normalized.question);
    if (normalized.answerKey) answerKeys.push(normalized.answerKey);
    if (normalized.explanation) explanations.push(normalized.explanation);
    if (normalized.rubric) rubrics.push(normalized.rubric);
  });

  if (questions.length === 0) return null;

  const hash = fnv1a32(JSON.stringify(value).slice(0, 6000));
  const providedBank = isRecord(bankCandidate) ? bankCandidate : bankRaw;
  const bank: Obj = {
    ...providedBank,
    id:
      asString(providedBank.id) ??
      `bank_loose_${hash}`,
    title:
      asString(providedBank.title ?? providedBank['名称']) ??
      ctx.title ??
      'AI 识别题库',
    stage: asString(providedBank.stage) ?? ctx.stage,
    grade: asNumber(providedBank.grade) ?? ctx.grade,
    term: asString(providedBank.term) ?? ctx.term,
    subject: asString(providedBank.subject) ?? ctx.subject,
    tags: Array.isArray(providedBank.tags) ? providedBank.tags : ['AI 识别'],
  };
  const providedManifest = isRecord(value.manifest) ? value.manifest : {};
  const manifest: Obj = {
    ...providedManifest,
    packageId:
      asString(providedManifest.packageId) ?? `pkg_loose_${hash}`,
    revision: asNumber(providedManifest.revision) ?? 1,
    source: asString(providedManifest.source) ?? 'ai_generated',
    language: asString(providedManifest.language) ?? 'zh-CN',
    verificationStatus:
      asString(providedManifest.verificationStatus) ?? 'unverified',
  };
  const policies = isRecord(value.policies) ? value.policies : {};

  return {
    format: 'DPQB',
    schemaVersion: '3.0.0',
    manifest,
    bank,
    curriculum: isRecord(value.curriculum) ? value.curriculum : {},
    generation: isRecord(value.generation) ? value.generation : {},
    assets: Array.isArray(value.assets)
      ? value.assets
      : Array.isArray(value['资源'])
        ? value['资源']
        : [],
    materials: Array.isArray(value.materials)
      ? value.materials
      : Array.isArray(value['材料'])
        ? value['材料']
        : [],
    questions,
    answerKeys,
    explanations,
    rubrics,
    knowledgePoints: Array.from(state.kps.values()),
    policies,
    extensions: isRecord(value.extensions) ? value.extensions : {},
  };
}

function coerceLooseValue(
  value: unknown,
  ctx: LooseContext,
  notes: string[],
  warnings: string[],
  depth = 0,
): Obj | null {
  if (depth > 5) return null;
  if (typeof value === 'string') {
    const repaired = repairLooseJson(value);
    if (repaired.error) return null;
    try {
      const parsed = JSON.parse(repaired.text) as unknown;
      notes.push(...repaired.notes);
      return coerceLooseValue(parsed, ctx, notes, warnings, depth + 1);
    } catch {
      return null;
    }
  }
  if (Array.isArray(value)) return coerceFromArray(value, ctx, notes, warnings);
  if (!isRecord(value)) return null;
  const unwrapped = unwrapObject(value);
  if (unwrapped) return coerceFromObject(unwrapped, ctx, notes, warnings);
  if (value.type !== undefined && value.content !== undefined) {
    return coerceFromObject({ questions: [value] }, ctx, notes, warnings);
  }
  if (
    value.question !== undefined ||
    value.stem !== undefined ||
    value.options !== undefined ||
    value.answer !== undefined ||
    value['题干'] !== undefined ||
    value['题目'] !== undefined ||
    value['选项'] !== undefined ||
    value['答案'] !== undefined
  ) {
    return coerceFromObject({ questions: [value] }, ctx, notes, warnings);
  }
  return null;
}

function questionCount(raw: Obj): number {
  return Array.isArray(raw.questions) ? raw.questions.length : 0;
}

function mergeDocuments(docs: Obj[], ctx: LooseContext, notes: string[]): Obj {
  const base = docs.slice().sort((a, b) => questionCount(b) - questionCount(a))[0];
  const questions: unknown[] = [];
  const answerKeys: unknown[] = [];
  const explanations: unknown[] = [];
  const rubrics: unknown[] = [];
  const kps = new Map<string, unknown>();
  const assets = new Map<string, unknown>();
  const materials = new Map<string, unknown>();
  const seenIds = new Set<string>();

  for (const doc of docs) {
    for (const kp of asArray(doc.knowledgePoints)) {
      if (isRecord(kp) && asString(kp.id)) kps.set(asString(kp.id) as string, kp);
    }
    for (const asset of asArray(doc.assets)) {
      if (isRecord(asset) && asString(asset.id)) assets.set(asString(asset.id) as string, asset);
    }
    for (const material of asArray(doc.materials)) {
      if (isRecord(material) && asString(material.id)) {
        materials.set(asString(material.id) as string, material);
      }
    }
    const idMap = new Map<string, string>();
    for (const q of asArray(doc.questions)) {
      if (!isRecord(q)) continue;
      let id = asString(q.id) ?? `q_merged_${questions.length + 1}`;
      if (seenIds.has(id)) {
        const base = id;
        let suffix = 2;
        while (seenIds.has(`${base}_${suffix}`)) suffix++;
        id = `${base}_${suffix}`;
        idMap.set(asString(q.id) ?? '', id);
      }
      seenIds.add(id);
      questions.push({ ...q, id });
    }
    for (const key of asArray(doc.answerKeys)) {
      if (!isRecord(key)) continue;
      const oldId = asString(key.questionId);
      const newId = oldId ? idMap.get(oldId) ?? oldId : null;
      if (newId) answerKeys.push({ ...key, questionId: newId });
    }
    for (const explanation of asArray(doc.explanations)) {
      if (!isRecord(explanation)) continue;
      const oldId = asString(explanation.questionId);
      const newId = oldId ? idMap.get(oldId) ?? oldId : null;
      if (newId) explanations.push({ ...explanation, questionId: newId });
    }
    for (const rubric of asArray(doc.rubrics)) {
      if (!isRecord(rubric)) continue;
      const oldId = asString(rubric.questionId);
      const newId = oldId ? idMap.get(oldId) ?? oldId : null;
      if (newId) rubrics.push({ ...rubric, questionId: newId });
    }
  }

  return {
    ...base,
    questions,
    answerKeys,
    explanations,
    rubrics,
    knowledgePoints: Array.from(kps.values()),
    assets: Array.from(assets.values()),
    materials: Array.from(materials.values()),
    bank: {
      ...(isRecord(base.bank) ? base.bank : {}),
      id:
        (isRecord(base.bank) ? asString(base.bank.id) : null) ??
        `bank_loose_merged_${fnv1a32(String(questions.length))}`,
      title:
        (isRecord(base.bank) ? asString(base.bank.title) : null) ??
        ctx.title ??
        'AI 识别题库',
    },
  };
}

/** 主入口：从任意 AI 文本中提取并适配 DPQB 结构。 */
const ANSWER_SOURCE_KEYS = [
  'answerKeys',
  'answers',
  'correctAnswers',
  'correct_answers',
  'solutions',
  '答案',
  '正确答案',
  '参考答案',
  'answer',
];

/** 把另一片段中的答案转换为当前规范化题目的答案键。 */
function buildRuleForNormalized(question: Obj, value: unknown): Obj | null {
  const type = asString(question.type) ?? '';
  const interaction = isRecord(question.interaction) ? question.interaction : {};
  let answer = unwrapAnswerValue(value);
  if (isRecord(answer) && typeof answer.rule === 'string') return answer;
  if (answer === undefined || answer === null || answer === '') return null;

  const options = asArray(interaction.options)
    .filter(isRecord)
    .map((opt) => ({ id: String(opt.id ?? ''), text: String(opt.text ?? '') }))
    .filter((opt) => opt.id);

  if (type === 'single_choice' || type === 'multiple_choice' || type === 'listening') {
    let values: string[];
    if (Array.isArray(answer)) values = answer.map(textOf);
    else {
      const text = textOf(answer).trim();
      values = /[,，、;\s]/.test(text)
        ? text.split(/[,，、;\s]+/).filter(Boolean)
        : text
          ? [text]
          : [];
    }
    const mapped = mapChoiceValues(values, options);
    if (mapped.length === 0) return null;
    return { rule: 'choice', values: mapped };
  }
  if (type === 'true_false') {
    const text = textOf(answer).trim();
    if (typeof answer === 'boolean') return { rule: 'boolean', value: answer };
    if (/^(对|正确|√|✓|T|true|是|1)$/i.test(text)) return { rule: 'boolean', value: true };
    if (/^(错|错误|×|✗|F|false|否|0)$/i.test(text)) return { rule: 'boolean', value: false };
    return null;
  }
  if (type === 'number_input') {
    const match = textOf(answer).match(/[+-]?\d+(?:\.\d+)?/);
    if (!match) return null;
    return { rule: 'number', value: match[0], tolerance: 0 };
  }
  if (type === 'fraction_input') {
    const match = textOf(answer).match(/([+-]?\d+)\s*\/\s*(\d+)/);
    if (!match) return null;
    return {
      rule: 'fraction',
      numerator: Number(match[1]),
      denominator: Number(match[2]),
      allowEquivalent: true,
    };
  }
  if (type === 'fill_blank') {
    const specs = asArray(interaction.blanks).filter(isRecord);
    const parts = answerParts(answer);
    if (specs.length === 0) return null;
    return {
      rule: 'blanks',
      blanks: specs.map((spec, index) => ({
        id: String(spec.id ?? `b${index + 1}`),
        rule: String(spec.kind ?? '') === 'number' ? 'number' : 'text',
        value: parts[index] ?? '',
      })),
    };
  }
  if (type === 'short_answer' || type === 'essay') {
    return { rule: 'manual' };
  }
  return null;
}

function harvestAnswerSources(
  value: unknown,
  map: Map<string, unknown>,
  orderedGroups: unknown[][],
  depth = 0,
  seen: Set<unknown> = new Set(),
): void {
  if (depth > 6 || value === null || typeof value !== 'object') return;
  if (seen.has(value)) return;
  seen.add(value);

  if (Array.isArray(value)) {
    const built = buildAnswerMap(value);
    built.forEach((answer, qid) => map.set(qid, answer));
    for (const item of value) {
      if (isRecord(item)) {
        const qid =
        asString(item.questionId ?? item.question_id ?? item.id ?? item.qid ?? item['题号']) ??
        (typeof item.questionNumber === 'number' ? String(item.questionNumber) : null) ??
        (typeof item.index === 'number' ? String(item.index) : null);
        const answer = readQuestionAnswer(item);
        if (qid && answer !== undefined) map.set(qid, answer);
        harvestAnswerSources(item, map, orderedGroups, depth + 1, seen);
      }
    }
    return;
  }

  if (!isRecord(value)) return;
  const qid = asString(value.questionId ?? value.question_id ?? value.id ?? value.qid ?? value['题号']);
  const directAnswer = readQuestionAnswer(value);
  if (qid && directAnswer !== undefined) map.set(qid, directAnswer);

  for (const key of ANSWER_SOURCE_KEYS) {
    const source = value[key];
    if (source === undefined || source === null) continue;
    if (Array.isArray(source)) {
      const built = buildAnswerMap(source);
      built.forEach((answer, id) => map.set(id, answer));
      if (source.some((entry) => !isRecord(entry))) {
        orderedGroups.push(source.slice());
      }
    } else if (isRecord(source)) {
      if (isRecord(source.answer) || typeof source.rule === 'string') {
        const built = buildAnswerMap(source);
        built.forEach((answer, id) => map.set(id, answer));
      } else {
        buildAnswerMap(source).forEach((answer, id) => map.set(id, answer));
      }
    }
  }

  for (const key of ['data', 'result', 'output', 'payload', 'response', 'questionBank']) {
    const nested = value[key];
    if (isRecord(nested) || Array.isArray(nested)) {
      harvestAnswerSources(nested, map, orderedGroups, depth + 1, seen);
    }
  }
}

/** 从其它 JSON 片段补全缺失答案。 */
function completeAnswersFromFragments(
  raw: Obj,
  parsedValues: unknown[],
  notes: string[],
): void {
  const questions = asArray(raw.questions).filter(isRecord);
  if (questions.length === 0) return;
  const existing = new Set(
    asArray(raw.answerKeys)
      .filter(isRecord)
      .map((key) => asString(key.questionId) ?? ''),
  );
  if (existing.size >= questions.length) return;

  const map = new Map<string, unknown>();
  const orderedGroups: unknown[][] = [];
  for (const value of parsedValues) {
    harvestAnswerSources(value, map, orderedGroups);
    // 兼容“整个片段就是一个 {q1: A, q2: B} 答案对象”的情况
    if (
      isRecord(value) &&
      !Array.isArray(value.questions) &&
      !isRecord(value.bank)
    ) {
      const questionIds = new Set(
        questions.map((q) => asString(q.id) ?? '').filter(Boolean),
      );
      for (const [key, answer] of Object.entries(value)) {
        if (questionIds.has(key) && answer !== undefined && answer !== null) {
          map.set(key, answer);
        }
      }
    }
  }
  const ordered = orderedGroups.find((group) => group.length === questions.length);
  let added = 0;
  questions.forEach((question, index) => {
    const qid = asString(question.id) ?? '';
    if (!qid || existing.has(qid)) return;
    let value = map.get(qid);
    if (value === undefined) value = map.get(String(index + 1));
    if (value === undefined) value = map.get(String(index));
    if (value === undefined && ordered) value = ordered[index];
    if (value === undefined) return;
    const rule = buildRuleForNormalized(question, value);
    if (!rule) return;
    const answerKeys = Array.isArray(raw.answerKeys) ? raw.answerKeys : [];
    answerKeys.push({
      questionId: qid,
      revision: asNumber(question.revision) ?? 1,
      answer: rule,
    });
    raw.answerKeys = answerKeys;
    existing.add(qid);
    added++;
  });
  if (added > 0) {
    notes.push(`已从其他 JSON 片段补全 ${added} 道题的答案`);
  }
}

export function extractLooseDpqb(text: string, ctx: LooseContext): LooseJsonResult {
  const notes: string[] = [];
  const warnings: string[] = [];
  const candidates = collectCandidates(text);
  if (candidates.length === 0) {
    const truncated = /["“]format["”]\s*:\s*["“]DPQB/i.test(text);
    return {
      notes,
      warnings,
      candidateCount: 0,
      error: truncated
        ? '检测到疑似 DPQB JSON，但括号不完整，可能被 AI 截断。请让 AI 继续输出完整 JSON。'
        : '没有找到可解析的 JSON。',
    };
  }

  const successes: Array<{
    raw: Obj;
    notes: string[];
    warnings: string[];
    source: Candidate['source'];
    rawText: string;
  }> = [];
  const parsedValues: unknown[] = [];
  for (const candidate of candidates) {
    const repaired = repairLooseJson(candidate.raw);
    if (repaired.error) {
      warnings.push(`片段修复失败：${repaired.error}`);
      continue;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(repaired.text);
    } catch (err) {
      warnings.push(
        `片段不是合法 JSON：${err instanceof Error ? err.message : String(err)}`,
      );
      continue;
    }
    parsedValues.push(parsed);
    const localNotes = [...repaired.notes];
    const localWarnings: string[] = [];
    const raw = coerceLooseValue(parsed, ctx, localNotes, localWarnings);
    if (!raw) continue;
    if (candidate.source === 'fence') localNotes.unshift('已从 Markdown 代码块中提取 JSON');
    else if (candidate.source === 'inline') localNotes.unshift('已从说明文字中提取 JSON');
    else localNotes.unshift('已识别整段 JSON');
    successes.push({
      raw,
      notes: localNotes,
      warnings: localWarnings,
      source: candidate.source,
      rawText: candidate.raw,
    });
  }

  if (successes.length === 0) {
    return {
      notes,
      warnings: dedupe(warnings),
      candidateCount: candidates.length,
      error: '找到疑似 JSON 片段，但无法解析为题库。请检查是否有截断、乱码或缺字段。',
    };
  }

  // 只移除被另一个“成功解析且题目更多”的片段完整包含的嵌套片段
  const useful = successes.filter(
    (candidate) =>
      !successes.some(
        (other) =>
          other !== candidate &&
          other.rawText.length > candidate.rawText.length &&
          other.rawText.includes(candidate.rawText) &&
          questionCount(other.raw) > 0,
      ),
  );
  const selected = useful.length > 0 ? useful : successes;
  selected.sort((a, b) => {
    const diff = questionCount(b.raw) - questionCount(a.raw);
    if (diff !== 0) return diff;
    const aAnswers = asArray(a.raw.answerKeys).length;
    const bAnswers = asArray(b.raw.answerKeys).length;
    if (bAnswers !== aAnswers) return bAnswers - aAnswers;
    return a.source === 'fence' ? -1 : 1;
  });
  const best = selected[0];
  let raw = best.raw;
  const allNotes = [...notes, ...best.notes];
  const allWarnings = [...warnings, ...best.warnings];

  if (selected.length > 1) {
    const merged = mergeDocuments(selected.map((s) => s.raw), ctx, allNotes);
    if (questionCount(merged) > questionCount(best.raw)) {
      raw = merged;
      allNotes.push(`已合并 ${selected.length} 个 JSON 片段`);
    }
  }
  completeAnswersFromFragments(raw, parsedValues, allNotes);

  // 补充注释：修复项
  if (allNotes.length === 0) allNotes.push('已自动识别 JSON 结构');
  return {
    raw,
    notes: dedupe(allNotes),
    warnings: dedupe(allWarnings),
    candidateCount: candidates.length,
  };
}

/** 供格式检测使用的轻量判断。 */
export function looksLikeEmbeddedJson(text: string): boolean {
  if (/```[a-zA-Z0-9_-]*\s*\r?\n?\s*[\[{｛［]/.test(text)) return true;
  if (/["“”'‘’](format|questions|answerKeys|knowledgePoints|题目)["“”'‘’]\s*:/.test(text)) {
    return true;
  }
  if (/[\[{｛［]\s*["“]/.test(text) && /["“]\s*:/.test(text)) return true;
  return false;
}