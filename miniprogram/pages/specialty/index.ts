import { getStore } from '../../data/store';
import { subjectsForStage, subjectFamily } from '../../config/subjects';
import { stageLabel, gradeLabel } from '../../config/labels';
import { modeOf } from '../../config/stages';
import { navigate, switchTab, toast } from '../../infrastructure/platform';
import { countDueReviews, countActiveMistakes } from '../../services/review-service';
import { createCustomPromptTask } from '../../services/prompt-service';

interface SubjectChip {
  key: string;
  name: string;
  icon: string;
  color: string;
  active: boolean;
}

interface BankRow {
  id: string;
  title: string;
  count: number;
  source: string;
  verified: boolean;
  tags: string;
}

Page({
  data: {
    fontScale: 1,
    loading: true,
    profileName: '',
    profileSummary: '',
    chips: [] as SubjectChip[],
    selectedFamily: '',
    selectedLabel: '',
    banks: [] as BankRow[],
    dueCount: 0,
    mistakeCount: 0,
    hasBanks: false,
    hasMistakes: false,
    showKindergarten: false,
    // —— 成人模式：提示词出题 ——
    mode: 'kids' as 'kids' | 'adult',
    isAdult: false,
    adultSubjects: [] as Array<{ key: string; name: string }>,
    adultSubjectIndex: 0,
    adultSubjectName: '',
    adultScenario: '自定义刷题',
    adultRequirement: '',
    adultCount: 10,
    adultTypePlan: '混合题型（单选 + 判断 + 填空）',
    adultTypeOptions: [
      '混合题型（单选 + 判断 + 填空）',
      '以单项选择题为主',
      '以多项选择题为主',
      '以判断题为主',
      '以填空题为主',
      '以简答题为主',
      '以论述/写作为主',
    ],
    adultTypeIndex: 0,
    adultPresets: ['考研', '考公/公务员', '大学课程', '四六级/雅思', '职业资格', '面试/职场', '编程技术', '自定义刷题'],
    adultPrompt: '',
    adultPromptTaskId: '',
    adultPromptTitle: '',
    adultGenerating: false,
  },

  onShow() {
    void this.load();
  },

  async load() {
    try {
      const store = getStore();
      this.setData({ fontScale: store.getSettings().fontScale });
      await store.ensureInitialized();
      const profile = store.getCurrentProfile();
      if (!profile) {
        this.setData({ loading: false });
        return;
      }
      const review = await store.loadReviewData(profile.id);
      const dueCount = countDueReviews(review);
      const mistakeCount = countActiveMistakes(review);
      const index = store.getBankIndex();
      const subjects = subjectsForStage(profile.stage);
      const families = new Set<string>();
      index.forEach((b) => families.add(subjectFamily(b.subject)));
      const preferred = subjects.find((s) => families.has(subjectFamily(s.key)))?.key ?? subjects[0]?.key ?? 'math';
      const selectedKey = this.data.selectedFamily && subjects.some((s) => s.key === this.data.selectedFamily)
        ? this.data.selectedFamily
        : preferred;
      const chips: SubjectChip[] = subjects.map((s) => ({
        key: s.key,
        name: s.shortName,
        icon: s.icon,
        color: s.color,
        active: s.key === selectedKey,
      }));
      const family = subjectFamily(selectedKey);
      const selected = subjects.find((s) => s.key === selectedKey);
      const banks = index
        .filter((b) => subjectFamily(b.subject) === family)
        .map((b) => ({
          id: b.id,
          title: b.title,
          count: b.questionCount,
          source: b.source,
          verified: b.verificationStatus === 'verified',
          tags: b.tags.slice(0, 2).join(' · '),
        }));
      const mode = modeOf(profile.stage);
      const isAdult = mode === 'adult';
      this.setData({
        loading: false,
        mode,
        isAdult,
        profileName: profile.name,
        profileSummary: `${stageLabel(profile.stage)} · ${gradeLabel(profile.stage, profile.grade)}`,
        chips,
        selectedFamily: selectedKey,
        selectedLabel: selected?.name ?? '',
        banks,
        dueCount,
        mistakeCount,
        hasBanks: banks.length > 0,
        hasMistakes: mistakeCount > 0,
        showKindergarten: profile.stage === 'kindergarten',
        adultSubjects: isAdult ? subjects.map((s) => ({ key: s.key, name: s.name })) : [],
        adultSubjectName: isAdult ? subjects[0]?.name ?? '' : '',
      });
    } catch (err) {
      this.setData({ loading: false });
      toast(err instanceof Error ? err.message : '加载失败');
    }
  },

  onChipTap(e: WechatMiniprogram.TouchEvent) {
    const key = String(e.currentTarget.dataset.key ?? '');
    if (!key || key === this.data.selectedFamily) return;
    this.setData({ selectedFamily: key }, () => {
      void this.load();
    });
  },

  onArithmetic() {
    navigate(`/packages/practice/pages/config/index?preset=math&subjectKey=${this.data.selectedFamily || 'math'}`);
  },

  onBankTap(e: WechatMiniprogram.TouchEvent) {
    const id = String(e.currentTarget.dataset.id ?? '');
    if (id) navigate(`/packages/banks/pages/detail/index?id=${id}`);
  },

  onReview() {
    switchTab('/pages/review/index');
  },

  onAi() {
    navigate('/packages/ai/pages/index/index');
  },

  onImport() {
    navigate('/packages/importer/pages/index/index');
  },

  onReport() {
    navigate('/packages/report/pages/index/index');
  },

  onCognition() {
    navigate('/packages/practice/pages/config/index?preset=cognition&subjectKey=cognition');
  },

  // ========== 成人模式：写要求 → 固定 DPQB 提示词 ==========

  onAdultPresetTap(e: WechatMiniprogram.TouchEvent) {
    const name = String(e.currentTarget.dataset.name ?? '');
    if (!name) return;
    this.setData({ adultScenario: name });
  },

  onAdultSubjectChange(e: WechatMiniprogram.PickerChange) {
    const index = Number(e.detail.value);
    const subject = this.data.adultSubjects[index];
    this.setData({ adultSubjectIndex: index, adultSubjectName: subject?.name ?? '' });
  },

  onAdultRequirementInput(e: WechatMiniprogram.Input) {
    this.setData({ adultRequirement: e.detail.value });
  },

  onAdultCountMinus() {
    this.setData({ adultCount: Math.max(1, this.data.adultCount - 5) });
  },

  onAdultCountPlus() {
    this.setData({ adultCount: Math.min(100, this.data.adultCount + 5) });
  },

  onAdultTypeChange(e: WechatMiniprogram.PickerChange) {
    const index = Number(e.detail.value);
    this.setData({
      adultTypeIndex: index,
      adultTypePlan: this.data.adultTypeOptions[index] ?? this.data.adultTypeOptions[0],
    });
  },

  generateAdultPrompt() {
    if (this.data.adultGenerating) return;
    const requirement = this.data.adultRequirement.trim();
    if (!requirement) {
      toast('先写下你要练什么');
      return;
    }
    const store = getStore();
    const profile = store.getCurrentProfile();
    if (!profile) {
      toast('请先创建档案');
      return;
    }
    this.setData({ adultGenerating: true });
    try {
      const subject = this.data.adultSubjects[this.data.adultSubjectIndex];
      const record = createCustomPromptTask(store, {
        profile,
        scenario: this.data.adultScenario || '成人自定义刷题',
        subjectLabel: subject?.name ?? '综合',
        scope: requirement,
        typePlan: this.data.adultTypePlan,
        promptBody: requirement,
        count: this.data.adultCount,
        outputMode: 'json',
      });
      this.setData({
        adultPrompt: record.promptText,
        adultPromptTaskId: record.id,
        adultPromptTitle: record.title,
      });
      toast('提示词已生成', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '生成失败');
    } finally {
      this.setData({ adultGenerating: false });
    }
  },

  copyAdultPrompt() {
    if (!this.data.adultPrompt) {
      toast('先生成提示词');
      return;
    }
    wx.setClipboardData({
      data: this.data.adultPrompt,
      success: () => toast('已复制，去外部 AI 出题', 'success'),
      fail: () => toast('复制失败，请长按选择'),
    });
  },

  importAdultPrompt() {
    navigate('/packages/importer/pages/index/index');
  },

  resetAdultPrompt() {
    this.setData({ adultPrompt: '', adultPromptTaskId: '', adultPromptTitle: '' });
  },

  openPromptHistory() {
    navigate('/packages/ai/pages/index/index');
  },
});