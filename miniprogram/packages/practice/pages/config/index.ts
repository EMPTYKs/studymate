import { getStore } from '../../../../data/store';
import { generateArithmetic, ArithmeticOptions, ArithmeticOp } from '../../../../engines/generation/arithmetic';
import { startSession } from '../../../../services/practice-service';
import { scopeFor } from '../../../../config/scope';
import { stageLabel, gradeLabel } from '../../../../config/labels';
import { redirect, showModal, toast } from '../../../../infrastructure/platform';
import { todaySeed } from '../../../../core/utils/random';
import type { BankDocument } from '../../../../core/domain/types';

interface OpChip {
  key: ArithmeticOp;
  label: string;
  active: boolean;
}

interface ValueChip {
  value: number;
  label: string;
  active: boolean;
}

type Preset = 'math' | 'cognition' | 'bank';

const COGNITION_BANK_ID = 'builtin_kindergarten_cognition';

Page({
  data: {
    fontScale: 1,
    preset: 'math' as Preset,
    profileName: '',
    stageText: '',
    gradeText: '',
    scopeText: '',
    scopeVerified: false,
    ops: [
      { key: 'add', label: '加法 +', active: true },
      { key: 'sub', label: '减法 −', active: true },
      { key: 'mul', label: '乘法 ×', active: false },
      { key: 'div', label: '除法 ÷', active: false },
    ] as OpChip[],
    maxOptions: [
      { value: 10, label: '10以内', active: false },
      { value: 20, label: '20以内', active: true },
      { value: 50, label: '50以内', active: false },
      { value: 100, label: '100以内', active: false },
    ] as ValueChip[],
    countOptions: [
      { value: 10, label: '10题', active: true },
      { value: 20, label: '20题', active: false },
      { value: 30, label: '30题', active: false },
      { value: 50, label: '50题', active: false },
    ] as ValueChip[],
    timeOptions: [
      { value: 0, label: '不限时', active: true },
      { value: 5, label: '5分钟', active: false },
      { value: 10, label: '10分钟', active: false },
      { value: 15, label: '15分钟', active: false },
    ] as ValueChip[],
    terms: 2,
    carryMode: 'any' as 'any' | 'yes' | 'no',
    allowRemainder: false,
    allowNegative: false,
    canNegative: false,
    hasAddSub: true,
    bankId: '',
    bankTitle: '',
    bankCount: 0,
    bankVerified: false,
    bankSubject: '',
    starting: false,
    seedBase: todaySeed(),
    reroll: 0,
    seedText: '',
    showMathConfig: true,
  },

  onLoad(options: Record<string, string | undefined>) {
    const preset = (options.preset ?? 'math') as Preset;
    const store = getStore();
    const settings = store.getSettings();
    const scope = scopeFor('primary', 2, 'math');
    this.setData({
      fontScale: settings.fontScale,
      preset: preset === 'cognition' || preset === 'bank' ? preset : 'math',
      bankId: options.bankId ?? '',
      scopeText: scope?.summary ?? '',
      seedText: `${this.data.seedBase + this.data.reroll}`,
    });
    void this.loadProfile(preset, options.bankId);
  },

  async loadProfile(preset: Preset, bankId?: string) {
    const store = getStore();
    await store.ensureInitialized();
    const profile = store.getCurrentProfile();
    if (!profile) return;
    const scope = scopeFor(profile.stage, profile.grade, 'math');
    const isCognition = preset === 'cognition';
    const targetBankId = isCognition ? COGNITION_BANK_ID : bankId ?? '';
    let bankTitle = '';
    let bankCount = 0;
    let bankVerified = false;
    let bankSubject = '';
    if (targetBankId) {
      const doc = await store.loadBank(targetBankId);
      if (doc) {
        bankTitle = doc.bank.title;
        bankCount = doc.questions.length;
        bankVerified = doc.bank.verificationStatus === 'verified';
        bankSubject = doc.bank.subject;
      }
    }
    const isMath = preset === 'math';
    this.setData({
      preset,
      profileName: profile.name,
      stageText: stageLabel(profile.stage),
      gradeText: gradeLabel(profile.stage, profile.grade),
      scopeText: scope?.summary ?? '',
      scopeVerified: false,
      canNegative: profile.stage === 'junior',
      showMathConfig: isMath,
      seedText: String(this.data.seedBase + this.data.reroll),
      bankId: targetBankId,
      bankTitle,
      bankCount,
      bankVerified,
      bankSubject,
      countOptions: this.data.countOptions.map((c) => ({
        ...c,
        active: c.value === (isCognition ? 10 : this.data.countOptions.find((x) => x.active)?.value ?? 10),
      })),
    });
  },

  onOpTap(e: WechatMiniprogram.TouchEvent) {
    const key = String(e.currentTarget.dataset.key ?? '') as ArithmeticOp;
    const ops = this.data.ops.map((op) => (op.key === key ? { ...op, active: !op.active } : op));
    if (!ops.some((o) => o.active)) {
      toast('至少选择一种运算');
      return;
    }
    const hasAddSub = ops.some((o) => o.active && (o.key === 'add' || o.key === 'sub'));
    this.setData({ ops, hasAddSub });
  },

  onMaxTap(e: WechatMiniprogram.TouchEvent) {
    const value = Number(e.currentTarget.dataset.value);
    this.setData({
      maxOptions: this.data.maxOptions.map((m) => ({ ...m, active: m.value === value })),
    });
  },

  onCountTap(e: WechatMiniprogram.TouchEvent) {
    const value = Number(e.currentTarget.dataset.value);
    this.setData({
      countOptions: this.data.countOptions.map((c) => ({ ...c, active: c.value === value })),
    });
  },

  onTimeTap(e: WechatMiniprogram.TouchEvent) {
    const value = Number(e.currentTarget.dataset.value);
    this.setData({
      timeOptions: this.data.timeOptions.map((t) => ({ ...t, active: t.value === value })),
    });
  },

  onTermTap(e: WechatMiniprogram.TouchEvent) {
    this.setData({ terms: Number(e.currentTarget.dataset.value) === 3 ? 3 : 2 });
  },

  onCarryTap(e: WechatMiniprogram.TouchEvent) {
    const mode = String(e.currentTarget.dataset.mode ?? 'any') as 'any' | 'yes' | 'no';
    this.setData({ carryMode: mode });
  },

  onRemainderToggle() {
    this.setData({ allowRemainder: !this.data.allowRemainder });
  },

  onNegativeToggle() {
    if (!this.data.canNegative) return;
    this.setData({ allowNegative: !this.data.allowNegative });
  },

  onReroll() {
    const reroll = this.data.reroll + 1;
    this.setData({ reroll, seedText: String(this.data.seedBase + reroll) });
    toast('已换一组，开始后生效');
  },

  currentCount(): number {
    return this.data.countOptions.find((c) => c.active)?.value ?? 10;
  },

  currentMax(): number {
    return this.data.maxOptions.find((m) => m.active)?.value ?? 20;
  },

  currentTimeLimitMs(): number {
    const minutes = this.data.timeOptions.find((t) => t.active)?.value ?? 0;
    return minutes > 0 ? minutes * 60 * 1000 : 0;
  },

  async onStart() {
    if (this.data.starting) return;
    this.setData({ starting: true });
    try {
      const store = getStore();
      const profile = store.getCurrentProfile();
      if (!profile) throw new Error('请先创建档案');
      const count = Math.min(100, Math.max(3, this.currentCount()));
      let bank: BankDocument;
      let seed: number;
      if (this.data.preset === 'math') {
        const ops = this.data.ops.filter((o) => o.active).map((o) => o.key);
        const hasAddSub = ops.includes('add') || ops.includes('sub');
        const config: ArithmeticOptions = {
          questionCount: count,
          min: 0,
          max: this.currentMax(),
          operations: ops,
          terms: hasAddSub ? (this.data.terms === 3 ? 3 : 2) : 2,
          allowNegative: this.data.canNegative && this.data.allowNegative,
          carry: hasAddSub && this.data.carryMode !== 'any' ? this.data.carryMode === 'yes' : undefined,
          borrow: hasAddSub && this.data.carryMode !== 'any' ? this.data.carryMode === 'yes' : undefined,
          allowRemainder: ops.includes('div') && this.data.allowRemainder,
          seed: this.data.seedBase + this.data.reroll,
          stage: profile.stage,
          grade: profile.grade,
          term: profile.term,
          scorePerQuestion: 5,
          difficulty: 1,
        };
        bank = generateArithmetic(config);
        seed = config.seed;
        if (bank.questions.length === 0) {
          throw new Error('当前参数无法生成题目，请调整范围或运算类型');
        }
        if (bank.questions.length < count) {
          this.setData({ starting: false });
          const ok = await showModal(
            '题目数量不足',
            `当前参数只能生成 ${bank.questions.length} 道不重复题目，是否按实际数量开始？`,
            '开始',
            '修改参数',
          );
          if (!ok) return;
          this.setData({ starting: true });
        }
        await store.saveBank(bank);
      } else {
        const bankId =
          this.data.preset === 'cognition' ? COGNITION_BANK_ID : this.data.bankId;
        if (!bankId) throw new Error('请先选择题库');
        const doc = await store.loadBank(bankId);
        if (!doc || doc.questions.length === 0) throw new Error('题库不存在或没有题目');
        bank = doc;
        seed = Date.now() % 0x7fffffff;
      }
      const questions = bank.questions.slice(0, Math.min(count, bank.questions.length));
      const session = await startSession(store, {
        profileId: profile.id,
        bank: {
          ...bank,
          questions,
          answerKeys: bank.answerKeys.filter((k) => questions.some((q) => q.id === k.questionId)),
          explanations: bank.explanations.filter((e) => questions.some((q) => q.id === e.questionId)),
          rubrics: bank.rubrics.filter((r) => questions.some((q) => q.id === r.questionId)),
        },
        source: this.data.preset === 'math' ? 'generator' : 'bank',
        title: bank.bank.title,
        seed,
        shuffleOptions: true,
        timeLimitMs: this.currentTimeLimitMs() || null,
      });
      redirect(`/packages/practice/pages/session/index?id=${session.id}`);
    } catch (err) {
      toast(err instanceof Error ? err.message : '开始失败');
    } finally {
      this.setData({ starting: false });
    }
  },
});