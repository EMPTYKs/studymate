import { beforeEach, describe, expect, it } from 'vitest';
import { createMemoryStore, AppStore } from '../miniprogram/data/store';
import { createProfile } from '../miniprogram/data/defaults';
import {
  isAdultStage,
  modeOf,
  gradeOptions,
  profileSummary,
} from '../miniprogram/config/stages';
import { subjectsForStage } from '../miniprogram/config/subjects';
import { isBuiltinBankId } from '../miniprogram/data/builtin';
import { createCustomPromptTask, defaultDistribution } from '../miniprogram/services/prompt-service';

describe('双模式定位：儿童端 / 成人端', () => {
  it('幼儿园、小学、初中属于儿童模式', () => {
    expect(modeOf('kindergarten')).toBe('kids');
    expect(modeOf('primary')).toBe('kids');
    expect(modeOf('junior')).toBe('kids');
    expect(isAdultStage('primary')).toBe(false);
  });

  it('成人模式与旧版自定义档案都属于成人端', () => {
    expect(modeOf('adult')).toBe('adult');
    expect(modeOf('custom')).toBe('adult');
    expect(isAdultStage('adult')).toBe(true);
    expect(isAdultStage('custom')).toBe(true);
  });

  it('成人模式没有年级概念，不显示学期', () => {
    expect(gradeOptions('adult')).toEqual([{ value: 0, label: '自定义刷题' }]);
    expect(profileSummary('adult', 0, 'first')).toBe('成人模式 · 自定义刷题');
    expect(profileSummary('adult', 0, 'first')).not.toContain('上册');
  });

  it('成人科目表独立于儿童科目，覆盖考研/考公/职业/编程等场景', () => {
    const adultSubjects = subjectsForStage('adult');
    expect(adultSubjects.length).toBeGreaterThanOrEqual(8);
    expect(adultSubjects.every((s) => s.stages.includes('adult'))).toBe(true);
    expect(adultSubjects.some((s) => s.key === 'adult_civil')).toBe(true);
    expect(adultSubjects.some((s) => s.key === 'adult_english')).toBe(true);
    expect(adultSubjects.some((s) => s.key === 'adult_it')).toBe(true);
    // 不混入儿童科目
    expect(adultSubjects.some((s) => s.key === 'math' || s.key === 'chinese')).toBe(false);
  });

  it('旧版自定义档案也能拿到成人科目', () => {
    expect(subjectsForStage('custom')).toEqual(subjectsForStage('adult'));
  });

  it('成人端可以识别并排除内置题库，保证没有默认题目', () => {
    expect(isBuiltinBankId('builtin_math_g2_add_sub')).toBe(true);
    expect(isBuiltinBankId('builtin_english_g4_words')).toBe(true);
    expect(isBuiltinBankId('adult_import_2026')).toBe(false);
    const visible = [
      { id: 'builtin_math_g2_add_sub' },
      { id: 'builtin_chinese_g3_reading' },
      { id: 'adult_import_2026' },
    ].filter((b) => !isBuiltinBankId(b.id));
    expect(visible).toEqual([{ id: 'adult_import_2026' }]);
  });
});

describe('成人出题：只写要求，固定 DPQB 格式', () => {
  let store: AppStore;

  beforeEach(async () => {
    store = createMemoryStore();
    await store.ensureInitialized();
  });

  it('成人提示词包含 DPQB 3.0 硬约束与用户要求', () => {
    const profile = createProfile('备考', 'adult', 0, 'first', 'custom');
    store.upsertProfile(profile);
    const task = createCustomPromptTask(store, {
      profile,
      scenario: '公务员考试',
      subjectLabel: '行测',
      scope: '判断推理，图形推理 10 题、逻辑判断 10 题',
      typePlan: '单项选择 20 题',
      promptBody: '判断推理，中等难度，每题给出解析和易错点。',
      count: 20,
    });

    expect(task.promptText).toContain('format="DPQB"');
    expect(task.promptText).toContain('schemaVersion="3.0.0"');
    expect(task.promptText).toContain('判断推理');
    expect(task.promptText).toContain('20 题');
    expect(task.promptText).toContain('单项选择 20 题');
    expect(task.promptText).toContain('题目必须原创');
    // 提示词不需要教材/年级信息
    expect(task.promptText).not.toContain('一年级');
    expect(task.stage).toBe('custom');
    expect(task.protocolVersion).toBe('3.0.0');
  });

  it('成人任务落盘，可在提示词记录中找回', () => {
    const profile = createProfile('备考', 'adult', 0, 'first', 'custom');
    store.upsertProfile(profile);
    const task = createCustomPromptTask(store, {
      profile,
      scenario: '考研',
      subjectLabel: '专业课',
      scope: '数据结构：树与图',
      promptBody: '数据结构，树与图，15 题。',
      count: 15,
    });
    const saved = store.getPromptTasks().find((t) => t.id === task.id);
    expect(saved).toBeTruthy();
    expect(saved?.promptText).toContain('数据结构');
  });

  it('成人默认题型分配不依赖儿童科目表', () => {
    // 未知科目也能得到题型分配，不会抛错
    const distribution = defaultDistribution('adult_general', 10);
    expect(distribution.length).toBeGreaterThan(0);
    expect(distribution.reduce((sum, d) => sum + d.count, 0)).toBe(10);
  });
});