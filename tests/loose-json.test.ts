import { describe, expect, it } from 'vitest';
import { detectImportFormat, parseImportText } from '../miniprogram/engines/import/parse';
import { extractLooseDpqb, repairLooseJson } from '../miniprogram/engines/import/json-extract';
import { validateDpqb } from '../miniprogram/engines/import/dpqb';

const context = {
  subject: 'math',
  stage: 'primary' as const,
  grade: 2,
  term: 'first' as const,
};

function minimalDpqb(questionCount = 1): Record<string, unknown> {
  const questions = Array.from({ length: questionCount }, (_, i) => ({
    id: `q${i + 1}`,
    revision: 1,
    subject: 'math',
    type: 'number_input',
    difficulty: 1,
    score: 5,
    knowledgePointIds: [],
    content: [{ type: 'text', value: `${i + 1} + ${i + 2} = ?` }],
    interaction: { type: 'number_input' },
  }));
  return {
    format: 'DPQB',
    schemaVersion: '3.0.0',
    manifest: {
      packageId: 'pkg_ai_test',
      revision: 1,
      source: 'ai_generated',
      verificationStatus: 'unverified',
    },
    bank: {
      id: 'bank_ai_test',
      title: 'AI 解析题库',
      stage: 'primary',
      grade: 2,
      term: 'first',
      subject: 'math',
      tags: [],
    },
    questions,
    answerKeys: questions.map((q, i) => ({
      questionId: q.id,
      revision: 1,
      answer: { rule: 'number', value: String(i + 3) },
    })),
    explanations: [],
    rubrics: [],
    knowledgePoints: [],
    policies: {},
  };
}

function parseAndValidate(text: string) {
  const outcome = parseImportText(text, context);
  const result = outcome.raw ? validateDpqb(outcome.raw) : null;
  return { outcome, result };
}

describe('从 AI 回复中识别 JSON', () => {
  it('识别 Markdown 代码块 + 前后说明文字', () => {
    const text = [
      '好的，下面是为二年级生成的练习题：',
      '',
      '```json',
      JSON.stringify(minimalDpqb(2), null, 2),
      '```',
      '',
      '希望这些题目有帮助，如需更多题目请告诉我。',
    ].join('\n');
    expect(detectImportFormat(text)).toBe('mixed_json');
    const { outcome, result } = parseAndValidate(text);
    expect(outcome.errors.filter((e) => e.level === 'error')).toEqual([]);
    expect(outcome.format).toBe('mixed_json');
    expect(outcome.notes.join()).toContain('代码块');
    expect(result?.acceptedQuestionIds).toEqual(['q1', 'q2']);
  });

  it('识别没有代码围栏、夹杂说明文字的直接 JSON', () => {
    const text = `这是配置说明，题库如下：\n${JSON.stringify(minimalDpqb(1))}\n如需调整难度可以告诉我。`;
    const { outcome, result } = parseAndValidate(text);
    expect(outcome.format).toBe('mixed_json');
    expect(result?.acceptedQuestionIds).toEqual(['q1']);
    expect(result?.document.bank.title).toBe('AI 解析题库');
  });

  it('修复单引号、未加引号的键、注释、尾逗号、Python 字面量', () => {
    const dirty = `\`\`\`json
{
  format: 'DPQB',
  schemaVersion: '3.0.0',
  manifest: { packageId: 'pkg_dirty', revision: 1, source: 'ai_generated', verificationStatus: 'unverified' },
  bank: { id: 'bank_dirty', title: '脏格式题库', stage: 'primary', grade: 2, term: 'first', subject: 'math' },
  // 下面是题目
  questions: [
    {
      id: 'q1', revision: 1, subject: 'math', type: 'single_choice', difficulty: 1, score: 5,
      knowledgePointIds: ['k1'],
      content: [{ type: 'text', value: '1 + 1 = ?' }],
      interaction: { type: 'single_choice', options: ['2', '3'] },
      answer: 'A',
    },
  ],
  knowledgePoints: [{ id: 'k1', name: '加法' }],
  policies: { showAnswerBeforeSubmit: True, },
}
\`\`\``;
    const repaired = repairLooseJson(dirty);
    expect(repaired.error).toBeUndefined();
    const parsed = JSON.parse(repaired.text);
    expect(parsed.questions).toHaveLength(1);
    expect(parsed.policies.showAnswerBeforeSubmit).toBe(true);
    expect(repaired.notes.length).toBeGreaterThan(0);

    const { outcome, result } = parseAndValidate(dirty);
    expect(outcome.format).toBe('mixed_json');
    expect(result?.acceptedQuestionIds).toEqual(['q1']);
    expect(result?.document.policies.showAnswerBeforeSubmit).toBe(false);
    expect(result?.document.questions[0].interaction.options?.map((o) => o.id)).toEqual(['A', 'B']);
    const key = result?.document.answerKeys[0];
    expect(key?.answer.rule).toBe('choice');
    if (key?.answer.rule === 'choice') expect(key.answer.values).toEqual(['A']);
  });

  it('识别全角括号、中文引号、全角标点', () => {
    const text = `这是题目：\n｛“format”：“DPQB”，“schemaVersion”：“3.0.0”，
“manifest”：｛“packageId”：“pkg_fw”，“revision”：1，“source”：“ai_generated”，“verificationStatus”：“unverified”｝，
“bank”：｛“id”：“bank_fw”，“title”：“全角题库”，“stage”：“primary”，“grade”：1，“term”：“first”，“subject”：“math”｝，
“questions”：[｛“id”：“q1”，“revision”：1，“subject”：“math”，“type”：“number_input”，“difficulty”：1，“score”：5，“knowledgePointIds”：[]，“content”：[｛“type”：“text”，“value”：“2 + 3 = ？”｝]，“interaction”：｛“type”：“number_input”｝，“answer”：“5”｝]，
“policies”：｛｝
｝`;
    const { outcome, result } = parseAndValidate(text);
    expect(outcome.format).toBe('mixed_json');
    expect(result?.acceptedQuestionIds).toEqual(['q1']);
  });

  it('解包 result/data 等外层对象与字符串化 JSON', () => {
    const nested = JSON.stringify({
      result: {
        questions: [
          {
            question: '3 + 4 = ?',
            answer: 7,
            type: 'number_input',
          },
        ],
      },
    });
    const { outcome, result } = parseAndValidate(`AI 回复如下：${nested}`);
    expect(outcome.errors.filter((e) => e.level === 'error')).toEqual([]);
    expect(result?.acceptedQuestionIds).toHaveLength(1);
    expect(result?.document.bank.title).toBe('AI 识别题库');
  });

  it('识别题目数组，并把答案文本映射到选项 ID', () => {
    const text = `以下是题目数组：
[
  {"question":"哪个是水果？","options":["apple","book"],"answer":"apple"},
  {"question":"2 + 3 = ?","answer":"5","type":"number_input"}
]`;
    const { outcome, result } = parseAndValidate(text);
    expect(outcome.format).toBe('mixed_json');
    expect(result?.acceptedQuestionIds).toHaveLength(2);
    expect(result?.document.answerKeys).toHaveLength(2);
    const first = result?.document.questions[0];
    expect(first?.type).toBe('single_choice');
    const firstKey = result?.document.answerKeys.find((k) => k.questionId === first?.id);
    expect(firstKey?.answer.rule).toBe('choice');
    if (firstKey?.answer.rule === 'choice') expect(firstKey.answer.values).toEqual(['A']);
  });

  it('合并多个独立 JSON 题目对象', () => {
    const text = [
      '{"question":"1 + 1 = ?","answer":"2","type":"number_input"}',
      '{"question":"2 + 2 = ?","answer":"4","type":"number_input"}',
    ].join('\n');
    const { outcome, result } = parseAndValidate(text);
    expect(outcome.errors.filter((e) => e.level === 'error')).toEqual([]);
    expect(result?.acceptedQuestionIds).toHaveLength(2);
    expect(outcome.format).toBe('mixed_json');
  });

  it('缺少答案时不虚构答案，交给校验器隔离', () => {
    const text = JSON.stringify({
      questions: [{ question: '1 + 1 = ?', type: 'number_input' }],
    });
    const { outcome, result } = parseAndValidate(text);
    expect(outcome.errors.filter((e) => e.level === 'error')).toEqual([]);
    expect(result?.acceptedQuestionIds).toEqual([]);
    expect(result?.rejectedQuestionIds).toHaveLength(1);
    expect(result?.issues.some((i) => i.code === 'ANSWER_KEY_MISSING')).toBe(true);
  });

  it('截断 JSON 给出明确错误而不是误导入', () => {
    const text = '{"format":"DPQB","questions":[{"id":"q1","content":[{"type":"text","value":"1+1=?"}]';
    const { outcome, result } = parseAndValidate(text);
    expect(result).toBeNull();
    expect(outcome.errors.some((e) => e.level === 'error')).toBe(true);
    expect(outcome.errors.map((e) => e.suggestion ?? '').join()).toContain('截断');
  });

  it('标准文本夹杂 AI 说明与 Markdown 粗体仍可解析', () => {
    const text = `好的，以下是根据要求生成的题目：

**1. 3 + 4 = ?**
答案：7
解析：3 + 4 = 7

**2. 5 + 5 = ?**
答案：10
希望这些题目对你有帮助。`;
    const { outcome, result } = parseAndValidate(text);
    expect(outcome.format).toBe('standard_text');
    expect(result?.acceptedQuestionIds).toHaveLength(2);
    expect(result?.document.questions.map((q) => q.type)).toEqual(['number_input', 'number_input']);
  });

  it('无 JSON 的普通 AI 文本给出可操作错误', () => {
    const outcome = parseImportText('这是一段没有题目的普通回答。', context);
    expect(outcome.errors.some((e) => e.level === 'error')).toBe(true);
    expect(outcome.errors.map((e) => e.suggestion ?? '').join()).toContain('JSON');
  });

  it('识别中文字段名（题目/选项/答案/解析/知识点）', () => {
    const text = `好的，下面是题目：
{
  "题库": { "名称": "中文键题库", "学科": "数学" },
  "题目": [
    {
      "题干": "3 + 4 = ？",
      "选项": { "A": "6", "B": "7" },
      "答案": "B",
      "解析": "3 + 4 = 7",
      "知识点": ["加法"]
    },
    {
      "题干": "5 + 5 = ？",
      "题型": "填空题",
      "答案": "10"
    }
  ]
}`;
    const { outcome, result } = parseAndValidate(text);
    expect(outcome.format).toBe('mixed_json');
    expect(result?.acceptedQuestionIds).toHaveLength(2);
    expect(result?.document.bank.title).toBe('中文键题库');
    const first = result?.document.questions[0];
    expect(first?.type).toBe('single_choice');
    const firstKey = result?.document.answerKeys.find((k) => k.questionId === first?.id);
    expect(firstKey?.answer.rule).toBe('choice');
    if (firstKey?.answer.rule === 'choice') expect(firstKey.answer.values).toEqual(['B']);
    expect(result?.document.knowledgePoints.some((kp) => kp.name === '加法')).toBe(true);
  });

  it('标准 DPQB 缺少答案键时自动从内联 answer 补全', () => {
    const text = JSON.stringify({
      format: 'DPQB',
      schemaVersion: '3.0.0',
      manifest: {
        packageId: 'pkg_inline_answer',
        revision: 1,
        source: 'ai_generated',
        verificationStatus: 'unverified',
      },
      bank: {
        id: 'bank_inline_answer',
        title: '内联答案题库',
        stage: 'primary',
        grade: 2,
        term: 'first',
        subject: 'math',
      },
      questions: [
        {
          id: 'q1',
          revision: 1,
          subject: 'math',
          type: 'number_input',
          difficulty: 1,
          score: 5,
          knowledgePointIds: [],
          content: [{ type: 'text', value: '2 + 4 = ?' }],
          interaction: { type: 'number_input' },
          answer: '6',
        },
      ],
      knowledgePoints: [],
    });
    const { outcome, result } = parseAndValidate(text);
    expect(outcome.errors.filter((e) => e.level === 'error')).toEqual([]);
    expect(result?.acceptedQuestionIds).toEqual(['q1']);
    expect(result?.document.answerKeys[0].answer.rule).toBe('number');
  });

  it('识别未加引号的中文键名', () => {
    const text = `下面是未加引号的中文 JSON：
{
  题目: [
    { 题干: '1 + 1 = ?', 答案: '2', 题型: '数字题' }
  ]
}`;
    const { outcome, result } = parseAndValidate(text);
    expect(outcome.format).toBe('mixed_json');
    expect(result?.acceptedQuestionIds).toHaveLength(1);
    expect(result?.document.questions[0].type).toBe('number_input');
  });

  it('支持按顺序排列的 answers 数组', () => {
    const text = JSON.stringify({
      questions: [
        { question: '1 + 1 = ?', type: 'number_input' },
        { question: '2 + 2 = ?', type: 'number_input' },
      ],
      answers: ['2', '4'],
    });
    const { result } = parseAndValidate(text);
    expect(result?.acceptedQuestionIds).toHaveLength(2);
    const keys = result?.document.answerKeys.map((k) => (k.answer.rule === 'number' ? k.answer.value : ''));
    expect(keys).toEqual(['2', '4']);
  });

  it('清理每行末尾的续行反斜杠', () => {
    const pretty = JSON.stringify(minimalDpqb(1), null, 2);
    const withContinuations = pretty
      .split('\n')
      .map((line) => line + '\\')
      .join('\n');
    const { outcome, result } = parseAndValidate(withContinuations);
    expect(outcome.errors.filter((e) => e.level === 'error')).toEqual([]);
    expect(outcome.notes.join()).toContain('续行反斜杠');
    expect(result?.acceptedQuestionIds).toEqual(['q1']);
  });

  it('清理 HTML 空白实体与行尾续行反斜杠', () => {
    const pretty = JSON.stringify(minimalDpqb(1), null, 2);
    const messy = pretty
      .split('\n')
      .map((line) => line.replace(/^(\s+)/, (match) => '&#x20;'.repeat(match.length)) + '\\')
      .join('\n');
    const { outcome, result } = parseAndValidate(messy);
    expect(outcome.errors.filter((e) => e.level === 'error')).toEqual([]);
    expect(outcome.notes.join()).toContain('空白字符实体');
    expect(result?.acceptedQuestionIds).toEqual(['q1']);
  });

  it('答案在 interaction 或 correct_option 字段中', () => {
    const text = JSON.stringify({
      questions: [
        {
          id: 'q1',
          type: 'single_choice',
          question: '下面哪个是水果？',
          options: [
            { id: 'A', text: '书' },
            { id: 'B', text: '苹果' },
          ],
          interaction: { answer: 'B' },
          explanation: '苹果是水果。',
        },
        {
          id: 'q2',
          type: 'single_choice',
          question: '下面哪个会飞？',
          options: [
            { id: 'A', text: '鸟' },
            { id: 'B', text: '鱼' },
          ],
          correct_option: 'A',
        },
      ],
    });
    const { result } = parseAndValidate(text);
    expect(result?.acceptedQuestionIds).toEqual(['q1', 'q2']);
    expect(result?.document.answerKeys).toHaveLength(2);
  });

  it('顶层 answers 按序号 1-based / 0-based 映射', () => {
    const base = {
      questions: [
        { question: '1 + 1 = ?', type: 'number_input' },
        { question: '2 + 2 = ?', type: 'number_input' },
      ],
    };
    for (const answers of [{ '1': '2', '2': '4' }, { '0': '2', '1': '4' }]) {
      const { result } = parseAndValidate(JSON.stringify({ ...base, answers }));
      expect(result?.acceptedQuestionIds).toHaveLength(2);
      const values = result?.document.answerKeys.map((k) =>
        k.answer.rule === 'number' ? k.answer.value : '',
      );
      expect(values).toEqual(['2', '4']);
    }
  });

  it('答案在独立的 JSON 片段中也能补全', () => {
    const text = [
      JSON.stringify({
        questions: [
          {
            id: 'q1',
            type: 'single_choice',
            question: '哪个是水果？',
            options: [
              { id: 'A', text: '桌子' },
              { id: 'B', text: '苹果' },
            ],
          },
        ],
      }),
      JSON.stringify({ answers: { q1: 'B' } }),
    ].join('\n');
    const { outcome, result } = parseAndValidate(text);
    expect(result?.acceptedQuestionIds).toEqual(['q1']);
    expect(result?.document.answerKeys[0].answer.rule).toBe('choice');
    if (result?.document.answerKeys[0].answer.rule === 'choice') {
      expect(result.document.answerKeys[0].answer.values).toEqual(['B']);
    }
    expect(outcome.errors.filter((e) => e.level === 'error')).toEqual([]);
  });

  it('answerIndex 可映射到选项 ID', () => {
    const text = JSON.stringify({
      questions: [
        {
          id: 'q1',
          type: 'single_choice',
          question: '哪个是数字 2？',
          options: [
            { id: 'A', text: '1' },
            { id: 'B', text: '2' },
          ],
          answerIndex: 1,
        },
      ],
    });
    const { result } = parseAndValidate(text);
    expect(result?.acceptedQuestionIds).toEqual(['q1']);
    const key = result?.document.answerKeys[0];
    if (key?.answer.rule === 'choice') expect(key.answer.values).toEqual(['B']);
  });

  it('答案写成“正确答案是B”或选项 ID 数组也能识别', () => {
    const text = JSON.stringify({
      questions: [
        {
          id: 'q1',
          type: 'single_choice',
          question: '哪个是水果？',
          options: [
            { id: 'A', text: '桌子' },
            { id: 'B', text: '苹果' },
          ],
          answer: '正确答案是B',
        },
        {
          id: 'q2',
          type: 'multiple_choice',
          question: '哪些是水果？',
          options: [
            { id: 'q2_a', text: '苹果' },
            { id: 'q2_b', text: '香蕉' },
            { id: 'q2_c', text: '桌子' },
          ],
          correctOptionIds: ['q2_a', 'q2_b'],
        },
      ],
    });
    const { result } = parseAndValidate(text);
    expect(result?.acceptedQuestionIds).toEqual(['q1', 'q2']);
    const keys = result?.document.answerKeys;
    const first = keys?.find((k) => k.questionId === 'q1');
    const second = keys?.find((k) => k.questionId === 'q2');
    if (first?.answer.rule === 'choice') expect(first.answer.values).toEqual(['B']);
    if (second?.answer.rule === 'choice') expect(second.answer.values).toEqual(['q2_a', 'q2_b']);
  });

  it('答案只写在解析中时提取明确表述', () => {
    const text = JSON.stringify({
      questions: [
        {
          id: 'q1',
          type: 'single_choice',
          question: '哪个是水果？',
          options: [
            { id: 'A', text: '桌子' },
            { id: 'B', text: '苹果' },
          ],
          explanation: '桌子不是水果，正确答案是B。',
        },
      ],
    });
    const { result } = parseAndValidate(text);
    expect(result?.acceptedQuestionIds).toEqual(['q1']);
    const key = result?.document.answerKeys[0];
    if (key?.answer.rule === 'choice') expect(key.answer.values).toEqual(['B']);
  });

  it('兼容 { question: {...}, answer } 包装对象', () => {
    const text = [
      JSON.stringify({
        question: {
          id: 'w1',
          type: 'single_choice',
          question: '哪个是水果？',
          options: [
            { id: 'A', text: '桌子' },
            { id: 'B', text: '苹果' },
          ],
        },
        answer: 'B',
        explanation: '苹果是水果。',
      }),
      JSON.stringify({
        question: {
          id: 'w2',
          type: 'number_input',
          question: '2 + 3 = ?',
        },
        answer: '5',
      }),
    ].join('\n');
    const { result } = parseAndValidate(text);
    expect(result?.acceptedQuestionIds).toEqual(['w1', 'w2']);
    expect(result?.document.answerKeys).toHaveLength(2);
  });

  it('宽松提取结果包含修复说明', () => {
    const loose = extractLooseDpqb(`说明\n${JSON.stringify(minimalDpqb(1))}`, context);
    expect(loose.raw).toBeTruthy();
    expect(loose.notes.length).toBeGreaterThan(0);
    expect(loose.candidateCount).toBeGreaterThan(0);
  });
});