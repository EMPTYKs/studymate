import { describe, expect, it } from 'vitest';
import { validateDpqb, DEFAULT_LIMITS } from '../miniprogram/engines/import/dpqb';
import { parseImportText, detectImportFormat } from '../miniprogram/engines/import/parse';

const MINI_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lA1cHQAAAABJRU5ErkJggg==';

function baseDoc(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    format: 'DPQB',
    schemaVersion: '3.0.0',
    manifest: { packageId: 'pkg_demo', revision: 1, source: 'ai_generated', language: 'zh-CN', verificationStatus: 'unverified' },
    bank: { id: 'bank_demo', title: '测试题库', stage: 'primary', grade: 3, term: 'first', subject: 'math', tags: ['测试'] },
    curriculum: { schoolSystem: '6-3', edition: 'custom', scopeVerified: false },
    assets: [],
    materials: [],
    questions: [
      {
        id: 'q1',
        revision: 1,
        subject: 'math',
        type: 'number_input',
        difficulty: 2,
        score: 5,
        knowledgePointIds: ['k1'],
        content: [{ type: 'text', value: '3 + 5 = ?' }],
        interaction: { type: 'number_input', keyboard: 'number' },
        speech: { language: 'zh-CN', text: '三加五等于多少？' },
      },
    ],
    answerKeys: [{ questionId: 'q1', revision: 1, answer: { rule: 'number', value: '8', tolerance: 0 } }],
    explanations: [{ questionId: 'q1', revision: 1, summary: '3+5=8', steps: ['3+5=8'] }],
    rubrics: [],
    knowledgePoints: [{ id: 'k1', name: '20以内加法' }],
    policies: { mode: 'practice', gradingMode: 'final_submit', showAnswerBeforeSubmit: false, showAnalysisBeforeSubmit: false },
    extensions: {},
    ...overrides,
  };
}

function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

describe('DPQB 校验：合法文档', () => {
  it('通过校验并生成题库文档', () => {
    const result = validateDpqb(baseDoc());
    expect(result.acceptedQuestionIds).toEqual(['q1']);
    expect(result.rejectedQuestionIds).toEqual([]);
    expect(result.document.questions).toHaveLength(1);
    expect(result.document.answerKeys).toHaveLength(1);
    expect(result.document.explanations).toHaveLength(1);
    expect(result.document.knowledgePoints).toHaveLength(1);
    expect(result.document.bank.questionCount).toBe(1);
    expect(result.document.policies.showAnswerBeforeSubmit).toBe(false);
  });

  it('强制关闭交卷前显示答案并给出警告', () => {
    const doc = baseDoc({
      policies: {
        mode: 'practice',
        gradingMode: 'final_submit',
        showAnswerBeforeSubmit: true,
        showAnalysisBeforeSubmit: true,
      },
    });
    const result = validateDpqb(doc);
    expect(result.document.policies.showAnswerBeforeSubmit).toBe(false);
    expect(result.document.policies.showAnalysisBeforeSubmit).toBe(false);
    expect(result.issues.some((i) => i.code === 'POLICY_OVERRIDDEN')).toBe(true);
  });

  it('接受参数化图形资产并解析引用', () => {
    const doc = baseDoc({
      assets: [
        {
          id: 'd1',
          type: 'diagram',
          diagramType: 'rectangle',
          parameters: { width: 8, height: 5, unit: 'cm', showLabels: true },
          visibility: 'question',
        },
      ],
      questions: [
        {
          id: 'q1',
          revision: 1,
          subject: 'math',
          type: 'number_input',
          difficulty: 2,
          score: 5,
          knowledgePointIds: ['k1'],
          content: [
            { type: 'text', value: '求长方形周长。' },
            { type: 'diagram', assetId: 'd1' },
          ],
          interaction: { type: 'number_input', unit: 'cm' },
        },
      ],
      answerKeys: [{ questionId: 'q1', revision: 1, answer: { rule: 'number', value: '26', unit: 'cm' } }],
    });
    const result = validateDpqb(doc);
    expect(result.rejectedQuestionIds).toEqual([]);
    expect(result.document.assets).toHaveLength(1);
    expect(result.document.assets[0].type).toBe('diagram');
  });

  it('校验真实 Base64 图片并通过尺寸检查', () => {
    const doc = baseDoc({
      assets: [
        {
          id: 'img1',
          type: 'image',
          mimeType: 'image/png',
          encoding: 'base64',
          data: MINI_PNG,
          visibility: 'question',
          alt: '一像素图',
        },
      ],
      questions: [
        {
          id: 'q1',
          revision: 1,
          subject: 'math',
          type: 'single_choice',
          difficulty: 1,
          score: 5,
          knowledgePointIds: ['k1'],
          content: [
            { type: 'text', value: '看图选择' },
            { type: 'image', assetId: 'img1' },
          ],
          interaction: {
            type: 'single_choice',
            options: [
              { id: 'A', text: '甲' },
              { id: 'B', text: '乙' },
            ],
          },
        },
      ],
      answerKeys: [{ questionId: 'q1', revision: 1, answer: { rule: 'choice', values: ['A'] } }],
    });
    const result = validateDpqb(doc);
    expect(result.rejectedQuestionIds).toEqual([]);
    const asset = result.document.assets[0];
    expect(asset.type).toBe('image');
    if (asset.type === 'image') {
      expect(asset.byteLength).toBeGreaterThan(0);
      expect(asset.sha256).toHaveLength(64);
      if (asset.width) {
        expect(asset.width).toBe(1);
        expect(asset.height).toBe(1);
      }
    }
  });

  it('保留图片试卷页面协议', () => {
    const doc = baseDoc({
      assets: [
        {
          id: 'img1',
          type: 'image',
          mimeType: 'image/png',
          encoding: 'base64',
          data: MINI_PNG,
          visibility: 'question',
        },
      ],
      questions: [
        {
          id: 'q1',
          revision: 1,
          subject: 'math',
          type: 'number_input',
          difficulty: 1,
          score: 5,
          knowledgePointIds: ['k1'],
          content: [{ type: 'image', assetId: 'img1' }],
          interaction: { type: 'number_input' },
        },
      ],
      answerKeys: [{ questionId: 'q1', revision: 1, answer: { rule: 'number', value: '1' } }],
      pages: [
        {
          pageId: 'p1',
          assetId: 'img1',
          rotation: 0,
          regions: [
            {
              id: 'r1',
              questionId: 'q1',
              type: 'answer',
              rect: { x: 0.1, y: 0.2, width: 0.4, height: 0.1 },
            },
          ],
        },
      ],
    });
    const result = validateDpqb(doc);
    expect(result.acceptedQuestionIds).toEqual(['q1']);
    expect(result.document.pages).toHaveLength(1);
    expect(result.document.pages?.[0].regions[0].rect).toEqual({
      x: 0.1,
      y: 0.2,
      width: 0.4,
      height: 0.1,
    });
  });

  it('越界的页面区域被拒绝', () => {
    const doc = baseDoc({
      assets: [
        {
          id: 'img1',
          type: 'image',
          mimeType: 'image/png',
          encoding: 'base64',
          data: MINI_PNG,
          visibility: 'question',
        },
      ],
      pages: [
        {
          pageId: 'p1',
          assetId: 'img1',
          rotation: 0,
          regions: [
            { id: 'r1', type: 'answer', rect: { x: 0.8, y: 0.2, width: 0.5, height: 0.1 } },
          ],
        },
      ],
    });
    const result = validateDpqb(doc);
    expect(result.issues.some((i) => i.code === 'REGION_BOUNDS')).toBe(true);
    expect(result.document.pages?.[0].regions).toHaveLength(0);
  });

  it('保留未知扩展字段但不执行', () => {
    const doc = baseDoc({ extensions: { vendor: { foo: 'bar' } }, unknownTop: 123 });
    const result = validateDpqb(doc);
    expect(result.document.extensions?.vendor).toEqual({ foo: 'bar' });
    expect((result.document.extensions as Record<string, unknown>)._unknownTopLevel).toEqual({ unknownTop: 123 });
  });
});

describe('DPQB 校验：错误隔离', () => {
  it('单题错误不影响其他题导入', () => {
    const doc = baseDoc();
    (doc.questions as unknown[]).push({
      id: 'q2',
      revision: 1,
      subject: 'math',
      type: 'single_choice',
      difficulty: 1,
      score: 5,
      knowledgePointIds: ['missing_kp'],
      content: [{ type: 'text', value: '1+1=?' }],
      interaction: { type: 'single_choice', options: [{ id: 'A', text: '2' }, { id: 'B', text: '3' }] },
    });
    (doc.answerKeys as unknown[]).push({ questionId: 'q2', revision: 1, answer: { rule: 'choice', values: ['A'] } });
    const result = validateDpqb(doc);
    expect(result.acceptedQuestionIds).toEqual(['q1']);
    expect(result.rejectedQuestionIds).toEqual(['q2']);
    expect(result.issues.some((i) => i.code === 'KNOWLEDGE_POINT_NOT_FOUND')).toBe(true);
  });

  it('重复题目 ID 被拒绝并保留第一题', () => {
    const doc = baseDoc();
    const q = deepClone((doc.questions as Record<string, unknown>[])[0]);
    (doc.questions as unknown[]).push(q);
    const result = validateDpqb(doc);
    expect(result.acceptedQuestionIds).toEqual(['q1']);
    expect(result.document.questions).toHaveLength(1);
    expect(result.issues.some((i) => i.code === 'QUESTION_DUPLICATE')).toBe(true);
  });

  it('缺少答案键的题目被隔离', () => {
    const doc = baseDoc();
    doc.answerKeys = [];
    const result = validateDpqb(doc);
    expect(result.acceptedQuestionIds).toEqual([]);
    expect(result.rejectedQuestionIds).toEqual(['q1']);
    expect(result.issues.some((i) => i.code === 'ANSWER_KEY_MISSING')).toBe(true);
  });

  it('答案引用不存在的选项被拒绝', () => {
    const doc = baseDoc({
      questions: [
        {
          id: 'q1',
          revision: 1,
          subject: 'math',
          type: 'single_choice',
          difficulty: 1,
          score: 5,
          knowledgePointIds: ['k1'],
          content: [{ type: 'text', value: '选择题' }],
          interaction: { type: 'single_choice', options: [{ id: 'A', text: '甲' }, { id: 'B', text: '乙' }] },
        },
      ],
      answerKeys: [{ questionId: 'q1', revision: 1, answer: { rule: 'choice', values: ['Z'] } }],
    });
    const result = validateDpqb(doc);
    expect(result.acceptedQuestionIds).toEqual([]);
    expect(result.issues.some((i) => i.code === 'ANSWER_OPTION_INVALID')).toBe(true);
  });

  it('危险键阻断整包', () => {
    // JSON.parse 会保留 "__proto__" 作为自有键，用于模拟恶意输入
    const dangerous = JSON.parse('{"format":"DPQB","__proto__":{"polluted":true}}');
    const result = validateDpqb(dangerous);
    expect(result.acceptedQuestionIds).toEqual([]);
    expect(result.issues.some((i) => i.code === 'UNSAFE_KEY')).toBe(true);
  });

  it('未知主版本被拒绝', () => {
    const result = validateDpqb(baseDoc({ schemaVersion: '4.0.0' }));
    expect(result.issues.some((i) => i.code === 'SCHEMA_VERSION_UNSUPPORTED')).toBe(true);
    const legacy = validateDpqb(baseDoc({ schemaVersion: '2.1.0' }));
    expect(legacy.issues.some((i) => i.code === 'SCHEMA_VERSION_UNSUPPORTED')).toBe(true);
  });

  it('损坏的 Base64 图片被拒绝且相关题隔离', () => {
    const doc = baseDoc({
      assets: [
        {
          id: 'img1',
          type: 'image',
          mimeType: 'image/png',
          encoding: 'base64',
          data: 'not-base64-@@@',
          visibility: 'question',
        },
      ],
      questions: [
        {
          id: 'q1',
          revision: 1,
          subject: 'math',
          type: 'number_input',
          difficulty: 1,
          score: 5,
          knowledgePointIds: ['k1'],
          content: [{ type: 'image', assetId: 'img1' }],
          interaction: { type: 'number_input' },
        },
      ],
      answerKeys: [{ questionId: 'q1', revision: 1, answer: { rule: 'number', value: '1' } }],
    });
    const result = validateDpqb(doc);
    expect(result.acceptedQuestionIds).toEqual([]);
    expect(result.issues.some((i) => i.code === 'ASSET_INVALID' || i.code === 'ASSET_NOT_FOUND')).toBe(true);
  });

  it('远程 URL 图片不被接受', () => {
    const doc = baseDoc({
      assets: [
        {
          id: 'img1',
          type: 'image',
          mimeType: 'image/png',
          encoding: 'base64',
          data: 'https://example.com/a.png',
          visibility: 'question',
        },
      ],
    });
    const result = validateDpqb(doc);
    expect(result.issues.some((i) => i.code === 'ASSET_INVALID')).toBe(true);
  });

  it('超出题数限制阻断整包', () => {
    const doc = baseDoc();
    const result = validateDpqb(doc, { maxQuestions: 0 });
    expect(result.issues.some((i) => i.code === 'QUESTIONS_TOO_MANY')).toBe(true);
  });
});

describe('格式识别与解析', () => {
  it('识别 DPQB JSON', () => {
    expect(detectImportFormat(JSON.stringify(baseDoc()))).toBe('dpqb_json');
  });

  it('识别 JSONL', () => {
    const line1 = JSON.stringify({
      format: 'DPQB',
      schemaVersion: '3.0.0',
      manifest: { packageId: 'pkg_l', revision: 1, source: 'ai_generated' },
      bank: { id: 'bank_l', title: 'J', stage: 'primary', grade: 2, term: 'first', subject: 'math' },
    });
    const line2 = JSON.stringify({ id: 'q1', type: 'number_input', content: [], interaction: {} });
    expect(detectImportFormat(`${line1}\n${line2}`)).toBe('jsonl');
  });

  it('解析 JSONL 到 DPQB 结构', () => {
    const line1 = JSON.stringify({
      format: 'DPQB',
      schemaVersion: '3.0.0',
      manifest: { packageId: 'pkg_l', revision: 1, source: 'ai_generated' },
      bank: { id: 'bank_l', title: 'J', stage: 'primary', grade: 2, term: 'first', subject: 'math' },
    });
    const line2 = JSON.stringify({
      id: 'q1',
      type: 'number_input',
      revision: 1,
      subject: 'math',
      difficulty: 1,
      score: 5,
      knowledgePointIds: [],
      content: [{ type: 'text', value: '1+1=?' }],
      interaction: { type: 'number_input' },
      answer: '2',
    });
    const outcome = parseImportText(`${line1}\n${line2}`, {
      subject: 'math',
      stage: 'primary',
      grade: 2,
      term: 'first',
    });
    expect(outcome.errors).toEqual([]);
    expect(outcome.raw).toBeTruthy();
    expect((outcome.raw?.questions as unknown[])).toHaveLength(1);
    const result = validateDpqb(outcome.raw);
    expect(result.acceptedQuestionIds).toEqual(['q1']);
  });

  it('解析标准文本（选择题 + 填空题）', () => {
    const text = `
# 题库：二年级练习
1. 5 + 6 = ?
A. 10
B. 11
C. 12
答案：B
解析：5+6=11
知识点：20以内加法
分值：5

2. 7 × 8 = （ ）
答案：56
知识点：表内乘法
`;
    const outcome = parseImportText(text, {
      subject: 'math',
      stage: 'primary',
      grade: 2,
      term: 'first',
    });
    expect(outcome.format).toBe('standard_text');
    expect(outcome.errors.filter((e) => e.level === 'error')).toEqual([]);
    const result = validateDpqb(outcome.raw);
    expect(result.acceptedQuestionIds).toHaveLength(2);
    expect(result.document.questions[0].type).toBe('single_choice');
    expect(result.document.questions[1].type).toBe('number_input');
    expect(result.document.knowledgePoints.length).toBe(2);
    expect(result.document.bank.title).toBe('二年级练习');
  });

  it('标准文本缺少答案的题被跳过并提示', () => {
    const text = `1. 1+1=?\n2. 2+2=?\n答案：4`;
    const outcome = parseImportText(text, {
      subject: 'math',
      stage: 'primary',
      grade: 1,
      term: 'first',
    });
    expect(outcome.errors.some((e) => e.code === 'TEXT_ANSWER_MISSING')).toBe(true);
    const result = validateDpqb(outcome.raw);
    expect(result.acceptedQuestionIds).toHaveLength(1);
  });

  it('无法识别的格式给出清晰错误', () => {
    const outcome = parseImportText('随便一段话', {
      subject: 'math',
      stage: 'primary',
      grade: 1,
      term: 'first',
    });
    expect(outcome.errors.some((e) => e.code === 'FORMAT_UNKNOWN')).toBe(true);
  });

  it('DPQB 默认限制值合理', () => {
    expect(DEFAULT_LIMITS.maxQuestions).toBeGreaterThanOrEqual(1000);
    expect(DEFAULT_LIMITS.maxAssetBytes).toBeLessThanOrEqual(1024 * 1024);
  });
});