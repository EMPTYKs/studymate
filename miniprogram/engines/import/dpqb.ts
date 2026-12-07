/**
 * DPQB 3.0 导入校验器。
 * 目标：任何外部文件先经过结构与安全校验，再进入持久化。
 * - 单题错误隔离，不阻断整包中有效题目；
 * - 顶层/协议/包级错误阻断整包；
 * - 未知扩展字段保留但不执行；
 * - 严格限制大小、数量、嵌套、Base64 资源。
 */
import type {
  AnswerKey,
  AnswerRule,
  Asset,
  BankDocument,
  BankPolicies,
  BinaryAsset,
  BlankAnswer,
  ContentBlock,
  ContentBlockType,
  DiagramType,
  Difficulty,
  Explanation,
  Interaction,
  KnowledgePoint,
  Material,
  PaperPage,
  Question,
  QuestionBank,
  QuestionType,
  Rubric,
  Stage,
  Term,
  ValidatedBank,
  VerificationStatus,
} from '../../core/domain/types';
import { base64ToBytes, sha256Bytes } from '../../core/utils/sha256';
import { parseImageSize } from './image-meta';

export interface DpqbLimits {
  maxQuestions: number;
  maxAssets: number;
  maxAssetBytes: number;
  maxTotalAssetBytes: number;
  maxTextLength: number;
  maxDepth: number;
  maxContentBlocks: number;
  maxOptions: number;
  maxBlanks: number;
  maxImagePixels: number;
  maxImageSide: number;
}

export const DEFAULT_LIMITS: DpqbLimits = {
  maxQuestions: 5000,
  maxAssets: 2000,
  maxAssetBytes: 512 * 1024,
  maxTotalAssetBytes: 8 * 1024 * 1024,
  maxTextLength: 20000,
  maxDepth: 20,
  maxContentBlocks: 40,
  maxOptions: 12,
  maxBlanks: 12,
  maxImagePixels: 16 * 1024 * 1024,
  maxImageSide: 8192,
};

const QUESTION_TYPES: QuestionType[] = [
  'single_choice',
  'multiple_choice',
  'true_false',
  'fill_blank',
  'number_input',
  'fraction_input',
  'ordering',
  'matching',
  'short_answer',
  'essay',
  'listening',
];

const BLOCK_TYPES: ContentBlockType[] = [
  'text',
  'rich_text',
  'math',
  'chemistry',
  'pinyin',
  'phonetic',
  'image',
  'diagram',
  'table',
  'audio',
  'material_ref',
  'code',
  'line_break',
];

const DIAGRAM_TYPES: DiagramType[] = [
  'rectangle',
  'triangle',
  'circle',
  'number_line',
  'coordinate',
  'bar_chart',
  'fraction',
  'circuit',
  'force',
  'shape',
];

const VISIBILITIES = ['question', 'listening', 'answer', 'explanation', 'parent_only'];
const STAGES: Stage[] = ['kindergarten', 'primary', 'junior', 'custom'];
const TERMS: Term[] = ['first', 'second'];
const VERIFICATION: VerificationStatus[] = ['verified', 'unverified', 'user_confirmed'];
const IMAGE_MIME = ['image/png', 'image/jpeg', 'image/webp'];
const AUDIO_MIME = ['audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/wav', 'audio/x-m4a', 'audio/ogg'];
const DANGEROUS_KEYS = new Set(['__proto__', 'prototype', 'constructor']);
const ID_PATTERN = /^[A-Za-z0-9_.:-]{1,96}$/;

type Issue = ValidatedBank['issues'][number];

class Issues {
  readonly list: Issue[] = [];

  error(code: string, message: string, path: string, extra?: Partial<Issue>): void {
    this.list.push({ level: 'error', code, message, path, ...extra });
  }

  warning(code: string, message: string, path: string, extra?: Partial<Issue>): void {
    this.list.push({ level: 'warning', code, message, path, ...extra });
  }

  errors(): Issue[] {
    return this.list.filter((i) => i.level === 'error');
  }

  warnings(): Issue[] {
    return this.list.filter((i) => i.level === 'warning');
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** 安全扫描：原型污染、过深嵌套、超长字符串。 */
function scanSafety(
  value: unknown,
  path: string,
  depth: number,
  issues: Issues,
  limits: DpqbLimits,
  seen: Set<unknown> = new Set(),
): void {
  if (depth > limits.maxDepth) {
    issues.error('DEPTH_EXCEEDED', `嵌套层级超过 ${limits.maxDepth}`, path);
    return;
  }
  if (typeof value === 'string') {
    if (value.length > limits.maxTextLength * 4) {
      issues.error('STRING_TOO_LONG', '字段内容过长', path);
    }
    return;
  }
  if (typeof value !== 'object' || value === null) return;
  if (seen.has(value)) {
    issues.error('CIRCULAR_REFERENCE', '检测到循环引用', path);
    return;
  }
  seen.add(value);
  if (Array.isArray(value)) {
    if (value.length > 20000) issues.error('ARRAY_TOO_LONG', '数组长度超限', path);
    value.forEach((item, i) => scanSafety(item, `${path}[${i}]`, depth + 1, issues, limits, seen));
    seen.delete(value);
    return;
  }
  for (const key of Object.keys(value as Record<string, unknown>)) {
    if (DANGEROUS_KEYS.has(key)) {
      issues.error('UNSAFE_KEY', `危险字段名 ${key}`, `${path}.${key}`);
      continue;
    }
    scanSafety(
      (value as Record<string, unknown>)[key],
      `${path}.${key}`,
      depth + 1,
      issues,
      limits,
      seen,
    );
  }
  seen.delete(value);
}

function validateBlock(
  raw: unknown,
  path: string,
  ctx: {
    assetMap: Map<string, Asset>;
    materialIds: Set<string>;
    issues: Issues;
    limits: DpqbLimits;
  },
): ContentBlock | null {
  if (!isRecord(raw)) {
    ctx.issues.error('BLOCK_INVALID', '内容块必须为对象', path);
    return null;
  }
  const rawType = asString(raw.type);
  const visibility = asString(raw.visibility);
  if (visibility && !VISIBILITIES.includes(visibility)) {
    ctx.issues.warning('VISIBILITY_UNKNOWN', '未知可见性，已回退为 question', `${path}.visibility`);
  }
  if (rawType === 'blank') {
    // AI 常用 blank + blankId 表示题内空位；DPQB 不允许该块类型，
    // 转为可读占位符，真实输入仍由 interaction.blanks 提供。
    ctx.issues.warning(
      'BLANK_BLOCK_COMPAT',
      '已把 blank 内容块转换为填空占位符',
      `${path}.type`,
    );
    return {
      type: 'text',
      value: '（　　）',
      visibility: (visibility as ContentBlock['visibility']) ?? 'question',
    };
  }
  const type = rawType as ContentBlockType | null;
  if (!type || !BLOCK_TYPES.includes(type)) {
    ctx.issues.error('BLOCK_TYPE_INVALID', `不支持的内容块类型：${String(raw.type)}`, `${path}.type`);
    return null;
  }
  const block: ContentBlock = {
    type,
    visibility: (visibility as ContentBlock['visibility']) ?? 'question',
  };
  if (asString(raw.alt)) block.alt = asString(raw.alt) as string;
  if (asString(raw.language)) block.language = asString(raw.language) as string;
  if (type === 'line_break') return block;

  if (type === 'image' || type === 'audio' || type === 'diagram') {
    const assetId = asString(raw.assetId);
    if (!assetId) {
      ctx.issues.error('BLOCK_ASSET_MISSING', '资源块缺少 assetId', `${path}.assetId`);
      return null;
    }
    const asset = ctx.assetMap.get(assetId);
    if (!asset) {
      ctx.issues.error('ASSET_NOT_FOUND', `资源不存在：${assetId}`, `${path}.assetId`);
      return null;
    }
    const expected = type === 'diagram' ? 'diagram' : type;
    if (asset.type !== expected) {
      ctx.issues.error('ASSET_TYPE_MISMATCH', `资源类型不匹配：需要 ${expected}`, `${path}.assetId`);
      return null;
    }
    block.assetId = assetId;
    return block;
  }

  if (type === 'material_ref') {
    const materialId = asString(raw.materialId);
    if (!materialId || !ctx.materialIds.has(materialId)) {
      ctx.issues.error('MATERIAL_NOT_FOUND', '引用的材料不存在', `${path}.materialId`);
      return null;
    }
    block.materialId = materialId;
    return block;
  }

  if (type === 'table') {
    const headers = asArray(raw.headers).map((h) => String(h));
    const rows = asArray(raw.rows).map((row) => asArray(row).map((c) => String(c)));
    if (headers.length === 0 && rows.length === 0) {
      ctx.issues.error('TABLE_EMPTY', '表格内容为空', path);
      return null;
    }
    if (rows.some((r) => headers.length > 0 && r.length !== headers.length)) {
      ctx.issues.warning('TABLE_RAGGED', '表格行列数不一致', `${path}.rows`);
    }
    block.headers = headers.length ? headers : undefined;
    block.rows = rows;
    return block;
  }

  const value = asString(raw.value);
  if (value === null) {
    ctx.issues.error('BLOCK_VALUE_MISSING', '内容块缺少 value', `${path}.value`);
    return null;
  }
  if (value.length > ctx.limits.maxTextLength) {
    ctx.issues.error('BLOCK_TOO_LONG', '内容块文本过长', `${path}.value`);
    return null;
  }
  const lower = value.toLowerCase();
  if (
    lower.includes('<script') ||
    lower.includes('javascript:') ||
    lower.includes('onerror=') ||
    lower.includes('onload=') ||
    lower.includes('eval(') ||
    lower.includes('new function')
  ) {
    ctx.issues.error('BLOCK_UNSAFE_CONTENT', '内容包含可执行脚本片段', `${path}.value`);
    return null;
  }
  block.value = value;
  if (type === 'rich_text') {
    // rich_text 仅允许文本，不允许 HTML 标签
    if (/<[a-z][\s\S]*>/i.test(value)) {
      ctx.issues.error('RICH_TEXT_HTML', '富文本不允许 HTML 标签', `${path}.value`);
      return null;
    }
  }
  if (asString(raw.fontSize)) block.fontSize = asString(raw.fontSize) as ContentBlock['fontSize'];
  return block;
}

interface AssetValidation {
  asset?: Asset;
  error?: string;
}

function validateAsset(raw: unknown, path: string, limits: DpqbLimits, issues: Issues): AssetValidation {
  if (!isRecord(raw)) return { error: '资源必须为对象' };
  const id = asString(raw.id);
  if (!id || !ID_PATTERN.test(id)) return { error: `资源 ID 非法：${String(raw.id)}` };
  if (issues.list.some((i) => i.code === 'ASSET_DUPLICATE_ID' && i.path === `${path}.id`)) {
    // 去重在调用方处理
  }
  const type = asString(raw.type);
  const visibility = (asString(raw.visibility) as Asset['visibility']) ?? 'question';
  if (!VISIBILITIES.includes(visibility)) return { error: `资源可见性非法：${String(raw.visibility)}` };
  if (type === 'diagram') {
    const diagramType = asString(raw.diagramType) as DiagramType | null;
    if (!diagramType || !DIAGRAM_TYPES.includes(diagramType)) {
      return { error: `不支持的图形类型：${String(raw.diagramType)}` };
    }
    const params = raw.parameters;
    if (!isRecord(params)) return { error: '图形参数必须为对象' };
    const safeParams: Record<string, number | string | boolean> = {};
    for (const key of Object.keys(params)) {
      const value = params[key];
      if (typeof value === 'number') {
        if (!Number.isFinite(value)) return { error: `图形参数 ${key} 非有限数值` };
        safeParams[key] = value;
      } else if (typeof value === 'string') {
        if (value.length > 200) return { error: `图形参数 ${key} 过长` };
        if (/^(https?:)?\/\//i.test(value)) return { error: '图形参数不允许外部 URL' };
        safeParams[key] = value;
      } else if (typeof value === 'boolean') {
        safeParams[key] = value;
      } else {
        return { error: `图形参数 ${key} 类型非法` };
      }
    }
    return {
      asset: {
        id,
        type: 'diagram',
        diagramType,
        parameters: safeParams,
        visibility,
        alt: asString(raw.alt) ?? undefined,
      },
    };
  }
  if (type !== 'image' && type !== 'audio') {
    return { error: `不支持的资源类型：${String(raw.type)}` };
  }
  const mimeType = asString(raw.mimeType);
  const allowed = type === 'image' ? IMAGE_MIME : AUDIO_MIME;
  if (!mimeType || !allowed.includes(mimeType)) {
    return { error: `不支持的 MIME 类型：${String(raw.mimeType)}` };
  }
  if (asString(raw.encoding) !== 'base64') {
    return { error: '资源编码必须为 base64' };
  }
  const data = asString(raw.data);
  if (!data) return { error: '缺少 Base64 数据（不支持远程 URL 或虚构编码）' };
  let bytes: Uint8Array;
  try {
    bytes = base64ToBytes(data);
  } catch (err) {
    return { error: `Base64 解码失败：${err instanceof Error ? err.message : String(err)}` };
  }
  if (bytes.length === 0) return { error: '资源为空' };
  if (bytes.length > limits.maxAssetBytes) {
    return { error: `单个资源超过大小上限 ${limits.maxAssetBytes} 字节` };
  }
  const sha = sha256Bytes(bytes);
  const declaredSha = asString(raw.sha256);
  if (declaredSha && declaredSha.toLowerCase() !== sha) {
    return { error: 'sha256 校验不一致，资源可能损坏或被篡改' };
  }
  const asset: BinaryAsset = {
    id,
    type,
    mimeType,
    encoding: 'base64',
    data,
    visibility,
    byteLength: bytes.length,
    sha256: sha,
    alt: asString(raw.alt) ?? undefined,
  };
  if (type === 'image') {
    const size = parseImageSize(bytes, mimeType);
    if (!size) {
      issues.warning('IMAGE_SIZE_UNKNOWN', '无法解析图片尺寸，已保留资源', path);
    } else {
      if (size.width <= 0 || size.height <= 0) return { error: '图片尺寸非法' };
      if (size.width * size.height > limits.maxImagePixels) {
        return { error: `图片像素超过上限 ${limits.maxImagePixels}` };
      }
      if (size.width > limits.maxImageSide || size.height > limits.maxImageSide) {
        return { error: `图片边长超过上限 ${limits.maxImageSide}` };
      }
      asset.width = size.width;
      asset.height = size.height;
    }
  }
  return { asset };
}

function validateOptions(
  interaction: Interaction,
  path: string,
  issues: Issues,
  limits: DpqbLimits,
): boolean {
  const options = asArray(interaction.options);
  if (options.length < 2 || options.length > limits.maxOptions) {
    issues.error('OPTIONS_COUNT', `选项数量需在 2-${limits.maxOptions} 之间`, `${path}.options`);
    return false;
  }
  const ids = new Set<string>();
  for (let i = 0; i < options.length; i++) {
    const opt = options[i];
    if (!isRecord(opt)) {
      issues.error('OPTION_INVALID', '选项必须为对象', `${path}.options[${i}]`);
      return false;
    }
    const id = asString(opt.id);
    if (!id || !id.trim()) {
      issues.error('OPTION_ID_MISSING', '选项缺少 ID', `${path}.options[${i}].id`);
      return false;
    }
    if (ids.has(id)) {
      issues.error('OPTION_DUPLICATE', `选项 ID 重复：${id}`, `${path}.options[${i}].id`);
      return false;
    }
    ids.add(id);
    if (asString(opt.assetId)) {
      // 图片选项资源引用由调用方校验
    }
  }
  return true;
}

/** 从 AI 常见选项写法中提取可读文本。 */
function optionText(opt: Record<string, unknown>): string {
  const direct = [asString(opt.text), asString(opt.content), asString(opt.value)];
  for (const value of direct) {
    if (value && value.trim()) return value.trim();
  }
  const blocks = asArray(opt.content);
  const fromBlocks = blocks
    .map((block) => {
      if (typeof block === 'string') return block;
      if (!isRecord(block)) return '';
      return (
        asString(block.value ?? block.text) ??
        asArray(block.rows)
          .map((row) => asArray(row).join(' '))
          .join(' ')
      );
    })
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (fromBlocks) return fromBlocks;
  const label = asString(opt.label);
  if (label && !/^[A-Ha-h]$/.test(label.trim())) return label.trim();
  return '';
}

function normalizeInteraction(
  raw: unknown,
  questionType: QuestionType,
  path: string,
  issues: Issues,
  limits: DpqbLimits,
): Interaction | null {
  if (!isRecord(raw)) {
    issues.error('INTERACTION_MISSING', '缺少 interaction', path);
    return null;
  }
  const declared = asString(raw.type);
  if (declared && declared !== questionType) {
    issues.error(
      'INTERACTION_TYPE_MISMATCH',
      `interaction.type(${declared}) 与题目类型(${questionType}) 不一致`,
      `${path}.type`,
    );
    return null;
  }
  const interaction: Interaction = { type: questionType };
  if (questionType === 'single_choice' || questionType === 'multiple_choice' || questionType === 'listening') {
    const rawOptions = asArray(raw.options ?? raw.choices);
    const options = rawOptions
      .filter(isRecord)
      .map((opt, index) => {
        let id = String(opt.id ?? opt.key ?? '');
        if (!id) {
          id = String.fromCharCode(65 + index);
          issues.warning(
            'OPTION_ID_DEFAULT',
            `选项 ${index + 1} 缺少 ID，已自动使用 ${id}`,
            `${path}.options[${index}].id`,
          );
        }
        return {
          id,
          text: optionText(opt),
          assetId: asString(opt.assetId) ?? undefined,
        };
      });
    interaction.options = options;
    if (questionType !== 'listening' || options.length > 0) {
      if (!validateOptions(interaction, path, issues, limits)) return null;
    }
    if (questionType === 'single_choice' || questionType === 'multiple_choice') {
      if (options.some((o) => !o.text.trim() && !o.assetId)) {
        issues.error('OPTION_EMPTY', '选项内容不能为空', `${path}.options`);
        return null;
      }
    }
    const playLimit = asNumber(raw.playLimit);
    if (playLimit !== null) {
      if (playLimit < 1 || playLimit > 100) {
        issues.error('PLAY_LIMIT_INVALID', '播放次数需在 1-100 之间', `${path}.playLimit`);
        return null;
      }
      interaction.playLimit = Math.floor(playLimit);
    }
  }
  if (questionType === 'fill_blank' || raw.blanks !== undefined) {
    const blanks = asArray(raw.blanks);
    if (blanks.length === 0 || blanks.length > limits.maxBlanks) {
      issues.error('BLANKS_COUNT', `填空数量需在 1-${limits.maxBlanks} 之间`, `${path}.blanks`);
      return null;
    }
    const ids = new Set<string>();
    const specs = [];
    for (let i = 0; i < blanks.length; i++) {
      const b = blanks[i];
      if (!isRecord(b)) {
        issues.error('BLANK_INVALID', '空位必须为对象', `${path}.blanks[${i}]`);
        return null;
      }
      const id = asString(b.id);
      if (!id || ids.has(id)) {
        issues.error('BLANK_ID_INVALID', '空位 ID 缺失或重复', `${path}.blanks[${i}].id`);
        return null;
      }
      ids.add(id);
      const allowedKinds = ['text', 'number', 'fraction', 'symbol', 'pinyin', 'word', 'sentence'];
      const kindAlias: Record<string, string> = {
        numeric: 'number',
        decimal: 'number',
        string: 'text',
        english: 'text',
        chinese: 'text',
        letter: 'text',
      };
      const declaredKind = asString(b.kind);
      let kind =
        declaredKind && allowedKinds.includes(declaredKind)
          ? declaredKind
          : declaredKind
            ? kindAlias[declaredKind.toLowerCase()]
            : undefined;
      if (!kind) {
        const keyboard = asString(b.keyboard) ?? asString(raw.keyboard);
        kind =
          keyboard === 'number'
            ? 'number'
            : keyboard === 'fraction'
              ? 'fraction'
              : 'text';
        issues.warning(
          'BLANK_KIND_DEFAULT',
          `空位 ${id} 缺少可识别的 kind，已按 ${kind} 处理`,
          `${path}.blanks[${i}].kind`,
        );
      }
      specs.push({
        id,
        label: asString(b.label) ?? undefined,
        kind: kind as 'text' | 'number' | 'fraction' | 'symbol' | 'pinyin' | 'word' | 'sentence',
        unit: asString(b.unit) ?? undefined,
        placeholder: asString(b.placeholder) ?? undefined,
        width: asNumber(b.width) ?? undefined,
      });
    }
    interaction.blanks = specs;
  }
  if (questionType === 'ordering') {
    const items = asArray(raw.items).map((v) => String(v)).filter(Boolean);
    if (items.length < 2) {
      issues.error('ORDERING_ITEMS', '排序题至少需要 2 个待排序项', `${path}.items`);
      return null;
    }
    interaction.items = items;
  }
  if (questionType === 'matching') {
    const left = asArray(raw.matchingLeft)
      .filter(isRecord)
      .map((v) => ({ id: String(v.id ?? ''), text: String(v.text ?? '') }));
    const right = asArray(raw.matchingRight)
      .filter(isRecord)
      .map((v) => ({ id: String(v.id ?? ''), text: String(v.text ?? '') }));
    if (left.length === 0 || left.length !== right.length) {
      issues.error('MATCHING_INVALID', '匹配题左右数量需一致且非空', `${path}.matchingLeft`);
      return null;
    }
    interaction.matchingLeft = left;
    interaction.matchingRight = right;
  }
  const unit = asString(raw.unit);
  if (unit) interaction.unit = unit;
  const keyboard = asString(raw.keyboard);
  const keyboards = ['number', 'fraction', 'text', 'pinyin', 'english', 'chemistry'];
  if (keyboard) {
    if (!keyboards.includes(keyboard)) {
      issues.warning('KEYBOARD_UNKNOWN', '未知键盘类型，已忽略', `${path}.keyboard`);
    } else {
      interaction.keyboard = keyboard as Interaction['keyboard'];
    }
  }
  if (typeof raw.multiline === 'boolean') interaction.multiline = raw.multiline;
  const maxLength = asNumber(raw.maxLength);
  if (maxLength !== null) {
    if (maxLength <= 0 || maxLength > 5000) {
      issues.error('MAXLENGTH_INVALID', '最大长度非法', `${path}.maxLength`);
      return null;
    }
    interaction.maxLength = Math.floor(maxLength);
  }
  return interaction;
}

const TYPE_RULE: Record<QuestionType, AnswerRule['rule'][]> = {
  single_choice: ['choice'],
  multiple_choice: ['choice'],
  true_false: ['boolean'],
  fill_blank: ['blanks', 'manual'],
  number_input: ['number', 'manual'],
  fraction_input: ['fraction', 'number', 'manual'],
  ordering: ['ordering'],
  matching: ['matching'],
  short_answer: ['manual', 'blanks'],
  essay: ['manual'],
  listening: ['choice', 'blanks', 'manual'],
};

/** 兼容 AI 常用答案规则命名。 */
function normalizeRuleName(value: string | null): string | null {
  if (!value) return null;
  const key = value.toLowerCase().replace(/[\s_-]/g, '');
  const map: Record<string, string> = {
    choice: 'choice',
    singlechoice: 'choice',
    single: 'choice',
    multiplechoice: 'choice',
    multiple: 'choice',
    multi: 'choice',
    boolean: 'boolean',
    judge: 'boolean',
    truefalse: 'boolean',
    number: 'number',
    numeric: 'number',
    decimal: 'number',
    fraction: 'fraction',
    blanks: 'blanks',
    fillblank: 'blanks',
    fillinblank: 'blanks',
    fill: 'blanks',
    blank: 'blanks',
    ordering: 'ordering',
    sort: 'ordering',
    matching: 'matching',
    match: 'matching',
    manual: 'manual',
    subjective: 'manual',
  };
  return map[key] ?? value;
}

function validateAnswerRule(
  raw: unknown,
  question: Question,
  path: string,
  issues: Issues,
): AnswerRule | null {
  if (!isRecord(raw)) {
    issues.error('ANSWER_INVALID', '答案必须为对象', path);
    return null;
  }
  const declaredRule = asString(raw.rule);
  const normalizedRule = normalizeRuleName(declaredRule);
  if (declaredRule && normalizedRule && normalizedRule !== declaredRule) {
    issues.warning(
      'ANSWER_RULE_COMPAT',
      `已兼容 AI 答案规则 ${declaredRule} → ${normalizedRule}`,
      `${path}.rule`,
      { questionId: question.id },
    );
  }
  const rule = normalizedRule as AnswerRule['rule'] | null;
  const allowed = TYPE_RULE[question.type];
  if (!rule || !allowed.includes(rule)) {
    issues.error(
      'ANSWER_RULE_MISMATCH',
      `题型 ${question.type} 不支持答案规则 ${String(raw.rule)}`,
      `${path}.rule`,
      { questionId: question.id },
    );
    return null;
  }
  switch (rule) {
    case 'choice': {
      const source = raw.values ?? raw.value;
      let values: string[];
      if (Array.isArray(source)) {
        values = source.map((v) => String(v));
      } else if (typeof source === 'string') {
        const text = source.trim();
        values = /[,，、;\s]/.test(text)
          ? text
              .split(/[,，、;\s]+/)
              .map((s) => s.trim())
              .filter(Boolean)
          : text
            ? [text]
            : [];
      } else {
        values = [];
      }
      if (values.length === 0) {
        issues.error('ANSWER_CHOICE_EMPTY', '选择题答案不能为空', `${path}.values`, {
          questionId: question.id,
        });
        return null;
      }
      const options = question.interaction.options ?? [];
      const optionIds = new Set(options.map((o) => o.id));
      const byText = new Map(options.map((o) => [o.text.trim(), o.id]));
      values = Array.from(
        new Set(
          values.map((value) => {
            const trimmed = value.trim();
            if (optionIds.has(trimmed)) return trimmed;
            if (byText.has(trimmed)) return byText.get(trimmed) as string;
            if (/^[A-Ha-h]$/.test(trimmed)) {
              const index = trimmed.toUpperCase().charCodeAt(0) - 65;
              if (options[index]) return options[index].id;
            }
            return trimmed;
          }),
        ),
      );
      for (const v of values) {
        if (!optionIds.has(v)) {
          issues.error('ANSWER_OPTION_INVALID', `答案引用了不存在的选项：${v}`, `${path}.values`, {
            questionId: question.id,
          });
          return null;
        }
      }
      if (question.type === 'single_choice' && values.length !== 1) {
        issues.error('ANSWER_SINGLE_COUNT', '单选题答案必须且只能有一个', `${path}.values`, {
          questionId: question.id,
        });
        return null;
      }
      if (question.type === 'multiple_choice' && values.length < 2) {
        issues.warning('ANSWER_MULTI_SINGLE', '多选题建议至少两个正确选项', `${path}.values`, {
          questionId: question.id,
        });
      }
      return {
        rule: 'choice',
        values,
        partialCredit: raw.partialCredit === 'per_option' ? 'per_option' : 'none',
      };
    }
    case 'boolean': {
      let value: boolean | null = null;
      if (typeof raw.value === 'boolean') value = raw.value;
      else if (typeof raw.value === 'string') {
        const text = raw.value.trim();
        if (/^(对|正确|√|✓|T|true|是|1)$/i.test(text)) value = true;
        else if (/^(错|错误|×|✗|F|false|否|0)$/i.test(text)) value = false;
      }
      if (value === null) {
        issues.error('ANSWER_BOOLEAN_INVALID', '判断题答案必须为布尔值或对/错', `${path}.value`, {
          questionId: question.id,
        });
        return null;
      }
      return { rule: 'boolean', value };
    }
    case 'number': {
      const rawValue = raw.value;
      const value =
        typeof rawValue === 'number'
          ? String(rawValue)
          : typeof rawValue === 'string'
            ? rawValue
            : null;
      if (!value) {
        issues.error('ANSWER_NUMBER_MISSING', '数值答案缺失', `${path}.value`, {
          questionId: question.id,
        });
        return null;
      }
      const tolerance = asNumber(raw.tolerance);
      if (tolerance !== null && (tolerance < 0 || tolerance > 1e6)) {
        issues.error('ANSWER_TOLERANCE_INVALID', '容差非法', `${path}.tolerance`, {
          questionId: question.id,
        });
        return null;
      }
      return {
        rule: 'number',
        value,
        unit: asString(raw.unit) ?? undefined,
        tolerance: tolerance ?? 0,
      };
    }
    case 'fraction': {
      const numerator = asNumber(raw.numerator);
      const denominator = asNumber(raw.denominator);
      if (numerator === null || denominator === null || denominator === 0) {
        issues.error('ANSWER_FRACTION_INVALID', '分数答案非法（分母不能为 0）', path, {
          questionId: question.id,
        });
        return null;
      }
      if (!Number.isSafeInteger(numerator) || !Number.isSafeInteger(denominator)) {
        issues.error('ANSWER_FRACTION_INVALID', '分数分子分母必须为整数', path, {
          questionId: question.id,
        });
        return null;
      }
      return {
        rule: 'fraction',
        numerator,
        denominator,
        allowEquivalent: raw.allowEquivalent !== false,
      };
    }
    case 'blanks': {
      const rawBlanks = asArray(raw.blanks);
      const specs = question.interaction.blanks ?? [];
      if (rawBlanks.length !== specs.length) {
        issues.error(
          'ANSWER_BLANK_COUNT',
          `答案空位数量(${rawBlanks.length})与题目空位数量(${specs.length})不一致`,
          `${path}.blanks`,
          { questionId: question.id },
        );
        return null;
      }
      const byId = new Map(specs.map((s) => [s.id, s]));
      const blanks: BlankAnswer[] = [];
      for (let i = 0; i < rawBlanks.length; i++) {
        const b = rawBlanks[i];
        if (!isRecord(b)) {
          issues.error('ANSWER_BLANK_INVALID', '空位答案必须为对象', `${path}.blanks[${i}]`, {
            questionId: question.id,
          });
          return null;
        }
        const id =
          asString(b.id) ?? asString(b.blankId) ?? specs[i]?.id ?? null;
        if (!id || !byId.has(id)) {
          issues.error(
            'ANSWER_BLANK_ID',
            `答案空位 ID 不存在：${String(b.id ?? b.blankId)}`,
            `${path}.blanks[${i}].id`,
            { questionId: question.id },
          );
          return null;
        }
        const declaredKind = asString(b.rule);
        const kindKey = declaredKind
          ? declaredKind.toLowerCase().replace(/[\s_-]/g, '')
          : '';
        const kindAlias: Record<string, BlankAnswer['rule']> = {
          text: 'text',
          string: 'text',
          number: 'number',
          numeric: 'number',
          decimal: 'number',
          fraction: 'fraction',
        };
        let ruleKind = kindAlias[kindKey];
        if (!ruleKind) {
          const rawValueForKind = b.value;
          ruleKind =
            typeof rawValueForKind === 'number' ||
            /^[+-]?\d+(?:\.\d+)?$/.test(String(rawValueForKind ?? '').trim())
              ? 'number'
              : 'text';
          issues.warning(
            'ANSWER_BLANK_RULE_DEFAULT',
            `空位 ${id} 的答案规则缺失或未知，已按 ${ruleKind} 处理`,
            `${path}.blanks[${i}].rule`,
            { questionId: question.id },
          );
        }
        const rawValue = b.value;
        const value =
          typeof rawValue === 'number'
            ? String(rawValue)
            : typeof rawValue === 'string'
              ? rawValue
              : null;
        if (value === null) {
          issues.error('ANSWER_BLANK_VALUE', '空位答案缺少 value', `${path}.blanks[${i}].value`, {
            questionId: question.id,
          });
          return null;
        }
        const spec = byId.get(id);
        if (spec && ruleKind !== 'text' && spec.kind === 'text') {
          spec.kind = ruleKind;
        }
        blanks.push({
          id,
          rule: ruleKind,
          value,
          tolerance: asNumber(b.tolerance) ?? undefined,
          unit: asString(b.unit) ?? undefined,
          alternatives: asArray(b.alternatives).map((v) => String(v)),
          caseSensitive: b.caseSensitive === true,
        });
      }
      return { rule: 'blanks', blanks };
    }
    case 'ordering': {
      const values = asArray(raw.values).map((v) => String(v));
      const expected = question.interaction.items ?? [];
      if (values.length !== expected.length || expected.length === 0) {
        issues.error('ANSWER_ORDERING_LENGTH', '排序答案与待排序项数量不一致', `${path}.values`, {
          questionId: question.id,
        });
        return null;
      }
      const set = new Set(expected);
      for (const v of values) {
        if (!set.has(v)) {
          issues.error('ANSWER_ORDERING_ITEM', `排序答案包含未知项：${v}`, `${path}.values`, {
            questionId: question.id,
          });
          return null;
        }
      }
      return { rule: 'ordering', values };
    }
    case 'matching': {
      const pairs = asArray(raw.pairs)
        .filter(isRecord)
        .map((p) => ({ left: String(p.left ?? ''), right: String(p.right ?? '') }));
      if (pairs.length === 0) {
        issues.error('ANSWER_MATCHING_EMPTY', '匹配答案不能为空', `${path}.pairs`, {
          questionId: question.id,
        });
        return null;
      }
      return { rule: 'matching', pairs };
    }
    case 'manual':
      return { rule: 'manual' };
    default:
      issues.error('ANSWER_RULE_UNKNOWN', `未知答案规则：${String(rule)}`, path);
      return null;
  }
}

export function validateDpqb(
  raw: unknown,
  overrides: Partial<DpqbLimits> = {},
): ValidatedBank {
  const limits: DpqbLimits = { ...DEFAULT_LIMITS, ...overrides };
  const issues = new Issues();
  const empty: ValidatedBank = {
    document: {
      bank: {
        id: 'invalid',
        title: '无效题库',
        stage: 'custom',
        grade: 0,
        term: 'first',
        subject: 'mixed',
        tags: [],
        source: 'imported',
        verificationStatus: 'unverified',
        questionCount: 0,
        revision: 1,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
      questions: [],
      answerKeys: [],
      explanations: [],
      rubrics: [],
      knowledgePoints: [],
      assets: [],
      policies: defaultPolicies(),
    },
    acceptedQuestionIds: [],
    rejectedQuestionIds: [],
    issues: [],
  };

  scanSafety(raw, '$', 0, issues, limits);
  if (issues.errors().length > 0) {
    return { ...empty, issues: issues.list, rejectedQuestionIds: [] };
  }
  if (!isRecord(raw)) {
    issues.error('ROOT_INVALID', 'DPQB 顶层必须为 JSON 对象', '$');
    return { ...empty, issues: issues.list };
  }
  const format = asString(raw.format);
  if (format !== 'DPQB') {
    issues.error('FORMAT_INVALID', 'format 必须为 "DPQB"', '$.format');
    return { ...empty, issues: issues.list };
  }
  const schemaVersion = asString(raw.schemaVersion);
  if (!schemaVersion) {
    issues.error('SCHEMA_VERSION_MISSING', '缺少 schemaVersion', '$.schemaVersion');
    return { ...empty, issues: issues.list };
  }
  const major = Number(schemaVersion.split('.')[0]);
  if (!Number.isFinite(major)) {
    issues.error('SCHEMA_VERSION_INVALID', `schemaVersion 非法：${schemaVersion}`, '$.schemaVersion');
    return { ...empty, issues: issues.list };
  }
  if (major !== 3) {
    issues.error(
      'SCHEMA_VERSION_UNSUPPORTED',
      major < 3
        ? `版本 ${schemaVersion} 需先迁移到 3.0（请使用迁移器或重新生成）`
        : `不支持的主版本 ${major}，当前仅支持 3.x`,
      '$.schemaVersion',
      { suggestion: '使用 DPQB 3.0 重新生成，或通过服务端迁移工具转换' } as Partial<Issue>,
    );
    return { ...empty, issues: issues.list };
  }

  const manifest = raw.manifest;
  if (!isRecord(manifest)) {
    issues.error('MANIFEST_MISSING', '缺少 manifest', '$.manifest');
    return { ...empty, issues: issues.list };
  }
  const packageId = asString(manifest.packageId);
  if (!packageId || !ID_PATTERN.test(packageId)) {
    issues.error('PACKAGE_ID_INVALID', 'manifest.packageId 缺失或非法', '$.manifest.packageId');
  }
  const manifestSource = asString(manifest.source);
  const verificationStatus = (asString(manifest.verificationStatus) ??
    'unverified') as VerificationStatus;
  if (!VERIFICATION.includes(verificationStatus)) {
    issues.error(
      'VERIFICATION_INVALID',
      'manifest.verificationStatus 非法',
      '$.manifest.verificationStatus',
    );
  }

  const bankRaw = raw.bank;
  if (!isRecord(bankRaw)) {
    issues.error('BANK_MISSING', '缺少 bank', '$.bank');
    return { ...empty, issues: issues.list };
  }
  const bankId = asString(bankRaw.id);
  const bankTitle = asString(bankRaw.title);
  if (!bankId || !ID_PATTERN.test(bankId)) {
    issues.error('BANK_ID_INVALID', 'bank.id 缺失或非法', '$.bank.id');
  }
  if (!bankTitle) {
    issues.error('BANK_TITLE_MISSING', 'bank.title 不能为空', '$.bank.title');
  }
  const stage = (asString(bankRaw.stage) ?? 'custom') as Stage;
  if (!STAGES.includes(stage)) {
    issues.error('BANK_STAGE_INVALID', `未知学段：${String(bankRaw.stage)}`, '$.bank.stage');
  }
  const grade = asNumber(bankRaw.grade);
  if (grade === null || !Number.isInteger(grade) || grade < 0 || grade > 12) {
    issues.error('BANK_GRADE_INVALID', 'bank.grade 需为 0-12 的整数', '$.bank.grade');
  }
  const term = (asString(bankRaw.term) ?? 'first') as Term;
  if (!TERMS.includes(term)) {
    issues.error('BANK_TERM_INVALID', 'bank.term 需为 first 或 second', '$.bank.term');
  }
  const subject = asString(bankRaw.subject);
  if (!subject) {
    issues.error('BANK_SUBJECT_MISSING', 'bank.subject 不能为空', '$.bank.subject');
  }

  // policies 强制安全规则
  const rawPolicies = isRecord(raw.policies) ? raw.policies : {};
  if (rawPolicies.showAnswerBeforeSubmit === true) {
    issues.warning(
      'POLICY_OVERRIDDEN',
      '导入配置试图交卷前显示答案，已按平台规则强制关闭',
      '$.policies.showAnswerBeforeSubmit',
    );
  }
  if (rawPolicies.showAnalysisBeforeSubmit === true) {
    issues.warning(
      'POLICY_OVERRIDDEN',
      '导入配置试图交卷前显示解析，已按平台规则强制关闭',
      '$.policies.showAnalysisBeforeSubmit',
    );
  }
  if (rawPolicies.gradingMode && rawPolicies.gradingMode !== 'final_submit') {
    issues.warning(
      'POLICY_OVERRIDDEN',
      '仅支持最终交卷批改，已强制为 final_submit',
      '$.policies.gradingMode',
    );
  }
  const policies: BankPolicies = {
    mode: rawPolicies.mode === 'exam' ? 'exam' : 'practice',
    gradingMode: 'final_submit',
    shuffleQuestions: rawPolicies.shuffleQuestions === true,
    shuffleOptions: rawPolicies.shuffleOptions !== false,
    showAnswerBeforeSubmit: false,
    showAnalysisBeforeSubmit: false,
  };

  // —— 资源 ——
  const rawAssets = asArray(raw.assets);
  if (rawAssets.length > limits.maxAssets) {
    issues.error('ASSETS_TOO_MANY', `资源数量超过上限 ${limits.maxAssets}`, '$.assets');
    return { ...empty, issues: issues.list };
  }
  const assetMap = new Map<string, Asset>();
  let totalAssetBytes = 0;
  for (let i = 0; i < rawAssets.length; i++) {
    const path = `$.assets[${i}]`;
    const item = rawAssets[i];
    if (isRecord(item) && assetMap.has(String(item.id))) {
      issues.error('ASSET_DUPLICATE_ID', `资源 ID 重复：${String(item.id)}`, `${path}.id`);
      continue;
    }
    const result = validateAsset(item, path, limits, issues);
    if (result.error || !result.asset) {
      issues.error('ASSET_INVALID', result.error ?? '资源无效', path);
      continue;
    }
    if (result.asset.type === 'image' || result.asset.type === 'audio') {
      totalAssetBytes += result.asset.byteLength ?? 0;
    }
    assetMap.set(result.asset.id, result.asset);
  }
  if (totalAssetBytes > limits.maxTotalAssetBytes) {
    issues.error(
      'ASSETS_TOTAL_SIZE',
      `资源总体积超过上限 ${limits.maxTotalAssetBytes} 字节`,
      '$.assets',
    );
    return { ...empty, issues: issues.list };
  }

  // —— 知识点 ——
  const kpMap = new Map<string, KnowledgePoint>();
  for (let i = 0; i < asArray(raw.knowledgePoints).length; i++) {
    const item = raw.knowledgePoints ? (raw.knowledgePoints as unknown[])[i] : null;
    const path = `$.knowledgePoints[${i}]`;
    if (!isRecord(item)) {
      issues.error('KP_INVALID', '知识点必须为对象', path);
      continue;
    }
    const id = asString(item.id);
    const name = asString(item.name);
    if (!id || !ID_PATTERN.test(id) || !name) {
      issues.error('KP_ID_INVALID', '知识点 id/name 非法', path);
      continue;
    }
    if (kpMap.has(id)) {
      issues.error('KP_DUPLICATE', `知识点 ID 重复：${id}`, `${path}.id`);
      continue;
    }
    kpMap.set(id, {
      id,
      name,
      subject: asString(item.subject) ?? undefined,
      stage: asString(item.stage) as Stage | undefined,
      grade: asNumber(item.grade) ?? undefined,
      prerequisiteIds: asArray(item.prerequisiteIds).map((v) => String(v)),
    });
  }

  // —— 材料 ——
  const rawMaterials = asArray(raw.materials);
  const materials: Material[] = [];
  const materialIds = new Set<string>();
  for (let i = 0; i < rawMaterials.length; i++) {
    const item = rawMaterials[i];
    const path = `$.materials[${i}]`;
    if (!isRecord(item)) {
      issues.error('MATERIAL_INVALID', '材料必须为对象', path);
      continue;
    }
    const id = asString(item.id);
    if (!id || !ID_PATTERN.test(id)) {
      issues.error('MATERIAL_ID_INVALID', '材料 ID 非法', `${path}.id`);
      continue;
    }
    if (materialIds.has(id)) {
      issues.error('MATERIAL_DUPLICATE', `材料 ID 重复：${id}`, `${path}.id`);
      continue;
    }
    const content: ContentBlock[] = [];
    let materialOk = true;
    for (let j = 0; j < asArray(item.content).length; j++) {
      const block = validateBlock(asArray(item.content)[j], `${path}.content[${j}]`, {
        assetMap,
        materialIds,
        issues,
        limits,
      });
      if (!block) {
        materialOk = false;
        issues.error('MATERIAL_BLOCK_INVALID', '材料内容块无效，相关题目将被隔离', `${path}.content[${j}]`);
        continue;
      }
      content.push(block);
    }
    if (content.length === 0) materialOk = false;
    if (!materialOk) continue;
    materialIds.add(id);
    materials.push({
      id,
      title: asString(item.title) ?? undefined,
      content,
      questionIds: asArray(item.questionIds).map((v) => String(v)),
      visibility: asString(item.visibility) as Material['visibility'] | undefined,
    });
  }

  // —— 题目 ——
  const rawQuestions = asArray(raw.questions);
  if (rawQuestions.length === 0) {
    issues.error('QUESTIONS_EMPTY', '题库没有题目', '$.questions');
    return { ...empty, issues: issues.list };
  }
  if (rawQuestions.length > limits.maxQuestions) {
    issues.error('QUESTIONS_TOO_MANY', `题目数量超过上限 ${limits.maxQuestions}`, '$.questions');
    return { ...empty, issues: issues.list };
  }

  const rawAnswerKeys = asArray(raw.answerKeys);
  const answerByQuestion = new Map<string, AnswerKey>();
  for (let i = 0; i < rawAnswerKeys.length; i++) {
    const item = rawAnswerKeys[i];
    const path = `$.answerKeys[${i}]`;
    if (!isRecord(item)) {
      issues.error('ANSWER_KEY_INVALID', '答案键必须为对象', path);
      continue;
    }
    const questionId = asString(item.questionId);
    if (!questionId) {
      issues.error('ANSWER_KEY_QID', '答案键缺少 questionId', `${path}.questionId`);
      continue;
    }
    if (answerByQuestion.has(questionId)) {
      issues.error('ANSWER_KEY_DUPLICATE', `题目 ${questionId} 存在重复答案键`, `${path}.questionId`);
      continue;
    }
    answerByQuestion.set(questionId, {
      questionId,
      revision: asNumber(item.revision) ?? 1,
      answer: { rule: 'manual' },
    });
    // 规则在题目上下文中校验
    (answerByQuestion.get(questionId) as AnswerKey & { __raw?: unknown }).__raw = item;
  }

  const rawExplanations = asArray(raw.explanations);
  const explanationMap = new Map<string, Record<string, unknown>>();
  for (let i = 0; i < rawExplanations.length; i++) {
    const item = rawExplanations[i];
    if (!isRecord(item)) {
      issues.error('EXPLANATION_INVALID', '解析必须为对象', `$.explanations[${i}]`);
      continue;
    }
    const qid = asString(item.questionId);
    if (!qid) {
      issues.error('EXPLANATION_QID', '解析缺少 questionId', `$.explanations[${i}].questionId`);
      continue;
    }
    explanationMap.set(qid, item);
  }

  const rawRubrics = asArray(raw.rubrics);
  const rubricMap = new Map<string, Record<string, unknown>>();
  for (let i = 0; i < rawRubrics.length; i++) {
    const item = rawRubrics[i];
    if (!isRecord(item)) {
      issues.error('RUBRIC_INVALID', '评分细则必须为对象', `$.rubrics[${i}]`);
      continue;
    }
    const qid = asString(item.questionId);
    if (!qid) {
      issues.error('RUBRIC_QID', '评分细则缺少 questionId', `$.rubrics[${i}].questionId`);
      continue;
    }
    rubricMap.set(qid, item);
  }

  const questionIds = new Set<string>();
  const accepted: Question[] = [];
  const acceptedAnswerKeys: AnswerKey[] = [];
  const acceptedExplanations: Explanation[] = [];
  const acceptedRubrics: Rubric[] = [];
  const rejected: string[] = [];
  const usedAssetIds = new Set<string>();
  const usedKpIds = new Set<string>();
  const acceptedIds: string[] = [];

  for (let i = 0; i < rawQuestions.length; i++) {
    const item = rawQuestions[i];
    const path = `$.questions[${i}]`;
    const localIssues = new Issues();
    if (!isRecord(item)) {
      issues.error('QUESTION_INVALID', '题目必须为对象', path);
      continue;
    }
    const id = asString(item.id);
    if (!id || !ID_PATTERN.test(id)) {
      issues.error('QUESTION_ID_INVALID', '题目 ID 缺失或非法', `${path}.id`);
      continue;
    }
    if (questionIds.has(id)) {
      issues.error('QUESTION_DUPLICATE', `题目 ID 重复：${id}`, `${path}.id`, { questionId: id });
      rejected.push(id);
      continue;
    }
    questionIds.add(id);

    const type = asString(item.type) as QuestionType | null;
    if (!type || !QUESTION_TYPES.includes(type)) {
      localIssues.error('QUESTION_TYPE_INVALID', `不支持的题型：${String(item.type)}`, `${path}.type`);
    }
    const difficulty = asNumber(item.difficulty);
    if (difficulty === null || difficulty < 1 || difficulty > 5 || !Number.isInteger(difficulty)) {
      localIssues.error('QUESTION_DIFFICULTY', '难度必须为 1-5 的整数', `${path}.difficulty`);
    }
    const score = asNumber(item.score);
    if (score === null || score <= 0 || score > 1000) {
      localIssues.error('QUESTION_SCORE', '分值必须为 0-1000 之间的正数', `${path}.score`);
    }
    const subjectValue = asString(item.subject) ?? subject ?? '';
    if (!subjectValue) {
      localIssues.error('QUESTION_SUBJECT', '题目缺少 subject', `${path}.subject`);
    }

    const content: ContentBlock[] = [];
    const rawContent = asArray(item.content);
    if (rawContent.length === 0 || rawContent.length > limits.maxContentBlocks) {
      localIssues.error(
        'QUESTION_CONTENT',
        `题目内容块数量需在 1-${limits.maxContentBlocks} 之间`,
        `${path}.content`,
      );
    } else {
      for (let j = 0; j < rawContent.length; j++) {
        const block = validateBlock(rawContent[j], `${path}.content[${j}]`, {
          assetMap,
          materialIds,
          issues: localIssues,
          limits,
        });
        if (block) {
          content.push(block);
          if (block.assetId) usedAssetIds.add(block.assetId);
        }
      }
    }

    const interaction = type
      ? normalizeInteraction(item.interaction, type, `${path}.interaction`, localIssues, limits)
      : null;

    const kpIds = asArray(item.knowledgePointIds).map((v) => String(v));
    for (const kpId of kpIds) {
      if (!kpMap.has(kpId)) {
        localIssues.error('KNOWLEDGE_POINT_NOT_FOUND', `知识点不存在：${kpId}`, `${path}.knowledgePointIds`);
      }
    }

    const materialId = asString(item.materialId);
    if (materialId && !materialIds.has(materialId)) {
      localIssues.error('MATERIAL_NOT_FOUND', `题目引用的材料不存在：${materialId}`, `${path}.materialId`);
    }

    const parentId = asString(item.parentId);
    if (parentId && parentId === id) {
      localIssues.error('QUESTION_PARENT_SELF', '题目不能以自身为父题', `${path}.parentId`);
    }

    let question: Question | null = null;
    let answerKey: AnswerKey | null = null;
    if (localIssues.errors().length === 0 && type && interaction) {
      question = {
        id,
        revision: asNumber(item.revision) ?? 1,
        subject: subjectValue,
        type,
        difficulty: (difficulty ?? 1) as Difficulty,
        score: score ?? 1,
        knowledgePointIds: kpIds,
        content,
        interaction,
        speech: normalizeSpeech(item.speech, `${path}.speech`, localIssues),
        materialId: materialId ?? undefined,
        parentId: parentId ?? undefined,
        source: asString(item.source) ?? manifestSource ?? 'ai_generated',
        verificationStatus: (asString(item.verificationStatus) as VerificationStatus) ?? verificationStatus,
        tags: asArray(item.tags).map((v) => String(v)),
        extensions: isRecord(item.extensions) ? item.extensions : undefined,
      };

      const rawKey = answerByQuestion.get(id) as (AnswerKey & { __raw?: unknown }) | undefined;
      if (!rawKey || !rawKey.__raw) {
        localIssues.error('ANSWER_KEY_MISSING', '缺少答案键，无法自动批改', `${path}.id`, {
          questionId: id,
          suggestion:
            '请确认题目包含 answer/correctAnswer/正确答案 等字段，或 answerKeys[].questionId 与题目 ID 一致；答案还可能被写在 interaction/analysis 中。',
        } as Partial<Issue>);
      } else {
        const rawRule = (rawKey.__raw as Record<string, unknown>).answer;
        const rule = validateAnswerRule(rawRule, question, `$.answerKeys[${id}].answer`, localIssues);
        const revision = asNumber((rawKey.__raw as Record<string, unknown>).revision) ?? question.revision;
        if (revision !== question.revision) {
          localIssues.warning(
            'ANSWER_KEY_REVISION',
            '答案键 revision 与题目 revision 不一致，已采用题目版本',
            `$.answerKeys[${id}].revision`,
          );
        }
        if (rule) {
          answerKey = { questionId: id, revision: question.revision, answer: rule };
        }
      }

      // 主观题要求评分细则（警告）
      if (type === 'short_answer' || type === 'essay') {
        const rubric = rubricMap.get(id);
        if (!rubric) {
          localIssues.warning('RUBRIC_MISSING', '主观题缺少评分细则，家长需人工评分', `$.rubrics`);
        } else {
          const items = asArray(rubric.items)
            .filter(isRecord)
            .map((r) => ({
              id: String(r.id ?? ''),
              label: String(r.label ?? ''),
              points: asNumber(r.points) ?? 0,
            }));
          const fullScore = asNumber(rubric.fullScore) ?? score ?? 0;
          if (items.reduce((sum, r) => sum + r.points, 0) > fullScore + 0.001) {
            localIssues.warning(
              'RUBRIC_POINTS_EXCEED',
              '评分项总分超过题目满分',
              `$.rubrics[${id}]`,
            );
          }
          acceptedRubrics.push({
            questionId: id,
            revision: question.revision,
            fullScore,
            items,
            referenceAnswer: asString(rubric.referenceAnswer) ?? undefined,
            partialRule: asString(rubric.partialRule) ?? undefined,
          });
        }
      }

      if (answerKey) {
        const explanation = explanationMap.get(id);
        if (explanation) {
          const summary = asString(explanation.summary);
          if (!summary) {
            localIssues.warning('EXPLANATION_EMPTY', '解析摘要为空', `$.explanations[${id}]`);
          }
          acceptedExplanations.push({
            questionId: id,
            revision: question.revision,
            summary: summary ?? '',
            steps: asArray(explanation.steps).map((v) => String(v)),
            commonMistakes: asArray(explanation.commonMistakes).map((v) => String(v)),
            speech: normalizeSpeech(explanation.speech, `$.explanations[${id}].speech`, localIssues),
          });
        } else {
          localIssues.warning('EXPLANATION_MISSING', '缺少解析，交卷后无法展示思路', `$.explanations`);
        }
      }
    }

    if (localIssues.errors().length > 0) {
      rejected.push(id);
      issues.list.push(...localIssues.list);
      continue;
    }
    if (!question || !answerKey) {
      rejected.push(id);
      continue;
    }
    accepted.push(question);
    acceptedAnswerKeys.push(answerKey);
    acceptedIds.push(id);
    kpIds.forEach((kpId) => usedKpIds.add(kpId));
    issues.list.push(...localIssues.list);
  }

  if (accepted.length === 0) {
    issues.error('NO_VALID_QUESTION', '没有通过校验的题目', '$.questions');
  }

  const now = Date.now();
  const bank: QuestionBank = {
    id: bankId ?? `bank_invalid_${now}`,
    title: bankTitle ?? '未命名题库',
    stage,
    grade: grade ?? 0,
    term,
    subject: subject ?? 'mixed',
    tags: asArray(bankRaw.tags).map((v) => String(v)),
    source: mapSource(manifestSource),
    verificationStatus,
    questionCount: accepted.length,
    revision: asNumber(manifest.revision) ?? 1,
    createdAt: now,
    updatedAt: now,
    description: asString(bankRaw.description) ?? undefined,
  };

  const knownTopLevel = new Set([
    'format', 'schemaVersion', 'manifest', 'bank', 'curriculum', 'generation',
    'sections', 'materials', 'assets', 'questions', 'answerKeys', 'explanations',
    'rubrics', 'knowledgePoints', 'policies', 'extensions', 'pages',
  ]);
  const unknownTopLevel: Record<string, unknown> = {};
  for (const key of Object.keys(raw)) {
    if (!knownTopLevel.has(key)) unknownTopLevel[key] = raw[key];
  }
  const extensions: Record<string, unknown> = {
    ...(isRecord(raw.extensions) ? raw.extensions : {}),
  };
  if (Object.keys(unknownTopLevel).length > 0) {
    extensions._unknownTopLevel = unknownTopLevel;
  }
  if (isRecord(raw.curriculum)) extensions.curriculum = raw.curriculum;
  if (isRecord(raw.generation)) extensions.generation = raw.generation;
  if (Array.isArray(raw.sections)) extensions.sections = raw.sections;

  const document: BankDocument = {
    bank,
    questions: accepted,
    answerKeys: acceptedAnswerKeys,
    explanations: acceptedExplanations,
    rubrics: acceptedRubrics.filter((r) => acceptedIds.includes(r.questionId)),
    knowledgePoints: Array.from(kpMap.values()).filter((kp) => usedKpIds.has(kp.id)),
    assets: Array.from(assetMap.values()).filter((asset) => usedAssetIds.has(asset.id)),
    policies,
    materials,
    pages: validatePages(raw.pages, assetMap, issues),
    extensions,
  };

  return {
    document,
    acceptedQuestionIds: acceptedIds,
    rejectedQuestionIds: rejected,
    issues: issues.list,
  };
}

/** 图片试卷页面协议：保留合法页面与区域，坐标必须归一化。 */
function validatePages(
  raw: unknown,
  assetMap: Map<string, Asset>,
  issues: Issues,
): PaperPage[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) {
    issues.error('PAGES_INVALID', 'pages 必须为数组', '$.pages');
    return [];
  }
  const pages: PaperPage[] = [];
  raw.forEach((item, index) => {
    const path = `$.pages[${index}]`;
    if (!isRecord(item)) {
      issues.error('PAGE_INVALID', '页面必须为对象', path);
      return;
    }
    const pageId = asString(item.pageId);
    const assetId = asString(item.assetId);
    const rotation = asNumber(item.rotation);
    if (!pageId || !assetId || !assetMap.has(assetId)) {
      issues.error('PAGE_REFERENCE', '页面缺少 pageId 或引用了不存在的 assetId', path);
      return;
    }
    if (rotation !== 0 && rotation !== 90 && rotation !== 180 && rotation !== 270) {
      issues.error('PAGE_ROTATION', 'rotation 必须为 0/90/180/270', `${path}.rotation`);
      return;
    }
    const regions: PaperPage['regions'] = [];
    const rawRegions = asArray(item.regions);
    rawRegions.forEach((region, ri) => {
      const rpath = `${path}.regions[${ri}]`;
      if (!isRecord(region)) {
        issues.error('REGION_INVALID', '区域必须为对象', rpath);
        return;
      }
      const id = asString(region.id);
      const type = asString(region.type);
      if (!id || !['answer', 'mask', 'crop'].includes(type ?? '')) {
        issues.error('REGION_TYPE', '区域 id/type 非法', rpath);
        return;
      }
      const rect = region.rect;
      if (!isRecord(rect)) {
        issues.error('REGION_RECT', '缺少归一化 rect', `${rpath}.rect`);
        return;
      }
      const x = asNumber(rect.x);
      const y = asNumber(rect.y);
      const width = asNumber(rect.width);
      const height = asNumber(rect.height);
      if (
        x === null || y === null || width === null || height === null ||
        x < 0 || y < 0 || width <= 0 || height <= 0 ||
        x + width > 1.0001 || y + height > 1.0001
      ) {
        issues.error('REGION_BOUNDS', '区域坐标必须为 0-1 归一化且不越界', `${rpath}.rect`);
        return;
      }
      regions.push({
        id,
        questionId: asString(region.questionId) ?? undefined,
        type: type as 'answer' | 'mask' | 'crop',
        rect: { x, y, width, height },
        answerKeyId: asString(region.answerKeyId) ?? undefined,
      });
    });
    pages.push({
      pageId,
      assetId,
      rotation: rotation as 0 | 90 | 180 | 270,
      regions,
    });
  });
  return pages;
}

function normalizeSpeech(
  raw: unknown,
  path: string,
  issues: Issues,
): Question['speech'] {
  if (raw === undefined || raw === null) return undefined;
  if (!isRecord(raw)) {
    issues.error('SPEECH_INVALID', 'speech 必须为对象', path);
    return undefined;
  }
  const language = asString(raw.language);
  const text = asString(raw.text);
  if (!language || !text) {
    issues.error('SPEECH_INVALID', 'speech 需要 language 与 text', path);
    return undefined;
  }
  const repeat = asNumber(raw.repeat);
  const rate = asNumber(raw.rate);
  return {
    language,
    text,
    readOptions: raw.readOptions === true,
    repeat: repeat !== null && repeat >= 1 && repeat <= 5 ? Math.floor(repeat) : undefined,
    rate: rate !== null && rate >= 0.5 && rate <= 2 ? rate : undefined,
    voice: ['female', 'male', 'child'].includes(String(raw.voice))
      ? (raw.voice as 'female' | 'male' | 'child')
      : undefined,
  };
}

function mapSource(source: string | null): QuestionBank['source'] {
  switch (source) {
    case 'ai_generated':
      return 'ai_generated';
    case 'builtin':
      return 'builtin';
    case 'user_created':
      return 'user_created';
    case 'generated':
      return 'generated';
    default:
      return 'imported';
  }
}

export function defaultPolicies(): BankPolicies {
  return {
    mode: 'practice',
    gradingMode: 'final_submit',
    shuffleQuestions: false,
    shuffleOptions: true,
    showAnswerBeforeSubmit: false,
    showAnalysisBeforeSubmit: false,
  };
}

export { QUESTION_TYPES, BLOCK_TYPES, DIAGRAM_TYPES };