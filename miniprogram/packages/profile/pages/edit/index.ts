import { getStore } from '../../../../data/store';
import type { StudentProfile, TextbookConfig, Stage, Term, SchoolSystem } from '../../../../core/domain/types';
import { subjectsForStage, SUBJECT_MAP } from '../../../../config/subjects';
import { gradeOptions } from '../../../../config/stages';
import { stageLabel, gradeLabel, termLabel } from '../../../../config/labels';
import { createProfile, defaultTextbookConfig } from '../../../../data/defaults';
import { requireParent } from '../../../../services/parent-guard';
import { showModal, toast } from '../../../../infrastructure/platform';

const SCOPE_MODES: Array<{ key: TextbookConfig['scopeMode']; label: string }> = [
  { key: 'synced', label: '同步课堂' },
  { key: 'review', label: '已学巩固' },
  { key: 'preview', label: '指定预习' },
  { key: 'cross', label: '跨年级复习' },
];

const STAGE_KEYS: Stage[] = ['kindergarten', 'primary', 'junior', 'adult'];

/** 旧版 custom 档案统一落到「成人模式」选项，避免误显示为幼儿园。 */
function stageIndexFor(stage: Stage): number {
  if (stage === 'custom') return STAGE_KEYS.indexOf('adult');
  const index = STAGE_KEYS.indexOf(stage);
  return index >= 0 ? index : 1;
}

Page({
  data: {
    fontScale: 1,
    authorized: false,
    isNew: false,
    editingId: '',
    name: '',
    stageOptions: ['幼儿园', '小学', '初中', '成人模式'],
    stageKeys: ['kindergarten', 'primary', 'junior', 'adult'] as Stage[],
    stageIndex: 1,
    isAdult: false,
    grades: [] as Array<{ value: number; label: string }>,
    gradeIndex: 0,
    termOptions: ['上册', '下册'],
    termKeys: ['first', 'second'] as Term[],
    termIndex: 0,
    systemOptions: ['六三学制', '五四学制', '自定义'],
    systemKeys: ['6-3', '5-4', 'custom'] as SchoolSystem[],
    systemIndex: 0,
    subjects: [] as Array<{ key: string; name: string }>,
    subjectIndex: 0,
    subjectName: '',
    edition: '',
    editionVerified: false,
    scopeModes: SCOPE_MODES.map((m) => m.label),
    scopeModeKeys: SCOPE_MODES.map((m) => m.key),
    scopeIndex: 0,
    verifiedScope: '',
    excludedScope: '',
    textbooks: [] as Array<{ subject: string; subjectLabel: string; edition: string; verifiedText: string }>,
    profiles: [] as Array<{ id: string; name: string; summary: string; active: boolean }>,
    saving: false,
  },

  onLoad() {
    this.setData({ fontScale: getStore().getSettings().fontScale });
    void this.init();
  },

  async init() {
    const store = getStore();
    await store.ensureInitialized();
    if (!(await requireParent(store, '编辑档案与教材需要家长验证'))) {
      wx.navigateBack();
      return;
    }
    this.setData({ authorized: true });
    const profile = store.getCurrentProfile();
    if (profile) this.loadProfile(profile);
    this.refreshProfiles();
  },

  refreshProfiles() {
    const store = getStore();
    const current = store.getCurrentProfileId();
    this.setData({
      profiles: store.getProfiles().map((p) => ({
        id: p.id,
        name: p.name,
        summary: `${stageLabel(p.stage)} · ${gradeLabel(p.stage, p.grade)}`,
        active: p.id === current,
      })),
    });
  },

  loadProfile(profile: StudentProfile) {
    const stageIndex = stageIndexFor(profile.stage);
    const grades = gradeOptions(profile.stage);
    const isAdult = profile.stage === 'adult' || profile.stage === 'custom';
    const gradeIndex = Math.max(0, grades.findIndex((g) => g.value === profile.grade));
    const termIndex = Math.max(0, this.data.termKeys.indexOf(profile.term));
    const systemIndex = Math.max(0, this.data.systemKeys.indexOf(profile.schoolSystem));
    const subjects = subjectsForStage(profile.stage).map((s) => ({ key: s.key, name: s.name }));
    const subjectIndex = 0;
    this.setData({
      isNew: false,
      editingId: profile.id,
      name: profile.name,
      isAdult,
      stageIndex,
      grades,
      gradeIndex,
      termIndex,
      systemIndex,
      subjects,
      subjectIndex,
      textbooks: profile.textbooks.map((t) => ({
        subject: t.subject,
        subjectLabel: SUBJECT_MAP[t.subject]?.name ?? t.subject,
        edition: t.edition,
        verifiedText: t.editionVerified ? '已核验' : '未核验',
      })),
    });
    if (!isAdult) this.loadTextbook(subjects[0]?.key ?? '', profile);
  },

  loadTextbook(subjectKey: string, profile?: StudentProfile) {
    if (!subjectKey) return;
    const currentProfile = profile ?? getStore().getProfiles().find((p) => p.id === this.data.editingId);
    const existing = currentProfile?.textbooks.find((t) => t.subject === subjectKey);
    const config =
      existing ??
      defaultTextbookConfig(subjectKey, currentProfile?.grade ?? 1, currentProfile?.term ?? 'first');
    const scopeIndex = Math.max(0, this.data.scopeModeKeys.indexOf(config.scopeMode));
    this.setData({
      subjectName: SUBJECT_MAP[subjectKey]?.name ?? subjectKey,
      edition: config.edition,
      editionVerified: config.editionVerified,
      scopeIndex,
      verifiedScope: config.verifiedScope,
      excludedScope: config.excludedScope ?? '',
    });
  },

  onNewProfile() {
    const subjects = subjectsForStage('primary').map((s) => ({ key: s.key, name: s.name }));
    this.setData({
      isNew: true,
      editingId: '',
      name: '',
      isAdult: false,
      stageIndex: 1,
      grades: gradeOptions('primary'),
      gradeIndex: 0,
      termIndex: 0,
      systemIndex: 0,
      subjects,
      subjectIndex: 0,
      textbooks: [],
      edition: '',
      editionVerified: false,
      verifiedScope: '',
      excludedScope: '',
      scopeIndex: 0,
    });
    this.loadTextbook(subjects[0]?.key ?? '');
  },

  onProfileTap(e: WechatMiniprogram.TouchEvent) {
    const id = String(e.currentTarget.dataset.id ?? '');
    const profile = getStore().getProfiles().find((p) => p.id === id);
    if (profile) this.loadProfile(profile);
  },

  onNameInput(e: WechatMiniprogram.Input) {
    this.setData({ name: e.detail.value });
  },

  onStageChange(e: WechatMiniprogram.PickerChange) {
    const index = Number(e.detail.value);
    const stage = this.data.stageKeys[index];
    if (!stage) return;
    const isAdult = stage === 'adult' || stage === 'custom';
    const grades = gradeOptions(stage);
    const subjects = subjectsForStage(stage).map((s) => ({ key: s.key, name: s.name }));
    this.setData({
      stageIndex: index,
      isAdult,
      grades,
      gradeIndex: 0,
      subjects,
      subjectIndex: 0,
      textbooks: this.data.isNew ? [] : this.data.textbooks,
    });
    if (!isAdult) this.loadTextbook(subjects[0]?.key ?? '');
  },

  onGradeChange(e: WechatMiniprogram.PickerChange) {
    this.setData({ gradeIndex: Number(e.detail.value) });
  },

  onTermChange(e: WechatMiniprogram.PickerChange) {
    this.setData({ termIndex: Number(e.detail.value) });
  },

  onSystemChange(e: WechatMiniprogram.PickerChange) {
    this.setData({ systemIndex: Number(e.detail.value) });
  },

  onSubjectChange(e: WechatMiniprogram.PickerChange) {
    const index = Number(e.detail.value);
    const subject = this.data.subjects[index];
    this.setData({ subjectIndex: index });
    if (subject) this.loadTextbook(subject.key);
  },

  onEditionInput(e: WechatMiniprogram.Input) {
    this.setData({ edition: e.detail.value });
  },

  onVerifiedChange(e: WechatMiniprogram.SwitchChange) {
    this.setData({ editionVerified: e.detail.value });
  },

  onScopeModeChange(e: WechatMiniprogram.PickerChange) {
    this.setData({ scopeIndex: Number(e.detail.value) });
  },

  onScopeInput(e: WechatMiniprogram.Input) {
    this.setData({ verifiedScope: e.detail.value });
  },

  onExcludedInput(e: WechatMiniprogram.Input) {
    this.setData({ excludedScope: e.detail.value });
  },

  currentProfileDraft(): StudentProfile | null {
    const store = getStore();
    const existing = store.getProfiles().find((p) => p.id === this.data.editingId);
    const stage = this.data.stageKeys[this.data.stageIndex] ?? 'primary';
    const isAdult = stage === 'adult' || stage === 'custom';
    const grade = isAdult ? 0 : this.data.grades[this.data.gradeIndex]?.value ?? 1;
    const term = isAdult ? 'first' : this.data.termKeys[this.data.termIndex] ?? 'first';
    const system = isAdult ? 'custom' : this.data.systemKeys[this.data.systemIndex] ?? '6-3';
    if (existing) {
      return {
        ...existing,
        name: this.data.name.trim() || existing.name,
        stage,
        grade,
        term,
        schoolSystem: system,
      };
    }
    if (!this.data.isNew) return null;
    return createProfile(this.data.name || (isAdult ? '我的刷题' : '小朋友'), stage, grade, term, system);
  },

  async onSaveBasics() {
    if (this.data.saving) return;
    if (!this.data.name.trim()) {
      toast('请输入昵称');
      return;
    }
    this.setData({ saving: true });
    try {
      const store = getStore();
      let draft = this.currentProfileDraft();
      if (!draft) throw new Error('档案不存在');
      if (this.data.isNew) {
        draft = { ...draft, id: draft.id };
        store.upsertProfile(draft);
        store.setCurrentProfile(draft.id);
      } else {
        store.upsertProfile(draft);
      }
      toast('已保存', 'success');
      this.loadProfile(store.getProfiles().find((p) => p.id === draft.id) ?? draft);
      this.refreshProfiles();
    } catch (err) {
      toast(err instanceof Error ? err.message : '保存失败');
    } finally {
      this.setData({ saving: false });
    }
  },

  onSaveTextbook() {
    const store = getStore();
    const profile = store.getProfiles().find((p) => p.id === this.data.editingId);
    const subject = this.data.subjects[this.data.subjectIndex];
    if (!profile || !subject) {
      toast('请先保存档案基本信息');
      return;
    }
    const scopeMode = this.data.scopeModeKeys[this.data.scopeIndex] ?? 'synced';
    const config: TextbookConfig = {
      subject: subject.key,
      edition: this.data.edition.trim() || '不指定教材（通用范围）',
      editionVerified: this.data.editionVerified,
      grade: profile.grade,
      term: profile.term,
      scopeMode,
      verifiedScope: this.data.verifiedScope.trim(),
      excludedScope: this.data.excludedScope.trim() || undefined,
      academicYear: '2026-2027',
      schoolSystem: profile.schoolSystem,
    };
    const textbooks = profile.textbooks.filter((t) => t.subject !== subject.key);
    textbooks.push(config);
    store.upsertProfile({ ...profile, textbooks });
    toast('教材设置已保存', 'success');
    this.loadProfile({ ...profile, textbooks });
  },

  async onRemoveTextbook(e: WechatMiniprogram.TouchEvent) {
    const subjectKey = String(e.currentTarget.dataset.subject ?? '');
    const store = getStore();
    const profile = store.getProfiles().find((p) => p.id === this.data.editingId);
    if (!profile) return;
    const ok = await showModal('移除教材设置', '只移除该科目的教材配置，不删除题库与历史记录。', '移除');
    if (!ok) return;
    const textbooks = profile.textbooks.filter((t) => t.subject !== subjectKey);
    store.upsertProfile({ ...profile, textbooks });
    this.loadProfile({ ...profile, textbooks });
    toast('已移除');
  },

  async onDeleteProfile() {
    const store = getStore();
    const profiles = store.getProfiles();
    if (this.data.isNew) {
      this.onNewProfileCancel();
      return;
    }
    if (profiles.length <= 1) {
      toast('至少保留一个档案');
      return;
    }
    const ok = await showModal(
      '删除档案',
      '将删除该档案的全部练习记录、错题、复习计划与学习报告。题库不会被删除。此操作不可恢复。',
      '删除',
      '取消',
    );
    if (!ok) return;
    await store.deleteProfileData(this.data.editingId);
    toast('档案已删除', 'success');
    const next = store.getCurrentProfile();
    if (next) this.loadProfile(next);
    this.refreshProfiles();
  },

  onNewProfileCancel() {
    const store = getStore();
    const current = store.getCurrentProfile();
    if (current) this.loadProfile(current);
  },

  onBack() {
    wx.navigateBack();
  },
});