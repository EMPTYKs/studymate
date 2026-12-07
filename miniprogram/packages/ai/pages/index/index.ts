import { getStore } from '../../../../data/store';
import { subjectsForStage } from '../../../../config/subjects';
import { stageLabel, gradeLabel, termLabel } from '../../../../config/labels';
import { createPromptTask, createCustomPromptTask, PROMPT_TASK_OPTIONS, defaultDistribution } from '../../../../services/prompt-service';
import { exportPromptText } from '../../../../services/prompt-export';
import { requireParent } from '../../../../services/parent-guard';
import { PromptTaskType } from '../../../../engines/prompt/prompt-builder';
import { navigate, showModal, toast } from '../../../../infrastructure/platform';
import { setClipboard } from '../../../../infrastructure/platform';
import { formatTime } from '../../../../utils/format';
import { typeLabel } from '../../../../engines/question/registry';

interface TaskRow {
  id: string;
  title: string;
  status: string;
  created: string;
  count: number;
  subject: string;
}

Page({
  data: {
    fontScale: 1,
    authorized: false,
    profileName: '',
    profileSummary: '',
    taskOptions: PROMPT_TASK_OPTIONS.map((t) => ({ key: t.key, label: t.label, description: t.description })),
    taskIndex: 0,
    taskLabel: '',
    taskDescription: '',
    subjects: [] as Array<{ key: string; name: string }>,
    subjectIndex: 0,
    subjectName: '',
    counts: [
      { value: 10, label: '10题' },
      { value: 20, label: '20题' },
      { value: 30, label: '30题' },
      { value: 50, label: '50题' },
    ],
    count: 10,
    modes: [
      { key: 'json', label: 'JSON（推荐）' },
      { key: 'jsonl', label: 'JSONL' },
      { key: 'text', label: '标准文本' },
    ],
    mode: 'json',
    includeSpeech: false,
    includeImages: false,
    requirements: '',
    prompt: '',
    promptTitle: '',
    generating: false,
    tasks: [] as TaskRow[],
    distributionText: '',
    isCustom: false,
    customScenario: '',
    customSubject: '',
    customTypePlan: '',
    customBody: '',
    exporting: false,
    promptLength: 0,
    scenarioPresets: [
      {
        label: '考公 · 行测',
        scenario: '公务员考试（行测）',
        subject: '数量关系',
        typePlan: '单选题 70%、判断题 30%',
        body: '围绕行测数量关系出题，侧重工程问题、行程问题与排列组合；题干简洁，选项设置常见干扰项，每题给出快速解题步骤与易错点。',
      },
      {
        label: '考博英语',
        scenario: '考博英语',
        subject: '阅读理解',
        typePlan: '单选 60%、简答 40%',
        body: '围绕学术论文阅读理解出题，题干使用英文，答案与解析使用中文。',
      },
      {
        label: '教资',
        scenario: '教师资格证（综合素质）',
        subject: '教育知识与法律法规',
        typePlan: '单选 60%、材料分析 40%',
        body: '依据常见考试大纲出题，主观题提供评分细则和参考答案。',
      },
      {
        label: '考研政治',
        scenario: '考研政治',
        subject: '马原 / 毛中特',
        typePlan: '单选 50%、多选 30%、材料分析 20%',
        body: '围绕核心考点出题，材料题给出分析思路与评分要点。',
      },
    ],
  },

  onLoad() {
    const store = getStore();
    this.setData({ fontScale: store.getSettings().fontScale });
    void this.init();
  },

  async init() {
    const store = getStore();
    await store.ensureInitialized();
    if (!(await requireParent(store, 'AI 工坊需要家长验证'))) {
      wx.navigateBack();
      return;
    }
    const profile = store.getCurrentProfile();
    if (!profile) {
      toast('请先创建档案');
      return;
    }
    const subjects = subjectsForStage(profile.stage).map((s) => ({ key: s.key, name: s.name }));
    const preferred = profile.stage === 'junior' ? 'math_j' : profile.stage === 'kindergarten' ? 'cognition' : 'math';
    let index = subjects.findIndex((s) => s.key === preferred);
    if (index < 0) index = 0;
    this.setData({
      authorized: true,
      profileName: profile.name,
      profileSummary: `${stageLabel(profile.stage)} · ${gradeLabel(profile.stage, profile.grade)} · ${termLabel(profile.term)}`,
      subjects,
      subjectIndex: index,
      subjectName: subjects[index]?.name ?? '',
      taskLabel: this.data.taskOptions[0]?.label ?? '',
      taskDescription: this.data.taskOptions[0]?.description ?? '',
      distributionText: this.distributionText(subjects[index]?.key ?? 'math', 10),
    });
    this.refreshTasks();
  },

  distributionText(subjectKey: string, count: number): string {
    return defaultDistribution(subjectKey, count)
      .map((d) => `${typeLabel(d.type)} × ${d.count}`)
      .join('；');
  },

  customDistributionText(count: number): string {
    return this.data.customTypePlan.trim() || '按自定义要求分配';
  },

  refreshTasks() {
    const tasks = getStore()
      .getPromptTasks()
      .slice(0, 20)
      .map((t) => ({
        id: t.id,
        title: t.title,
        status: t.status === 'generated' ? '待导入' : t.status === 'imported' ? '已导入' : t.status,
        created: formatTime(t.createdAt),
        count: t.count,
        subject: t.subject,
      }));
    this.setData({ tasks });
  },

  onTaskTypeChange(e: WechatMiniprogram.PickerChange) {
    const index = Number(e.detail.value);
    const option = this.data.taskOptions[index];
    const isCustom = option?.key === 'custom_prompt';
    const subject = this.data.subjects[this.data.subjectIndex];
    this.setData({
      taskIndex: index,
      taskLabel: option?.label ?? '',
      taskDescription: option?.description ?? '',
      isCustom,
      distributionText: isCustom
        ? this.customDistributionText(this.data.count)
        : this.distributionText(subject?.key ?? 'math', this.data.count),
    });
  },

  onSubjectChange(e: WechatMiniprogram.PickerChange) {
    const index = Number(e.detail.value);
    const subject = this.data.subjects[index];
    this.setData({
      subjectIndex: index,
      subjectName: subject?.name ?? '',
      distributionText: this.distributionText(subject?.key ?? 'math', this.data.count),
    });
  },

  onCountTap(e: WechatMiniprogram.TouchEvent) {
    const count = Number(e.currentTarget.dataset.value);
    const subject = this.data.subjects[this.data.subjectIndex];
    this.setData({
      count,
      distributionText: this.data.isCustom
        ? this.customDistributionText(count)
        : this.distributionText(subject?.key ?? 'math', count),
    });
  },

  onCustomScenarioInput(e: WechatMiniprogram.Input) {
    this.setData({ customScenario: e.detail.value });
  },

  onCustomSubjectInput(e: WechatMiniprogram.Input) {
    this.setData({ customSubject: e.detail.value });
  },

  onCustomBodyInput(e: WechatMiniprogram.Input) {
    this.setData({ customBody: e.detail.value });
  },

  onCustomTypePlanInput(e: WechatMiniprogram.Input) {
    this.setData({
      customTypePlan: e.detail.value,
      distributionText: e.detail.value.trim() || '按自定义要求分配',
    });
  },

  onScenarioPresetTap(e: WechatMiniprogram.TouchEvent) {
    const index = Number(e.currentTarget.dataset.index);
    const preset = this.data.scenarioPresets[index];
    if (!preset) return;
    this.setData({
      customScenario: preset.scenario,
      customSubject: preset.subject,
      customTypePlan: preset.typePlan,
      customBody: preset.body,
      distributionText: preset.typePlan,
    });
    toast(`已填入「${preset.label}」模板`);
  },

  onModeTap(e: WechatMiniprogram.TouchEvent) {
    this.setData({ mode: String(e.currentTarget.dataset.key ?? 'json') });
  },

  onSpeechChange(e: WechatMiniprogram.SwitchChange) {
    this.setData({ includeSpeech: e.detail.value });
  },

  onImagesChange(e: WechatMiniprogram.SwitchChange) {
    this.setData({ includeImages: e.detail.value });
  },

  onRequirementsInput(e: WechatMiniprogram.Input) {
    this.setData({ requirements: e.detail.value });
  },

  onGenerate() {
    if (this.data.generating) return;
    const store = getStore();
    const profile = store.getCurrentProfile();
    if (!profile) return;
    const subject = this.data.subjects[this.data.subjectIndex];
    const task = this.data.taskOptions[this.data.taskIndex];
    if (!task) {
      toast('请选择任务类型');
      return;
    }
    if (task.key === 'custom_prompt') {
      if (!this.data.customScenario.trim()) {
        toast('请填写场景，例如考公、考博');
        return;
      }
      this.setData({ generating: true });
      try {
        const record = createCustomPromptTask(store, {
          profile,
          scenario: this.data.customScenario,
          subjectLabel: this.data.customSubject.trim() || '综合',
          scope: this.data.requirements.trim(),
          typePlan: this.data.customTypePlan.trim() || undefined,
          promptBody: this.data.customBody,
          count: this.data.count,
          includeSpeech: this.data.includeSpeech,
          includeImages: this.data.includeImages,
          outputMode: this.data.mode as 'json' | 'jsonl' | 'text',
        });
        this.setData({
          prompt: record.promptText,
          promptTitle: record.title,
          promptLength: record.promptText.length,
          generating: false,
        });
        this.refreshTasks();
        toast('自定义提示词已生成');
      } catch (err) {
        this.setData({ generating: false });
        toast(err instanceof Error ? err.message : '生成失败');
      }
      return;
    }
    if (!subject) {
      toast('请选择科目');
      return;
    }
    this.setData({ generating: true });
    try {
      const record = createPromptTask(store, {
        profile,
        taskType: task.key as PromptTaskType,
        subjectKey: subject.key,
        count: this.data.count,
        userRequirements: this.data.requirements.trim() || undefined,
        includeSpeech: this.data.includeSpeech,
        includeImages: this.data.includeImages,
        outputMode: this.data.mode as 'json' | 'jsonl' | 'text',
      });
      this.setData({
        prompt: record.promptText,
        promptTitle: record.title,
        promptLength: record.promptText.length,
        generating: false,
      });
      this.refreshTasks();
      toast('提示词已生成');
    } catch (err) {
      this.setData({ generating: false });
      toast(err instanceof Error ? err.message : '生成失败');
    }
  },

  async onExportPrompt() {
    if (!this.data.prompt) {
      toast('请先生成提示词');
      return;
    }
    if (this.data.exporting) return;
    this.setData({ exporting: true });
    try {
      const result = await exportPromptText(this.data.prompt, this.data.promptTitle);
      if (result.mode === 'shared') toast('已打开文件转发面板', 'success');
      else if (result.mode === 'clipboard') toast('文件已保存，提示词已复制');
      else toast(result.error ?? '导出失败');
    } finally {
      this.setData({ exporting: false });
    }
  },

  async onCopy() {
    if (!this.data.prompt) {
      toast('请先生成提示词');
      return;
    }
    const ok = await setClipboard(this.data.prompt);
    toast(ok ? '提示词已复制，去外部 AI 粘贴' : '复制失败');
  },

  onTaskTap(e: WechatMiniprogram.TouchEvent) {
    const id = String(e.currentTarget.dataset.id ?? '');
    const task = getStore().getPromptTasks().find((t) => t.id === id);
    if (!task) return;
    this.setData({
      prompt: task.promptText,
      promptTitle: task.title,
      promptLength: task.promptText.length,
    });
    wx.pageScrollTo({ scrollTop: 0, duration: 200 });
  },

  async onDeleteTask(e: WechatMiniprogram.TouchEvent) {
    const id = String(e.currentTarget.dataset.id ?? '');
    const ok = await showModal('删除任务记录', '仅删除本地的提示词任务记录，不影响已导入的题库。', '删除');
    if (!ok) return;
    getStore().removePromptTask(id);
    this.refreshTasks();
    toast('已删除');
  },

  onImport() {
    navigate('/packages/importer/pages/index/index');
  },
});