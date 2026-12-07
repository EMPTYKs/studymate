import { getStore } from '../../../../data/store';
import { subjectsForStage } from '../../../../config/subjects';
import { stageLabel, gradeLabel } from '../../../../config/labels';
import { prepareImport, commitImport } from '../../../../services/import-service';
import { requireParent } from '../../../../services/parent-guard';
import { navigate, toast } from '../../../../infrastructure/platform';
import { setClipboard, clipboardText } from '../../../../infrastructure/platform';
import { truncate } from '../../../../core/utils/text';

const SAMPLE = [
  '好的，下面是为二年级生成的练习，请查收：',
  '',
  '```json',
  JSON.stringify(
    {
      format: 'DPQB',
      schemaVersion: '3.0.0',
      manifest: {
        packageId: 'pkg_demo_ai_reply',
        revision: 1,
        source: 'ai_generated',
        language: 'zh-CN',
        verificationStatus: 'unverified',
      },
      bank: {
        id: 'bank_demo_ai_reply',
        title: 'AI 回复示例题库',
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
          content: [{ type: 'text', value: '6 + 7 = ?' }],
          interaction: { type: 'number_input' },
          answer: '13',
          explanation: '6 + 7 = 13。',
        },
        {
          id: 'q2',
          revision: 1,
          subject: 'math',
          type: 'single_choice',
          difficulty: 1,
          score: 5,
          knowledgePointIds: [],
          content: [{ type: 'text', value: '下面哪个算式的结果是 8？' }],
          interaction: {
            type: 'single_choice',
            options: [
              { id: 'A', text: '3 + 4' },
              { id: 'B', text: '4 + 4' },
              { id: 'C', text: '5 + 5' },
            ],
          },
          answer: 'B',
          explanation: '4 + 4 = 8。',
        },
      ],
      knowledgePoints: [],
      policies: {},
    },
    null,
    2,
  ),
  '```',
  '',
  '如果还需要更多题目，请告诉我。',
].join('\n');

interface IssueRow {
  key: number;
  level: string;
  code: string;
  message: string;
  path: string;
  suggestion: string;
}

function formatLabel(format: string): string {
  const map: Record<string, string> = {
    dpqb_json: 'DPQB JSON',
    legacy_json: '旧版 JSON',
    jsonl: 'JSONL',
    standard_text: '标准文本',
    mixed_json: 'AI 文本中的 JSON',
    unknown: '未知格式',
  };
  return map[format] ?? format;
}

Page({
  data: {
    fontScale: 1,
    authorized: false,
    profileName: '',
    stageText: '',
    gradeText: '',
    subjects: [] as Array<{ key: string; name: string }>,
    subjectIndex: 0,
    subjectName: '',
    title: '',
    text: '',
    fileName: '',
    parsing: false,
    committing: false,
    preview: null as null | {
      taskId: string;
      bankTitle: string;
      format: string;
      formatLabel: string;
      total: number;
      valid: number;
      rejected: number;
      duplicates: number;
      issueCount: number;
      warningCount: number;
      notes: string[];
    },
    issues: [] as IssueRow[],
    filteredIssues: [] as IssueRow[],
    issueFilter: 'all' as 'all' | 'error' | 'warning',
  },

  onLoad() {
    const store = getStore();
    this.setData({ fontScale: store.getSettings().fontScale });
    void this.init();
  },

  async init() {
    const store = getStore();
    await store.ensureInitialized();
    if (!(await requireParent(store, '导入题库需要家长验证'))) {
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
      stageText: stageLabel(profile.stage),
      gradeText: gradeLabel(profile.stage, profile.grade),
      subjects,
      subjectIndex: index,
      subjectName: subjects[index]?.name ?? '',
    });
  },

  onSubjectChange(e: WechatMiniprogram.PickerChange) {
    const index = Number(e.detail.value);
    this.setData({
      subjectIndex: index,
      subjectName: this.data.subjects[index]?.name ?? '',
    });
  },

  onTitleInput(e: WechatMiniprogram.Input) {
    this.setData({ title: e.detail.value });
  },

  onTextInput(e: WechatMiniprogram.Input) {
    this.setData({ text: e.detail.value });
  },

  async onPaste() {
    const text = await clipboardText();
    if (!text) {
      toast('剪贴板为空');
      return;
    }
    this.setData({ text, fileName: '剪贴板内容' });
  },

  onExample() {
    this.setData({ text: SAMPLE, fileName: '示例文本' });
    toast('已填入可直接导入的示例');
  },

  onChooseFile() {
    wx.chooseMessageFile({
      count: 1,
      type: 'file',
      extension: ['json', 'jsonl', 'txt', 'dpqb'],
      success: (res) => {
        const file = res.tempFiles[0];
        if (!file) return;
        if (file.size > 5 * 1024 * 1024) {
          toast('文件超过 5MB，请拆分后导入');
          return;
        }
        const store = getStore();
        void store.readExternalFile(file.path).then((content) => {
          if (content === null) {
            toast('读取文件失败');
            return;
          }
          this.setData({ text: content, fileName: file.name });
          toast(`已读取 ${file.name}`);
        });
      },
      fail: () => {
        // 用户取消不提示
      },
    });
  },

  async onParse() {
    if (this.data.parsing) return;
    if (!this.data.text.trim()) {
      toast('请先粘贴内容或选择文件');
      return;
    }
    const store = getStore();
    const profile = store.getCurrentProfile();
    if (!profile) {
      toast('请先创建档案');
      return;
    }
    const subject = this.data.subjects[this.data.subjectIndex];
    if (!subject) {
      toast('请选择科目');
      return;
    }
    this.setData({ parsing: true, preview: null, issues: [] });
    try {
      const preview = await prepareImport(store, {
        text: this.data.text,
        fileName: this.data.fileName || undefined,
        subject: subject.key,
        stage: profile.stage,
        grade: profile.grade,
        term: profile.term,
        title: this.data.title.trim() || undefined,
      });
      const issues: IssueRow[] = [...preview.issues, ...preview.warnings].map((issue, index) => ({
        key: index,
        level: issue.level,
        code: issue.code,
        message: issue.message,
        path: issue.path,
        suggestion: issue.suggestion ?? '',
      }));
      this.setData({
        preview: {
          taskId: preview.taskId,
          bankTitle: preview.bankTitle,
          format: preview.format,
          formatLabel: formatLabel(preview.format),
          total: preview.document?.questions.length ?? 0,
          valid: preview.acceptedQuestionIds.length,
          rejected: preview.rejectedQuestionIds.length,
          duplicates: preview.duplicateQuestions,
          issueCount: preview.issues.length,
          warningCount: preview.warnings.length,
          notes: preview.notes ?? [],
        },
        issues: issues.slice(0, 100),
        filteredIssues: issues.slice(0, 100),
        issueFilter: 'all',
      });
      if (preview.issues.length > 0) toast('校验发现问题，请查看详情');
      else if (preview.acceptedQuestionIds.length === 0) toast('没有可导入的有效题目');
      else toast(`校验通过，可导入 ${preview.acceptedQuestionIds.length} 题`);
    } catch (err) {
      toast(err instanceof Error ? err.message : '解析失败');
    } finally {
      this.setData({ parsing: false });
    }
  },

  async onCommit() {
    const preview = this.data.preview;
    if (!preview || this.data.committing) return;
    if (preview.valid === 0) {
      toast('没有可导入的有效题目');
      return;
    }
    this.setData({ committing: true });
    try {
      const result = await commitImport(getStore(), preview.taskId);
      toast(`已导入 ${result.imported} 题`, 'success');
      wx.redirectTo({ url: `/packages/banks/pages/detail/index?id=${result.bankId}` });
    } catch (err) {
      toast(err instanceof Error ? err.message : '导入失败');
      this.setData({ committing: false });
    }
  },

  async onCopyReport() {
    if (!this.data.preview) return;
    const lines = [
      `导入校验报告：${this.data.preview.bankTitle}`,
      `格式：${this.data.preview.formatLabel}`,
      `有效题目：${this.data.preview.valid}，无效：${this.data.preview.rejected}，重复：${this.data.preview.duplicates}`,
      '',
      ...this.data.preview.notes.map((note) => `[自动识别] ${note}`),
      ...this.data.issues.map(
        (i) => `[${i.level === 'error' ? '错误' : '提示'}] ${i.code} @ ${i.path}\n${i.message}${i.suggestion ? '\n建议：' + i.suggestion : ''}`,
      ),
    ];
    const ok = await setClipboard(lines.join('\n'));
    toast(ok ? '报告已复制' : '复制失败');
  },

  onReset() {
    this.setData({ preview: null, issues: [], text: '', fileName: '' });
  },

  onAi() {
    navigate('/packages/ai/pages/index/index');
  },

  onIssueTap(e: WechatMiniprogram.TouchEvent) {
    const message = String(e.currentTarget.dataset.message ?? '');
    if (message) {
      wx.showModal({ title: '校验详情', content: truncate(message, 400), showCancel: false });
    }
  },

  onIssueFilterTap(e: WechatMiniprogram.TouchEvent) {
    const filter = String(e.currentTarget.dataset.filter ?? 'all') as
      | 'all'
      | 'error'
      | 'warning';
    const filteredIssues =
      filter === 'all'
        ? this.data.issues
        : this.data.issues.filter((issue) => issue.level === filter);
    this.setData({ issueFilter: filter, filteredIssues });
  },
});