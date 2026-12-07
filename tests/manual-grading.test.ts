import { beforeEach, describe, expect, it } from 'vitest';
import { createMemoryStore, AppStore } from '../miniprogram/data/store';
import type { BankDocument, Question } from '../miniprogram/core/domain/types';
import { startSession, saveResponse, submitSession } from '../miniprogram/services/practice-service';
import { gradeManualQuestion, listPendingSessions } from '../miniprogram/services/manual-grading';
import { buildQuestionView } from '../miniprogram/utils/session-view';
import { createPinRecord, validatePinFormat, verifyPin } from '../miniprogram/services/pin';
import { profileReport, weekRange } from '../miniprogram/services/report-service';

let store: AppStore;

beforeEach(async () => {
  store = createMemoryStore();
  await store.ensureInitialized();
});

function essayBank(): BankDocument {
  const now = Date.now();
  const questions: Question[] = [
    {
      id: 'e1',
      revision: 1,
      subject: 'chinese',
      type: 'essay',
      difficulty: 3,
      score: 20,
      knowledgePointIds: ['kp_essay'],
      content: [{ type: 'text', value: '写一段话介绍你的暑假生活。' }],
      interaction: { type: 'essay', multiline: true, maxLength: 800 },
      verificationStatus: 'unverified',
    },
    {
      id: 'n1',
      revision: 1,
      subject: 'math',
      type: 'number_input',
      difficulty: 1,
      score: 5,
      knowledgePointIds: ['kp_math'],
      content: [{ type: 'text', value: '2 + 2 = ?' }],
      interaction: { type: 'number_input' },
      verificationStatus: 'unverified',
    },
  ];
  return {
    bank: {
      id: 'bank_mixed_test',
      title: '主观题测试卷',
      stage: 'primary',
      grade: 3,
      term: 'first',
      subject: 'mixed',
      tags: ['测试'],
      source: 'user_created',
      verificationStatus: 'unverified',
      questionCount: 2,
      revision: 1,
      createdAt: now,
      updatedAt: now,
    },
    questions,
    answerKeys: [
      { questionId: 'e1', revision: 1, answer: { rule: 'manual' } },
      { questionId: 'n1', revision: 1, answer: { rule: 'number', value: '4' } },
    ],
    explanations: [
      { questionId: 'e1', revision: 1, summary: '参考评分：内容完整、语句通顺。' },
      { questionId: 'n1', revision: 1, summary: '2+2=4。' },
    ],
    rubrics: [
      {
        questionId: 'e1',
        revision: 1,
        fullScore: 20,
        items: [
          { id: 'r1', label: '内容完整', points: 10 },
          { id: 'r2', label: '语句通顺', points: 10 },
        ],
      },
    ],
    knowledgePoints: [
      { id: 'kp_essay', name: '写话', subject: 'chinese' },
      { id: 'kp_math', name: '加法', subject: 'math' },
    ],
    assets: [],
    policies: {
      mode: 'practice',
      gradingMode: 'final_submit',
      shuffleQuestions: false,
      shuffleOptions: true,
      showAnswerBeforeSubmit: false,
      showAnalysisBeforeSubmit: false,
    },
  };
}

describe('人工批改', () => {
  it('主观题交卷后待批改，评分后状态与报告更新', async () => {
    const profile = store.getCurrentProfile();
    if (!profile) throw new Error('no profile');
    const bank = essayBank();
    await store.saveBank(bank);
    const session = await startSession(store, {
      profileId: profile.id,
      bank,
      source: 'bank',
      title: '主观题测试',
      seed: 1,
    });
    await saveResponse(store, session.id, 'e1', { kind: 'free_text', value: '我的暑假去了海边。' });
    await saveResponse(store, session.id, 'n1', { kind: 'number', value: '4' });
    const submitted = await submitSession(store, session.id);
    expect(submitted.session.state).toBe('PENDING_MANUAL');
    expect(submitted.session.result?.pendingManualCount).toBe(1);
    expect(submitted.session.result?.correctCount).toBe(1);
    expect(submitted.session.result?.accuracy).toBe(1);
    expect(submitted.session.result?.totalScore).toBe(5);

    const pending = listPendingSessions(store);
    expect(pending).toHaveLength(1);
    expect(pending[0].id).toBe(session.id);

    const graded = await gradeManualQuestion(store, session.id, 'e1', 16);
    expect(graded.state).toBe('GRADED');
    expect(graded.result?.pendingManualCount).toBe(0);
    expect(graded.result?.totalScore).toBe(21);
    expect(graded.result?.maxScore).toBe(25);
    expect(graded.manualGrades).toHaveLength(1);
    expect(graded.manualGrades?.[0].score).toBe(16);
    expect(graded.result?.questions.find((q) => q.questionId === 'e1')?.status).toBe('partial');
    expect(listPendingSessions(store)).toHaveLength(0);

    const report = await profileReport(store, profile.id, weekRange());
    expect(report.hasData).toBe(true);
    expect(report.totals.pendingManual).toBe(0);
    expect(report.totals.questions).toBe(2);
  });

  it('全对评分记为 correct，超范围分数被夹紧', async () => {
    const profile = store.getCurrentProfile();
    if (!profile) throw new Error('no profile');
    const bank = essayBank();
    await store.saveBank(bank);
    const session = await startSession(store, {
      profileId: profile.id,
      bank,
      source: 'bank',
      seed: 2,
    });
    await saveResponse(store, session.id, 'e1', { kind: 'free_text', value: '内容' });
    await saveResponse(store, session.id, 'n1', { kind: 'number', value: '4' });
    await submitSession(store, session.id);
    const graded = await gradeManualQuestion(store, session.id, 'e1', 999);
    const essay = graded.result?.questions.find((q) => q.questionId === 'e1');
    expect(essay?.scoreEarned).toBe(20);
    expect(essay?.status).toBe('correct');
    expect(graded.state).toBe('GRADED');
  });

  it('不能批改已非待批改的题', async () => {
    const profile = store.getCurrentProfile();
    if (!profile) throw new Error('no profile');
    const bank = essayBank();
    await store.saveBank(bank);
    const session = await startSession(store, { profileId: profile.id, bank, source: 'bank', seed: 3 });
    await saveResponse(store, session.id, 'e1', { kind: 'free_text', value: '内容' });
    await saveResponse(store, session.id, 'n1', { kind: 'number', value: '4' });
    await submitSession(store, session.id);
    await gradeManualQuestion(store, session.id, 'e1', 10);
    await expect(gradeManualQuestion(store, session.id, 'e1', 10)).rejects.toThrow();
  });
});

describe('答题视图', () => {
  it('不泄漏答案键与解析', async () => {
    const profile = store.getCurrentProfile();
    if (!profile) throw new Error('no profile');
    const bank = essayBank();
    await store.saveBank(bank);
    const session = await startSession(store, { profileId: profile.id, bank, source: 'bank', seed: 4 });
    const built = buildQuestionView(session, 0);
    expect(built).toBeTruthy();
    const serialized = JSON.stringify(built);
    expect(serialized).not.toContain('answerKeys');
    expect(serialized).not.toContain('2+2=4');
    expect(built?.view.shape).toBe('free_text');
    expect(built?.view.typeLabel).toBe('作文题');
  });
});

describe('家长 PIN', () => {
  it('格式校验', () => {
    expect(validatePinFormat('123')).not.toBeNull();
    expect(validatePinFormat('1234')).not.toBeNull();
    expect(validatePinFormat('0000')).not.toBeNull();
    expect(validatePinFormat('2580')).toBeNull();
    expect(validatePinFormat('abcd')).not.toBeNull();
  });

  it('正确 PIN 通过，错误累计并锁定', () => {
    const record = createPinRecord('2580');
    const ok = verifyPin('2580', record);
    expect(ok.ok).toBe(true);
    let current = record;
    for (let i = 0; i < 5; i++) {
      const result = verifyPin('1111', current, 1000);
      expect(result.ok).toBe(false);
      if (result.record) current = result.record;
    }
    const locked = verifyPin('2580', current, 2000);
    expect(locked.ok).toBe(false);
    expect(locked.reason).toBe('locked');
  });

  it('PIN 以加盐哈希保存', () => {
    const a = createPinRecord('2580');
    const b = createPinRecord('2580');
    expect(a.hash).not.toBe(b.hash);
    expect(a.hash.length).toBe(64);
    expect(a.salt.length).toBeGreaterThan(8);
  });
});