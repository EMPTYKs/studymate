import { getStore } from '../../../../data/store';
import { switchTab, toast } from '../../../../infrastructure/platform';

const STEPS = [
  {
    title: '档案与教材',
    icon: '档',
    color: '#4DB3FF',
    points: [
      '只需昵称、学段、年级与学期，不要求真实姓名、生日、学校或手机号。',
      '多孩子各自独立档案，题库共享，但答题、错题与掌握度严格隔离。',
      '教材目录需核验；未核验时按通用教学范围或你填写的已学范围出题。',
    ],
  },
  {
    title: '练习与交卷规则',
    icon: '答',
    color: '#FF9F43',
    points: [
      '正式练习与考试必须整卷最终交卷后才显示答案、分数和解析。',
      '答题卡只显示已答、未答和标记，不显示对错。',
      '退出可保存进度；未完成练习会出现在首页「继续」中。',
      '主观题交卷后进入待批改，由家长人工评分，报告自动重算。',
    ],
  },
  {
    title: '题库与 AI 出题',
    icon: '库',
    color: '#5AC8A8',
    points: [
      '内置原创题库可直接使用；导入题库支持 DPQB 3.0、JSONL 与标准文本。',
      'AI 工坊只生成提示词，不内置密钥、不自动调用外部 AI。',
      '把提示词复制到 DeepSeek、豆包、Claude、ChatGPT 等，再把 JSON 带回来导入。',
      '导入前逐题校验，错误题目隔离，不影响其他有效题目。',
    ],
  },
  {
    title: '隐私与备份',
    icon: '隐',
    color: '#FF7B9C',
    points: [
      '所有数据默认保存在本机，不上传云端，不接入第三方数据 SDK。',
      '卸载、清理微信或换机可能丢失数据，请定期在家长中心创建备份。',
      '家长 PIN 用于防止儿童误操作，不是高安全认证。',
      'AI 分析只使用你确认的匿名统计，不包含姓名、照片或原始录音。',
    ],
  },
];

Page({
  data: {
    fontScale: 1,
    step: 0,
    total: STEPS.length,
    steps: STEPS,
    current: STEPS[0],
    isLast: false,
    progress: 25,
  },

  onLoad() {
    this.setData({ fontScale: getStore().getSettings().fontScale });
    this.applyStep(0);
  },

  applyStep(step: number) {
    this.setData({
      step,
      current: STEPS[step],
      isLast: step === STEPS.length - 1,
      progress: Math.round(((step + 1) / STEPS.length) * 100),
    });
  },

  onNext() {
    if (this.data.step < STEPS.length - 1) {
      this.applyStep(this.data.step + 1);
      return;
    }
    this.complete(false);
  },

  onSkip() {
    this.complete(true);
  },

  complete(skipped: boolean) {
    const store = getStore();
    const settings = store.getSettings();
    settings.onboarding = {
      ...settings.onboarding,
      mainGuide: { version: 1, doneAt: Date.now(), skipped },
    };
    store.saveSettings(settings);
    toast(skipped ? '已跳过引导' : '引导已完成', 'success');
    switchTab('/pages/home/index');
  },
});