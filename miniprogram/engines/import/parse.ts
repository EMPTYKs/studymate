/**
 * 导入解析：识别 DPQB JSON / JSONL / 标准文本，并生成待校验的 DPQB 结构。
 * 只做结构转换，不执行任何外部代码。
 */
import type { Stage, Term } from '../../core/domain/types';
import { fnv1a32 } from '../../core/utils/hash';
import { inferAnswerRuleFromValue } from './answer-infer';
import { extractLooseDpqb, looksLikeEmbeddedJson } from './json-extract';

export interface ImportIssueDraft {
  level: 'error' | 'warning';
  code: string;
  message: string;
  path: string;
  suggestion?: string;
}

export interface ParseContext {
  subject: string;
  stage: Stage;
  grade: number;
  term: Term;
  title?: string;
}

export interface ParseOutcome {
  raw?: Record<string, unknown>;
  format: 'dpqb_json' | 'legacy_json' | 'jsonl' | 'standard_text' | 'mixed_json' | 'unknown';
  notes: string[];
  errors: ImportIssueDraft[];
}

type RawObject = Record<string, unknown>;

function isRecord(value: unknown): value is RawObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function detectImportFormat(text: string): ParseOutcome['format'] {
  const trimmed = text.trim().replace(/^﻿/, '');
  if (!trimmed) return 'unknown';
  if (/^```/.test(trimmed)) return 'mixed_json';
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (isRecord(parsed)) {
        if (parsed.format === 'DPQB') return 'dpqb_json';
        const version = String(parsed.schemaVersion ?? '');
        if (version.startsWith('2.')) return 'legacy_json';
        return 'dpqb_json';
      }
      return 'jsonl';
    } catch {
      const lines = trimmed.split(/\r?\n/).filter((l) => l.trim());
      if (lines.length > 1) {
        let allJson = true;
        for (const line of lines) {
          try {
            JSON.parse(line);
          } catch {
            allJson = false;
            break;
          }
        }
        if (allJson) return 'jsonl';
      }
      return 'mixed_json';
    }
  }
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) return 'mixed_json';
    } catch {
      // 可能是 JSONL
    }
    if (looksLikeEmbeddedJson(trimmed)) return 'mixed_json';
    return 'jsonl';
  }
  if (looksLikeEmbeddedJson(trimmed)) return 'mixed_json';
  // 多行独立 JSON
  const lines = trimmed.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length > 1) {
    let jsonLines = 0;
    for (const line of lines.slice(0, 5)) {
      try {
        JSON.parse(line);
        jsonLines++;
      } catch {
        break;
      }
    }
    if (jsonLines >= 2 && jsonLines === Math.min(5, lines.length)) return 'jsonl';
  }
  return /^\s*\d+\s*[.、．)）]/.test(trimmed) || trimmed.includes('答案') ? 'standard_text' : 'unknown';
}

/** 从夹杂说明文字 / Markdown / 脏 JSON 的文本中提取题库。 */
function tryLooseJson(text: string, context: ParseContext): ParseOutcome | null {
  const loose = extractLooseDpqb(text, {
    subject: context.subject,
    stage: context.stage,
    grade: context.grade,
    term: context.term,
    title: context.title,
  });
  if (!loose.raw) return null;
  return {
    raw: loose.raw,
    format: 'mixed_json',
    notes: loose.notes,
    errors: loose.warnings.map((message) => ({
      level: 'warning',
      code: 'LOOSE_JSON_REPAIRED',
      message,
      path: '$',
      suggestion: '已自动修复或补全结构，请在预览中确认题目与答案。',
    })),
  };
}

export function parseImportText(text: string, context: ParseContext): ParseOutcome {
  const format = detectImportFormat(text);
  const clean = text.replace(/^﻿/, '');
  try {
    if (format === 'mixed_json') {
      const loose = tryLooseJson(clean, context);
      if (loose) return loose;
      return {
        format,
        notes: [],
        errors: [
          {
            level: 'error',
            code: 'LOOSE_JSON_NOT_FOUND',
            message: '在文本中找到了 JSON 痕迹，但无法解析为题库。',
            path: '$',
            suggestion:
              '请确认 AI 返回的是完整的 JSON（可带说明文字或 Markdown 代码块）；如被截断，请让 AI 继续输出剩余内容。',
          },
        ],
      };
    }
    if (format === 'dpqb_json' || format === 'legacy_json') {
      let parsed: unknown;
      try {
        parsed = JSON.parse(clean);
      } catch {
        const loose = tryLooseJson(clean, context);
        if (loose) return loose;
        throw new Error('JSON 不完整或包含非法字符');
      }
      if (!isRecord(parsed)) {
        return {
          format,
          notes: [],
          errors: [{ level: 'error', code: 'PARSE_ROOT', message: 'JSON 顶层必须是对象', path: '$' }],
        };
      }
      const version = String(parsed.schemaVersion ?? '');
      if (format === 'legacy_json' || version.startsWith('2.')) {
        const migrated = migrateDpqb2(parsed);
        if (!migrated.raw) {
          return {
            format,
            notes: migrated.notes,
            errors: [
              {
                level: 'error',
                code: 'MIGRATION_FAILED',
                message: '无法识别旧版结构，请使用 DPQB 3.0 重新导出',
                path: '$',
                suggestion: '先确认文件为 DPQB 2.x 且包含 questions 数组',
              },
            ],
          };
        }
        return { raw: migrated.raw, format, notes: migrated.notes, errors: [] };
      }
      if (parsed.format !== 'DPQB') {
        // 可能是包装对象、缺少 format 的题库、或字符串中嵌套 JSON
        const loose = tryLooseJson(clean, context);
        if (loose) return loose;
      } else {
        // 标准 DPQB 但缺少答案键 / manifest / bank 时，尝试宽松适配补全
        const hasAnswerKeys = Array.isArray(parsed.answerKeys) && parsed.answerKeys.length > 0;
        const hasInlineAnswers =
          Array.isArray(parsed.questions) &&
          parsed.questions.some(
            (q) =>
              isRecord(q) &&
              (q.answer !== undefined ||
                q.correctAnswer !== undefined ||
                q.answerKey !== undefined ||
                q['答案'] !== undefined),
          );
        const hasAnswersField =
          isRecord(parsed.answers) || Array.isArray(parsed.answers);
        if (
          (!hasAnswerKeys && (hasInlineAnswers || hasAnswersField)) ||
          !isRecord(parsed.manifest) ||
          !isRecord(parsed.bank)
        ) {
          const loose = tryLooseJson(clean, context);
          if (loose) return loose;
        }
      }
      return { raw: parsed, format, notes: [], errors: [] };
    }
    if (format === 'jsonl') {
      const outcome = parseJsonl(clean, context);
      if (outcome.raw) return outcome;
      return tryLooseJson(clean, context) ?? outcome;
    }
    if (format === 'standard_text') {
      const outcome = parseStandardText(clean, context);
      if (outcome.raw) return outcome;
      return tryLooseJson(clean, context) ?? outcome;
    }
    const loose = tryLooseJson(clean, context);
    if (loose) return loose;
    return {
      format: 'unknown',
      notes: [],
      errors: [
        {
          level: 'error',
          code: 'FORMAT_UNKNOWN',
          message:
            '无法识别文件格式。支持 DPQB JSON、JSONL、带「答案：」的标准文本，以及夹杂说明文字的 AI JSON 回复。',
          path: '$',
          suggestion: '检查是否为 UTF-8 文本；或让 AI 只输出完整 JSON 后重试',
        },
      ],
    };
  } catch (err) {
    const loose = tryLooseJson(clean, context);
    if (loose) return loose;
    return {
      format,
      notes: [],
      errors: [
        {
          level: 'error',
          code: 'PARSE_ERROR',
          message: `解析失败：${err instanceof Error ? err.message : String(err)}`,
          path: '$',
          suggestion: '检查 JSON 是否完整、是否存在多余逗号、注释或被截断',
        },
      ],
    };
  }
}

// —— JSONL ——

function parseJsonl(text: string, context: ParseContext): ParseOutcome {
  const lines = text.split(/\r?\n/);
  const questions: unknown[] = [];
  const answerKeys: unknown[] = [];
  const explanations: unknown[] = [];
  const materials: unknown[] = [];
  const knowledgePoints: unknown[] = [];
  const assets: unknown[] = [];
  let header: RawObject | null = null;
  const errors: ImportIssueDraft[] = [];
  const notes: string[] = [];

  let index = 0;
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('//') || line.startsWith('#')) continue;
    index++;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      errors.push({
        level: 'error',
        code: 'JSONL_LINE_INVALID',
        message: `第 ${index} 行不是合法 JSON`,
        path: `$.lines[${index}]`,
        suggestion: '每行必须是独立 JSON 对象，行内不能有换行',
      });
      continue;
    }
    if (Array.isArray(parsed)) {
      parsed.forEach((item) => questions.push(item));
      continue;
    }
    if (!isRecord(parsed)) continue;
    if (parsed.format === 'DPQB' || (parsed.manifest && parsed.bank)) {
      if (Array.isArray(parsed.questions)) {
        parsed.questions.forEach((q) => questions.push(q));
        if (Array.isArray(parsed.answerKeys)) parsed.answerKeys.forEach((a) => answerKeys.push(a));
        if (Array.isArray(parsed.explanations)) parsed.explanations.forEach((e) => explanations.push(e));
        if (Array.isArray(parsed.assets)) parsed.assets.forEach((a) => assets.push(a));
        if (Array.isArray(parsed.materials)) parsed.materials.forEach((m) => materials.push(m));
      }
      if (Array.isArray(parsed.knowledgePoints)) {
        parsed.knowledgePoints.forEach((k) => knowledgePoints.push(k));
      }
      if (!header) {
        header = parsed;
      } else if (header.bank && parsed.bank) {
        errors.push({
          level: 'error',
          code: 'JSONL_MULTIPLE_HEADERS',
          message: `第 ${index} 行出现重复的题库头`,
          path: `$.lines[${index}]`,
        });
      }
      continue;
    }
    // 常见包装：{ question, answerKey, explanation }
    if (isRecord(parsed.question)) {
      questions.push(parsed.question);
      if (isRecord(parsed.answerKey)) answerKeys.push(parsed.answerKey);
      if (isRecord(parsed.explanation)) explanations.push(parsed.explanation);
      if (Array.isArray(parsed.knowledgePoints)) parsed.knowledgePoints.forEach((k) => knowledgePoints.push(k));
      if (Array.isArray(parsed.assets)) parsed.assets.forEach((a) => assets.push(a));
      continue;
    }
    if (isRecord(parsed.answerKey) && parsed.questionId) {
      answerKeys.push(parsed.answerKey);
      continue;
    }
    if (isRecord(parsed.explanation) && parsed.questionId) {
      explanations.push(parsed.explanation);
      continue;
    }
    if (typeof parsed.id === 'string' && typeof parsed.type === 'string') {
      questions.push(parsed);
      const inlineAnswer = parsed.answer ?? parsed.correctAnswer;
      if (inlineAnswer !== undefined && !isRecord(inlineAnswer)) {
        answerKeys.push({
          questionId: parsed.id,
          revision: parsed.revision ?? 1,
          answer: inferAnswerRuleFromValue(inlineAnswer, parsed.type as string),
        });
        notes.push(`题目 ${parsed.id} 的内联答案已转换为答案键`);
      }
      if (typeof parsed.explanation === 'string') {
        explanations.push({
          questionId: parsed.id,
          revision: parsed.revision ?? 1,
          summary: parsed.explanation,
        });
      }
      continue;
    }
    errors.push({
      level: 'warning',
      code: 'JSONL_LINE_UNRECOGNIZED',
      message: `第 ${index} 行不是可识别的题目记录，已跳过`,
      path: `$.lines[${index}]`,
    });
  }

  if (questions.length === 0) {
    errors.push({
      level: 'error',
      code: 'JSONL_EMPTY',
      message: 'JSONL 中没有题目',
      path: '$',
    });
    return { format: 'jsonl', notes, errors };
  }
  if (!header || !header.bank) {
    errors.push({
      level: 'error',
      code: 'JSONL_HEADER_MISSING',
      message: 'JSONL 缺少题库头（第一行需包含 manifest 与 bank）',
      path: '$',
      suggestion: '在首行加入 {"format":"DPQB","schemaVersion":"3.0.0","manifest":{...},"bank":{...}}',
    });
    return { format: 'jsonl', notes, errors };
  }

  const manifest = isRecord(header.manifest) ? header.manifest : {};
  const bank = isRecord(header.bank) ? header.bank : {};
  const raw: RawObject = {
    format: 'DPQB',
    schemaVersion: header.schemaVersion ?? '3.0.0',
    manifest: {
      packageId: manifest.packageId ?? `pkg_jsonl_${fnv1a32(text.slice(0, 4000))}`,
      revision: manifest.revision ?? 1,
      source: manifest.source ?? 'ai_generated',
      language: manifest.language ?? 'zh-CN',
      verificationStatus: manifest.verificationStatus ?? 'unverified',
    },
    bank: {
      ...bank,
      id: bank.id ?? `bank_jsonl_${fnv1a32(text.slice(0, 4000))}`,
      title: bank.title ?? context.title ?? 'JSONL 导入题库',
      stage: bank.stage ?? context.stage,
      grade: bank.grade ?? context.grade,
      term: bank.term ?? context.term,
      subject: bank.subject ?? context.subject,
      tags: bank.tags ?? [],
    },
    knowledgePoints,
    assets,
    materials,
    questions,
    answerKeys,
    explanations,
    rubrics: [],
    policies: header.policies ?? {},
  };
  return { format: 'jsonl', raw, notes, errors };
}

// —— 旧版迁移（2.x）——

export interface MigrationResult {
  raw?: RawObject;
  notes: string[];
}

/**
 * 尽力迁移 DPQB 2.x：仅识别常见结构（questions 数组、内联 answer、字符串 content）。
 * 无法识别时返回空结果，由调用方提示用户重新导出，不虚构兼容性。
 */
export function migrateDpqb2(input: RawObject): MigrationResult {
  const notes: string[] = [];
  const version = String(input.schemaVersion ?? '');
  if (!version.startsWith('2.')) return { notes: ['非 2.x 版本，跳过迁移'] };
  const rawQuestions = Array.isArray(input.questions)
    ? input.questions
    : isRecord(input.bank) && Array.isArray(input.bank.questions)
      ? (input.bank.questions as unknown[])
      : null;
  if (!rawQuestions || rawQuestions.length === 0) {
    return { notes: ['未找到 questions 数组，无法迁移'] };
  }
  notes.push('已从 DPQB 2.x 迁移到 3.0 结构的兼容子集，请务必预览确认。');

  const questionIds = new Set<string>();
  const questions: RawObject[] = [];
  const answerKeys: RawObject[] = [];
  const explanations: RawObject[] = [];
  const knowledgePointMap = new Map<string, string>();

  const inputBank = isRecord(input.bank) ? input.bank : {};
  const inputManifest = isRecord(input.manifest) ? input.manifest : {};
  const subject = typeof inputBank.subject === 'string' ? inputBank.subject : 'mixed';
  const stage = typeof inputBank.stage === 'string' ? inputBank.stage : 'custom';
  const grade = typeof inputBank.grade === 'number' ? inputBank.grade : 0;
  const term = typeof inputBank.term === 'string' ? inputBank.term : 'first';

  rawQuestions.forEach((item, index) => {
    if (!isRecord(item)) return;
    const id = String(item.id ?? `q_migrated_${index + 1}`);
    if (questionIds.has(id)) return;
    questionIds.add(id);
    const declaredType = String(item.type ?? item.questionType ?? 'single_choice');
    const type = normalizeLegacyType(declaredType, item);
    let content = item.content ?? item.stem ?? item.question;
    if (typeof content === 'string') {
      content = [{ type: 'text', value: content }];
    }
    if (!Array.isArray(content) || content.length === 0) {
      content = [{ type: 'text', value: String(item.title ?? item.stem ?? '') }];
    }
    let interaction = isRecord(item.interaction) ? item.interaction : null;
    if (!interaction) {
      const options = Array.isArray(item.options) ? item.options : [];
      interaction = {
        type,
        options: options.map((opt, i) => {
          if (isRecord(opt)) {
            return { id: String(opt.id ?? opt.key ?? String.fromCharCode(65 + i)), text: String(opt.text ?? opt.value ?? '') };
          }
          return { id: String.fromCharCode(65 + i), text: String(opt) };
        }),
      };
      if (type === 'fill_blank') {
        interaction = { type, blanks: [{ id: 'b1', kind: 'text' }] };
      }
      notes.push(`题目 ${id} 缺少 interaction，已按答案结构重建`);
    }
    const rawKps: string[] = Array.isArray(item.knowledgePoints)
      ? (item.knowledgePoints as unknown[]).map(String)
      : Array.isArray(item.knowledgePointIds)
        ? (item.knowledgePointIds as unknown[]).map(String)
        : [];
    rawKps.forEach((name) => {
      if (!knowledgePointMap.has(name)) {
        knowledgePointMap.set(name, `kp_migrated_${knowledgePointMap.size + 1}`);
      }
    });

    questions.push({
      id,
      revision: typeof item.revision === 'number' ? item.revision : 1,
      subject: typeof item.subject === 'string' ? item.subject : subject,
      type,
      difficulty: typeof item.difficulty === 'number' ? item.difficulty : 2,
      score: typeof item.score === 'number' ? item.score : 5,
      knowledgePointIds: rawKps.map((name) => knowledgePointMap.get(name) ?? name),
      content,
      interaction,
      verificationStatus: 'unverified',
      source: 'imported',
    });

    const inlineAnswer = item.answer ?? item.correctAnswer ?? item.correct_answer;
    const answerIndex = Array.isArray(input.answerKeys)
      ? (input.answerKeys as unknown[]).find((a) => isRecord(a) && a.questionId === id)
      : null;
    if (isRecord(answerIndex)) {
      answerKeys.push(answerIndex);
    } else if (inlineAnswer !== undefined) {
      answerKeys.push({
        questionId: id,
        revision: typeof item.revision === 'number' ? item.revision : 1,
        answer: inferAnswerRuleFromValue(inlineAnswer, type),
      });
    }
    const explanation =
      typeof item.explanation === 'string'
        ? item.explanation
        : typeof item.analysis === 'string'
          ? item.analysis
          : null;
    if (explanation) {
      explanations.push({
        questionId: id,
        revision: typeof item.revision === 'number' ? item.revision : 1,
        summary: explanation,
      });
    }
  });

  if (questions.length === 0) return { notes: ['迁移后没有有效题目'] };

  const raw: RawObject = {
    format: 'DPQB',
    schemaVersion: '3.0.0',
    manifest: {
      packageId:
        typeof inputManifest.packageId === 'string'
          ? inputManifest.packageId
          : `pkg_migrated_${fnv1a32(JSON.stringify(input).slice(0, 4000))}`,
      revision: typeof inputManifest.revision === 'number' ? inputManifest.revision : 1,
      source: 'imported',
      language: 'zh-CN',
      verificationStatus: 'unverified',
    },
    bank: {
      id: typeof inputBank.id === 'string' ? inputBank.id : `bank_migrated_${fnv1a32(JSON.stringify(input).slice(0, 4000))}`,
      title: typeof inputBank.title === 'string' ? inputBank.title : '迁移题库',
      stage,
      grade,
      term,
      subject,
      tags: Array.isArray(inputBank.tags) ? inputBank.tags : ['迁移'],
    },
    knowledgePoints: Array.from(knowledgePointMap.entries()).map(([name, id]) => ({
      id,
      name,
      subject,
    })),
    assets: [],
    materials: [],
    questions,
    answerKeys,
    explanations,
    rubrics: [],
    policies: {},
  };
  return { raw, notes };
}

function normalizeLegacyType(type: string, item: RawObject): string {
  const map: Record<string, string> = {
    choice: 'single_choice',
    single: 'single_choice',
    multiple: 'multiple_choice',
    judge: 'true_false',
    boolean: 'true_false',
    fill: 'fill_blank',
    blank: 'fill_blank',
    numeric: 'number_input',
    number: 'number_input',
    fraction: 'fraction_input',
    sort: 'ordering',
    match: 'matching',
    short: 'short_answer',
    essay: 'essay',
  };
  if (map[type]) return map[type];
  if (type === 'choice' && Array.isArray(item.options)) return 'single_choice';
  return type;
}

// —— 标准文本 ——

interface TextQuestionDraft {
  index: number;
  title?: string;
  lines: string[];
  options: Array<{ id: string; text: string }>;
  answer?: string;
  explanation?: string;
  knowledgePoints: string[];
  score?: number;
  typeHint?: string;
}

const FIELD_PATTERN = /^(答案|正确答案|参考答案|解析|答案解析|知识点|分值|分数|题型|材料)\s*[:：]\s*(.*)$/;
const QUESTION_PATTERN = /^\s*(?:第\s*)?(\d+)\s*(?:题)?\s*[.、．)）]\s*(.*)$/;
const OPTION_PATTERN = /^\s*[(（]?\s*([A-Ha-h])\s*[.、．)）]\s*(.+)$/;
const TITLE_PATTERN = /^\s*#\s*(.+)$/;

export function parseStandardText(text: string, context: ParseContext): ParseOutcome {
  const notes: string[] = [];
  const errors: ImportIssueDraft[] = [];
  const drafts: TextQuestionDraft[] = [];
  let current: TextQuestionDraft | null = null;
  let field: 'stem' | 'explanation' | null = 'stem';
  let title: string | undefined;

  const pushCurrent = (): void => {
    if (current && current.lines.join('').trim()) drafts.push(current);
    current = null;
  };

  const lines = text.split(/\r?\n/);
  const hasNumberedQuestion = lines.some((line) => QUESTION_PATTERN.test(line.trim()));
  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    let line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith('```')) continue;
    // 兼容 AI 常用的 Markdown 粗体与列表符号
    line = line
      .replace(/^\*\*(.+?)\*\*$/, '$1')
      .replace(/^__(.+?)__$/, '$1')
      .replace(
        /^[-*]\s+(?=(?:\d+\s*[.、．)）])|(?:[A-Ha-h]\s*[.、．)）])|(?:答案|解析|知识点|分值|题型|材料))/,
        '',
      )
      .trim();
    if (!line || line === '---') continue;
    if (line.startsWith('#') && !current) {
      const titleMatch = line.match(TITLE_PATTERN);
      if (titleMatch) {
        const value = titleMatch[1].trim();
        const kv = value.match(/^(题库|标题|名称)\s*[:：]\s*(.+)$/);
        if (kv) title = kv[2].trim();
        else if (!title && !value.includes(':') && !value.includes('：')) title = value;
        continue;
      }
    }
    if (line.startsWith('//')) continue;
    const questionMatch = line.match(QUESTION_PATTERN);
    if (questionMatch) {
      pushCurrent();
      current = {
        index: Number(questionMatch[1]),
        lines: questionMatch[2] ? [questionMatch[2]] : [],
        options: [],
        knowledgePoints: [],
      };
      field = 'stem';
      continue;
    }
    if (!current) {
      if (hasNumberedQuestion) continue;
      // 无题号的短文本按单题处理
      current = { index: 1, lines: [line], options: [], knowledgePoints: [] };
      field = 'stem';
      continue;
    }
    const fieldMatch = line.match(FIELD_PATTERN);
    if (fieldMatch) {
      const key = fieldMatch[1];
      const value = fieldMatch[2].trim();
      if (key === '答案' || key === '正确答案' || key === '参考答案') {
        current.answer = value;
        // 答案后的无标签文字按解析处理，避免把 AI 的说明混进答案
        field = 'explanation';
      } else if (key === '解析' || key === '答案解析') {
        current.explanation = value;
        field = 'explanation';
      } else if (key === '知识点') {
        current.knowledgePoints = value
          .split(/[、,，;；|｜]/)
          .map((s) => s.trim())
          .filter(Boolean);
      } else if (key === '分值' || key === '分数') {
        const num = Number(value);
        if (Number.isFinite(num) && num > 0) current.score = num;
      } else if (key === '题型') {
        current.typeHint = value;
      } else if (key === '材料') {
        current.lines.unshift(value);
      }
      continue;
    }
    const optionMatch = line.match(OPTION_PATTERN);
    if (optionMatch && field === 'stem') {
      current.options.push({
        id: optionMatch[1].toUpperCase(),
        text: optionMatch[2].trim(),
      });
      continue;
    }
    const closingProse =
      /^(希望|以上|如需|如果需要|需要更多|祝你|祝学习|这些题目|本题|注\s*[:：]|注意\s*[:：])/.test(line);
    if (field === 'explanation' && closingProse) {
      continue;
    }
    if (field === 'explanation') {
      current.explanation = `${current.explanation ?? ''} ${line}`.trim();
    } else {
      current.lines.push(line);
    }
  }
  pushCurrent();

  if (drafts.length === 0) {
    return {
      format: 'standard_text',
      notes,
      errors: [
        {
          level: 'error',
          code: 'TEXT_NO_QUESTION',
          message: '未解析到题目，请检查题号格式（如 1. / 1、/ 1））。',
          path: '$',
        },
      ],
    };
  }

  const kpNames = new Set<string>();
  drafts.forEach((d) => d.knowledgePoints.forEach((k) => kpNames.add(k)));
  const kpMap = new Map<string, string>();
  Array.from(kpNames).forEach((name, index) => kpMap.set(name, `kp_text_${index + 1}`));

  const questions: RawObject[] = [];
  const answerKeys: RawObject[] = [];
  const explanations: RawObject[] = [];
  let skipped = 0;

  drafts.forEach((draft) => {
    const stem = draft.lines.join('\n').trim();
    if (!stem) {
      skipped++;
      return;
    }
    const id = `q_text_${draft.index}_${questions.length + 1}`;
    let type = 'fill_blank';
    const hint = draft.typeHint ?? '';
    if (hint.includes('判断')) type = 'true_false';
    else if (hint.includes('多选')) type = 'multiple_choice';
    else if (hint.includes('单选') || hint.includes('选择')) type = 'single_choice';
    else if (hint.includes('分数')) type = 'fraction_input';
    else if (hint.includes('数字') || hint.includes('计算') || hint.includes('口算')) type = 'number_input';
    else if (hint.includes('填空')) type = 'fill_blank';
    else if (draft.options.length > 0) {
      type =
        draft.answer && splitChoiceAnswer(draft.answer).length > 1
          ? 'multiple_choice'
          : 'single_choice';
    } else if (draft.answer) {
      const a = draft.answer.trim();
      if (/^(对|错|正确|错误|√|×|T|F|true|false)$/i.test(a)) type = 'true_false';
      else if (/^[+-]?\d+(\.\d+)?$/.test(a)) type = 'number_input';
      else if (/^[+-]?\d+\s*\/\s*\d+$/.test(a)) type = 'fraction_input';
      else type = 'fill_blank';
    }

    let content: RawObject[];
    if (draft.options.length > 0) {
      content = [
        { type: 'text', value: stem },
        ...draft.options.map((opt) => ({ type: 'text', value: `${opt.id}. ${opt.text}` })),
      ];
    } else {
      content = [{ type: 'text', value: stem }];
    }

    const interaction: RawObject = { type };
    if (type === 'single_choice' || type === 'multiple_choice') {
      if (draft.options.length < 2) {
        errors.push({
          level: 'warning',
          code: 'TEXT_OPTION_MISSING',
          message: `第 ${draft.index} 题缺少可解析的选项，已跳过`,
          path: `$.questions[${draft.index}]`,
        });
        skipped++;
        return;
      }
      interaction.options = draft.options;
    }
    if (type === 'fill_blank') {
      const blankCount = splitBlankAnswers(draft.answer ?? '').length;
      interaction.blanks = Array.from({ length: Math.max(1, blankCount) }, (_, i) => ({
        id: `b${i + 1}`,
        kind: 'text',
      }));
    }
    if (type === 'number_input') interaction.keyboard = 'number';
    if (type === 'fraction_input') interaction.keyboard = 'fraction';

    questions.push({
      id,
      revision: 1,
      subject: context.subject,
      type,
      difficulty: 2,
      score: draft.score ?? 5,
      knowledgePointIds: draft.knowledgePoints.map((k) => kpMap.get(k) ?? k),
      content,
      interaction,
      source: 'imported',
      verificationStatus: 'unverified',
    });

    if (!draft.answer || !draft.answer.trim()) {
      errors.push({
        level: 'warning',
        code: 'TEXT_ANSWER_MISSING',
        message: `第 ${draft.index} 题缺少答案，已跳过（避免导入无法批改的题）`,
        path: `$.questions[${draft.index}]`,
        suggestion: '补充「答案：」行后重新导入',
      });
      questions.pop();
      skipped++;
      return;
    }

    const answerRule = buildTextAnswerRule(type, draft.answer);
    if (!answerRule) {
      errors.push({
        level: 'warning',
        code: 'TEXT_ANSWER_UNRECOGNIZED',
        message: `第 ${draft.index} 题答案无法解析，已跳过`,
        path: `$.questions[${draft.index}]`,
      });
      questions.pop();
      skipped++;
      return;
    }
    answerKeys.push({ questionId: id, revision: 1, answer: answerRule });
    if (draft.explanation) {
      explanations.push({
        questionId: id,
        revision: 1,
        summary: draft.explanation,
      });
    }
  });

  if (questions.length === 0) {
    return {
      format: 'standard_text',
      notes,
      errors: [
        ...errors,
        {
          level: 'error',
          code: 'TEXT_NO_VALID_QUESTION',
          message: '没有可导入的有效题目',
          path: '$',
        },
      ],
    };
  }

  notes.push(`共识别 ${drafts.length} 题，有效 ${questions.length} 题，跳过 ${skipped} 题。`);
  const hash = fnv1a32(text.slice(0, 4000));
  const raw: RawObject = {
    format: 'DPQB',
    schemaVersion: '3.0.0',
    manifest: {
      packageId: `pkg_text_${hash}`,
      revision: 1,
      source: 'user_created',
      language: 'zh-CN',
      verificationStatus: 'unverified',
    },
    bank: {
      id: `bank_text_${hash}`,
      title: context.title ?? title ?? '文本导入题库',
      stage: context.stage,
      grade: context.grade,
      term: context.term,
      subject: context.subject,
      tags: ['文本导入'],
    },
    knowledgePoints: Array.from(kpMap.entries()).map(([name, id]) => ({
      id,
      name,
      subject: context.subject,
    })),
    assets: [],
    materials: [],
    questions,
    answerKeys,
    explanations,
    rubrics: [],
    policies: {
      mode: 'practice',
      gradingMode: 'final_submit',
      showAnswerBeforeSubmit: false,
      showAnalysisBeforeSubmit: false,
    },
  };
  return { format: 'standard_text', raw, notes, errors };
}

function splitChoiceAnswer(answer: string): string[] {
  const cleaned = answer.toUpperCase().replace(/[^A-H]/g, '');
  return cleaned.split('').filter(Boolean);
}

function splitBlankAnswers(answer: string): string[] {
  return answer
    .split(/[|｜]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function buildTextAnswerRule(type: string, answer: string): RawObject | null {
  if (type === 'single_choice' || type === 'multiple_choice') {
    const values = splitChoiceAnswer(answer);
    if (values.length === 0) return null;
    return { rule: 'choice', values };
  }
  if (type === 'true_false') {
    const a = answer.trim();
    if (/^(对|正确|√|T|true|是)$/i.test(a)) return { rule: 'boolean', value: true };
    if (/^(错|错误|×|F|false|否)$/i.test(a)) return { rule: 'boolean', value: false };
    return null;
  }
  if (type === 'number_input') {
    const value = answer.trim();
    if (!/^[+-]?\d+(\.\d+)?$/.test(value)) return null;
    return { rule: 'number', value, tolerance: 0 };
  }
  if (type === 'fraction_input') {
    const match = answer.trim().match(/^([+-]?\d+)\s*\/\s*(\d+)$/);
    if (!match) return null;
    return { rule: 'fraction', numerator: Number(match[1]), denominator: Number(match[2]) };
  }
  if (type === 'fill_blank') {
    const parts = splitBlankAnswers(answer);
    const values = parts.length ? parts : [answer.trim()];
    return {
      rule: 'blanks',
      blanks: values.map((value, i) => ({
        id: `b${i + 1}`,
        rule: 'text',
        value,
        alternatives: [],
      })),
    };
  }
  return null;
}