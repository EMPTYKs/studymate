import { beforeEach, describe, expect, it } from 'vitest';
import { buildPrompt, PROMPT_TASKS } from '../miniprogram/engines/prompt/prompt-builder';
import type { PromptBuildRequest } from '../miniprogram/engines/prompt/prompt-builder';
import { createCustomPromptTask } from '../miniprogram/services/prompt-service';
import { createMemoryStore, AppStore } from '../miniprogram/data/store';

function baseRequest(overrides: Partial<PromptBuildRequest> = {}): PromptBuildRequest {
  return {
    taskType: 'new_questions',
    stage: 'primary',
    stageLabel: '小学',
    gradeLabel: '二年级',
    termLabel: '上册',
    subjectLabel: '数学',
    subjectKey: 'math',
    scope: '20以内加减法',
    count: 10,
    batchIndex: 1,
    totalBatches: 1,
    taskId: 'task_test_1',
    ...overrides,
  };
}

describe('提示词格式硬约束', () => {
  it('JSON 提示词末尾包含可导入契约与自检清单', () => {
    const prompt = buildPrompt(baseRequest()).prompt;
    const contractIndex = prompt.lastIndexOf('【输出格式要求');
    expect(contractIndex).toBeGreaterThan(0);
    expect(contractIndex).toBeGreaterThan(prompt.indexOf('20以内加减法'));
    expect(prompt).toContain('format="DPQB"');
    expect(prompt).toContain('{"rule":"choice","values":["A"]}');
    expect(prompt).toContain('{"rule":"blanks"');
    expect(prompt).toContain('不要使用 "single_choice"');
    expect(prompt).toContain('不能使用 blankId');
    expect(prompt).toContain('kind（text|number|fraction）');
    expect(prompt).toContain('输出前自检');
    expect(prompt.trim().endsWith('宁可减少题量也不要输出缺答案的题。')).toBe(true);
  });

  it('JSONL 提示词使用 JSONL 契约', () => {
    const prompt = buildPrompt(baseRequest({ outputMode: 'jsonl' })).prompt;
    expect(prompt).toContain('第一行输出题库头');
    expect(prompt).toContain('独立合法 JSON');
    expect(prompt).toContain('禁止 single_choice');
    expect(prompt).toContain('输出前自检');
  });

  it('标准文本提示词使用文本契约且不附带 JSON Schema', () => {
    const prompt = buildPrompt(baseRequest({ outputMode: 'text' })).prompt;
    expect(prompt).toContain('按标准文本输出');
    expect(prompt).toContain('答案：');
    expect(prompt).toContain('多空答案使用「|」分隔');
    expect(prompt).not.toContain('"schemaVersion"');
  });

  it('自定义任务类型已注册', () => {
    expect(PROMPT_TASKS.some((t) => t.key === 'custom_prompt')).toBe(true);
  });

  it('报告分析任务使用文本建议契约，不追加题目 Schema', () => {
    const prompt = buildPrompt(
      baseRequest({
        taskType: 'report_analysis',
        outputMode: 'text',
        anonymizedStats: '总题量 20，正确率 80%',
      }),
    ).prompt;
    expect(prompt).toContain('只输出纯文本学习建议');
    expect(prompt).toContain('只引用给定统计中的数字');
    expect(prompt).not.toContain('"schemaVersion"');
    expect(prompt).not.toContain('{"rule":"choice"');
  });

  it('知识点提取任务只追加知识点 JSON 契约', () => {
    const prompt = buildPrompt(
      baseRequest({ taskType: 'extract_kp', outputMode: 'json' }),
    ).prompt;
    expect(prompt).toContain('"knowledgePoints"');
    expect(prompt).toContain('不要输出题目');
    expect(prompt).not.toContain('"schemaVersion"');
  });
});

describe('自定义考试提示词', () => {
  let store: AppStore;

  beforeEach(async () => {
    store = createMemoryStore();
    await store.ensureInitialized();
  });

  it('考公场景 + 自定义题型 + 格式要求追加在最后', () => {
    const profile = store.getCurrentProfile();
    if (!profile) throw new Error('no profile');
    const body = '围绕行测数量关系出题，侧重工程问题与行程问题，每题给出解题步骤。';
    const task = createCustomPromptTask(store, {
      profile,
      scenario: '公务员考试（行测）',
      subjectLabel: '数量关系',
      typePlan: '单选题 70%、判断题 30%',
      scope: '工程问题、行程问题、排列组合',
      promptBody: body,
      count: 20,
    });
    expect(task.type).toBe('custom_prompt');
    expect(task.title).toContain('公务员考试');
    expect(task.promptText).toContain('公务员考试（行测）');
    expect(task.promptText).toContain(body);
    expect(task.promptText).toContain('单选题 70%、判断题 30%');
    expect(task.promptText).toContain('不得声称是官方真题');
    const contractIndex = task.promptText.lastIndexOf('【输出格式要求');
    expect(contractIndex).toBeGreaterThan(task.promptText.indexOf(body));
    expect(task.promptText.trim().endsWith('宁可减少题量也不要输出缺答案的题。')).toBe(true);
    expect(store.getPromptTasks().some((t) => t.id === task.id)).toBe(true);
  });

  it('考博场景可选择标准文本输出', () => {
    const profile = store.getCurrentProfile();
    if (!profile) throw new Error('no profile');
    const task = createCustomPromptTask(store, {
      profile,
      scenario: '考博英语',
      subjectLabel: '阅读理解',
      typePlan: '只出单选与简答',
      scope: '学术阅读',
      promptBody: '围绕学术论文阅读理解出题，题干使用英文。',
      count: 10,
      outputMode: 'text',
    });
    expect(task.outputMode).toBe('text');
    expect(task.promptText).toContain('按标准文本输出');
    expect(task.promptText).toContain('考博英语');
    expect(task.promptText).not.toContain('"schemaVersion"');
  });
});