/**
 * 内置原创体验题库。
 * 全部题目为原创，答案经过人工核对；不复制任何教材或商业试卷。
 * 首次启动时写入本地文件，用户可删除，删除后不会自动重装（除非版本升级且用户同意）。
 */
import type {
  AnswerKey,
  BankDocument,
  BankPolicies,
  BlankSpec,
  ContentBlock,
  Explanation,
  KnowledgePoint,
  Question,
  QuestionBank,
  QuestionType,
} from '../core/domain/types';

export const BUILTIN_VERSION = 1;
const FIXED_TIME = new Date(2026, 0, 1).getTime();

const POLICIES: BankPolicies = {
  mode: 'practice',
  gradingMode: 'final_submit',
  shuffleQuestions: false,
  shuffleOptions: true,
  showAnswerBeforeSubmit: false,
  showAnalysisBeforeSubmit: false,
};

interface QSeed {
  id: string;
  subject: string;
  type: QuestionType;
  difficulty: 1 | 2 | 3 | 4 | 5;
  score?: number;
  kp: string;
  text: string;
  options?: Array<{ id: string; text: string }>;
  answer: AnswerKey['answer'];
  explanation: string;
  steps?: string[];
  mistakes?: string[];
  blanks?: BlankSpec[];
  keyboard?: 'number' | 'text' | 'fraction' | 'english';
  language?: string;
}

function buildBank(
  bank: Omit<QuestionBank, 'questionCount' | 'createdAt' | 'updatedAt' | 'revision'>,
  kps: KnowledgePoint[],
  seeds: QSeed[],
): BankDocument {
  const questions: Question[] = [];
  const answerKeys: AnswerKey[] = [];
  const explanations: Explanation[] = [];
  for (const seed of seeds) {
    const content: ContentBlock[] = [{ type: 'text', value: seed.text }];
    const question: Question = {
      id: seed.id,
      revision: 1,
      subject: seed.subject,
      type: seed.type,
      difficulty: seed.difficulty,
      score: seed.score ?? 5,
      knowledgePointIds: [seed.kp],
      content,
      interaction: {
        type: seed.type,
        options: seed.options,
        blanks: seed.blanks,
        keyboard: seed.keyboard,
      },
      source: 'builtin',
      verificationStatus: 'verified',
    };
    if (seed.type === 'listening') {
      question.interaction.playLimit = 2;
      question.speech = { language: seed.language ?? 'zh-CN', text: seed.text };
    }
    questions.push(question);
    answerKeys.push({ questionId: seed.id, revision: 1, answer: seed.answer });
    explanations.push({
      questionId: seed.id,
      revision: 1,
      summary: seed.explanation,
      steps: seed.steps,
      commonMistakes: seed.mistakes,
    });
  }
  return {
    bank: {
      ...bank,
      questionCount: questions.length,
      revision: 1,
      createdAt: FIXED_TIME,
      updatedAt: FIXED_TIME,
    },
    questions,
    answerKeys,
    explanations,
    rubrics: [],
    knowledgePoints: kps,
    assets: [],
    policies: POLICIES,
  };
}

const mathBank = buildBank(
  {
    id: 'builtin_math_g2_add_sub',
    title: '二年级 · 20以内加减法',
    stage: 'primary',
    grade: 2,
    term: 'first',
    subject: 'math',
    tags: ['内置', '口算', '20以内'],
    source: 'builtin',
    verificationStatus: 'verified',
    description: '通用教学范围内的原创口算题，用于首次体验。',
  },
  [
    { id: 'kp_g2_add_sub', name: '20以内加减法', subject: 'math', stage: 'primary', grade: 2 },
  ],
  [
    { id: 'builtin_math_g2_1', subject: 'math', type: 'number_input', difficulty: 1, kp: 'kp_g2_add_sub', text: '8 + 7 = ?', answer: { rule: 'number', value: '15', tolerance: 0 }, explanation: '8 加 7 等于 15。', steps: ['8 + 7 = 15'], keyboard: 'number' },
    { id: 'builtin_math_g2_2', subject: 'math', type: 'number_input', difficulty: 1, kp: 'kp_g2_add_sub', text: '13 − 5 = ?', answer: { rule: 'number', value: '8', tolerance: 0 }, explanation: '13 减 5 等于 8。', steps: ['13 − 5 = 8'], keyboard: 'number' },
    { id: 'builtin_math_g2_3', subject: 'math', type: 'number_input', difficulty: 1, kp: 'kp_g2_add_sub', text: '9 + 6 = ?', answer: { rule: 'number', value: '15', tolerance: 0 }, explanation: '9 加 6 等于 15。', steps: ['9 + 6 = 15'], keyboard: 'number' },
    { id: 'builtin_math_g2_4', subject: 'math', type: 'number_input', difficulty: 2, kp: 'kp_g2_add_sub', text: '17 − 9 = ?', answer: { rule: 'number', value: '8', tolerance: 0 }, explanation: '17 减 9 等于 8。', steps: ['17 − 9 = 8'], keyboard: 'number' },
    { id: 'builtin_math_g2_5', subject: 'math', type: 'number_input', difficulty: 1, kp: 'kp_g2_add_sub', text: '6 + 7 = ?', answer: { rule: 'number', value: '13', tolerance: 0 }, explanation: '6 加 7 等于 13。', steps: ['6 + 7 = 13'], keyboard: 'number' },
    { id: 'builtin_math_g2_6', subject: 'math', type: 'number_input', difficulty: 2, kp: 'kp_g2_add_sub', text: '14 − 6 = ?', answer: { rule: 'number', value: '8', tolerance: 0 }, explanation: '14 减 6 等于 8。', steps: ['14 − 6 = 8'], keyboard: 'number' },
    { id: 'builtin_math_g2_7', subject: 'math', type: 'number_input', difficulty: 1, kp: 'kp_g2_add_sub', text: '5 + 8 = ?', answer: { rule: 'number', value: '13', tolerance: 0 }, explanation: '5 加 8 等于 13。', steps: ['5 + 8 = 13'], keyboard: 'number' },
    { id: 'builtin_math_g2_8', subject: 'math', type: 'number_input', difficulty: 2, kp: 'kp_g2_add_sub', text: '12 − 4 = ?', answer: { rule: 'number', value: '8', tolerance: 0 }, explanation: '12 减 4 等于 8。', steps: ['12 − 4 = 8'], keyboard: 'number' },
    {
      id: 'builtin_math_g2_9',
      subject: 'math',
      type: 'single_choice',
      difficulty: 2,
      kp: 'kp_g2_add_sub',
      text: '比较大小：11 ○ 13，○ 里应填什么？',
      options: [
        { id: 'A', text: '<' },
        { id: 'B', text: '=' },
        { id: 'C', text: '>' },
      ],
      answer: { rule: 'choice', values: ['A'] },
      explanation: '11 比 13 小，所以填“<”。',
    },
    {
      id: 'builtin_math_g2_10',
      subject: 'math',
      type: 'fill_blank',
      difficulty: 3,
      score: 10,
      kp: 'kp_g2_add_sub',
      text: '小明有 9 支铅笔，又买了 6 支，现在一共有多少支？',
      blanks: [{ id: 'b1', label: '支', kind: 'number' }],
      answer: {
        rule: 'blanks',
        blanks: [{ id: 'b1', rule: 'number', value: '15' }],
      },
      explanation: '求一共有多少支，用加法：9 + 6 = 15（支）。',
      steps: ['9 + 6 = 15', '答：一共有 15 支。'],
      mistakes: ['把“又买了”误认为减法'],
      keyboard: 'number',
    },
  ],
);

const chineseBank = buildBank(
  {
    id: 'builtin_chinese_g3_basics',
    title: '三年级 · 字词与古诗',
    stage: 'primary',
    grade: 3,
    term: 'first',
    subject: 'chinese',
    tags: ['内置', '语文', '古诗'],
    source: 'builtin',
    verificationStatus: 'verified',
    description: '原创语文基础题，覆盖古诗、字词与近反义词。',
  },
  [{ id: 'kp_g3_chinese', name: '三年级语文基础', subject: 'chinese', stage: 'primary', grade: 3 }],
  [
    {
      id: 'builtin_cn_1',
      subject: 'chinese',
      type: 'single_choice',
      difficulty: 2,
      kp: 'kp_g3_chinese',
      text: '“床前明月光”的下一句是什么？',
      options: [
        { id: 'A', text: '疑是地上霜' },
        { id: 'B', text: '春眠不觉晓' },
        { id: 'C', text: '处处闻啼鸟' },
        { id: 'D', text: '低头思故乡' },
      ],
      answer: { rule: 'choice', values: ['A'] },
      explanation: '出自李白的《静夜思》：“床前明月光，疑是地上霜。”',
    },
    {
      id: 'builtin_cn_2',
      subject: 'chinese',
      type: 'single_choice',
      difficulty: 2,
      kp: 'kp_g3_chinese',
      text: '“春眠不觉晓，处处闻啼鸟”的作者是谁？',
      options: [
        { id: 'A', text: '李白' },
        { id: 'B', text: '孟浩然' },
        { id: 'C', text: '杜甫' },
        { id: 'D', text: '王维' },
      ],
      answer: { rule: 'choice', values: ['B'] },
      explanation: '这两句出自唐代诗人孟浩然的《春晓》。',
    },
    {
      id: 'builtin_cn_3',
      subject: 'chinese',
      type: 'fill_blank',
      difficulty: 2,
      kp: 'kp_g3_chinese',
      text: '写出“美丽”的近义词（写一个即可）。',
      blanks: [{ id: 'b1', kind: 'text', placeholder: '近义词' }],
      answer: {
        rule: 'blanks',
        blanks: [
          { id: 'b1', rule: 'text', value: '漂亮', alternatives: ['好看', '秀丽', '俊美'] },
        ],
      },
      explanation: '“美丽”可以换成“漂亮”“好看”等意思相近的词。',
    },
    {
      id: 'builtin_cn_4',
      subject: 'chinese',
      type: 'fill_blank',
      difficulty: 2,
      kp: 'kp_g3_chinese',
      text: '写出“寒冷”的反义词。',
      blanks: [{ id: 'b1', kind: 'text', placeholder: '反义词' }],
      answer: {
        rule: 'blanks',
        blanks: [{ id: 'b1', rule: 'text', value: '温暖', alternatives: ['暖和', '炎热'] }],
      },
      explanation: '“寒冷”表示冷，相反的是“温暖”或“暖和”。',
    },
    {
      id: 'builtin_cn_5',
      subject: 'chinese',
      type: 'single_choice',
      difficulty: 2,
      kp: 'kp_g3_chinese',
      text: '下面哪一个词中的“拔”使用正确？',
      options: [
        { id: 'A', text: '拔草' },
        { id: 'B', text: '拨草' },
        { id: 'C', text: '拔打电话' },
        { id: 'D', text: '拨萝卜' },
      ],
      answer: { rule: 'choice', values: ['A'] },
      explanation: '“拔”表示把东西往外拉，如“拔草”“拔萝卜”；“拨”表示用手指或工具推动，如“拨打电话”。',
      mistakes: ['混淆“拔”与“拨”'],
    },
    {
      id: 'builtin_cn_6',
      subject: 'chinese',
      type: 'fill_blank',
      difficulty: 3,
      kp: 'kp_g3_chinese',
      text: '把句子补充完整：弯弯的月亮像一只小小的（ ）。',
      blanks: [{ id: 'b1', kind: 'text', placeholder: '填写合适的事物' }],
      answer: {
        rule: 'blanks',
        blanks: [{ id: 'b1', rule: 'text', value: '船', alternatives: ['小船', '弯刀'] }],
      },
      explanation: '这是比喻句，月亮弯弯的，可以比作小船。答案不唯一，符合形状特点即可。',
    },
    {
      id: 'builtin_cn_7',
      subject: 'chinese',
      type: 'single_choice',
      difficulty: 2,
      kp: 'kp_g3_chinese',
      text: '“今天天气真好□我们一起去公园吧！”□ 中应填入什么标点？',
      options: [
        { id: 'A', text: '，' },
        { id: 'B', text: '。' },
        { id: 'C', text: '？' },
        { id: 'D', text: '！' },
      ],
      answer: { rule: 'choice', values: ['A'] },
      explanation: '两个分句之间表示停顿，用逗号；句末用感叹号表达心情。',
    },
    {
      id: 'builtin_cn_8',
      subject: 'chinese',
      type: 'fill_blank',
      difficulty: 2,
      kp: 'kp_g3_chinese',
      text: '组词：请用“静”组一个词语。',
      blanks: [{ id: 'b1', kind: 'text', placeholder: '含“静”的词语' }],
      answer: {
        rule: 'blanks',
        blanks: [
          { id: 'b1', rule: 'text', value: '安静', alternatives: ['平静', '宁静', '静止', '静悄悄'] },
        ],
      },
      explanation: '“静”可以组成“安静”“平静”“宁静”等词语。',
    },
  ],
);

const englishBank = buildBank(
  {
    id: 'builtin_english_g3_words',
    title: '三年级 · 日常英语词汇',
    stage: 'primary',
    grade: 3,
    term: 'first',
    subject: 'english',
    tags: ['内置', '英语', '词汇'],
    source: 'builtin',
    verificationStatus: 'verified',
    description: '原创英语词汇与简单句练习。',
  },
  [{ id: 'kp_g3_english', name: '三年级英语词汇', subject: 'english', stage: 'primary', grade: 3 }],
  [
    {
      id: 'builtin_en_1',
      subject: 'english',
      type: 'single_choice',
      difficulty: 1,
      kp: 'kp_g3_english',
      text: 'Which one is a fruit?',
      options: [
        { id: 'A', text: 'Apple' },
        { id: 'B', text: 'Chair' },
        { id: 'C', text: 'Desk' },
      ],
      answer: { rule: 'choice', values: ['A'] },
      explanation: 'Apple 是苹果，属于水果；Chair 是椅子，Desk 是书桌。',
      language: 'en-US',
    },
    {
      id: 'builtin_en_2',
      subject: 'english',
      type: 'single_choice',
      difficulty: 1,
      kp: 'kp_g3_english',
      text: '“书包”的英文是什么？',
      options: [
        { id: 'A', text: 'book' },
        { id: 'B', text: 'bag' },
        { id: 'C', text: 'ball' },
      ],
      answer: { rule: 'choice', values: ['B'] },
      explanation: 'bag 表示书包/包；book 是书；ball 是球。',
    },
    {
      id: 'builtin_en_3',
      subject: 'english',
      type: 'fill_blank',
      difficulty: 2,
      kp: 'kp_g3_english',
      text: '“red” 的中文意思是什么？',
      blanks: [{ id: 'b1', kind: 'text', placeholder: '中文意思' }],
      answer: {
        rule: 'blanks',
        blanks: [{ id: 'b1', rule: 'text', value: '红色', alternatives: ['红'] }],
      },
      explanation: 'red 表示红色。',
    },
    {
      id: 'builtin_en_4',
      subject: 'english',
      type: 'single_choice',
      difficulty: 1,
      kp: 'kp_g3_english',
      text: '“Good morning” 是什么意思？',
      options: [
        { id: 'A', text: '早上好' },
        { id: 'B', text: '晚上好' },
        { id: 'C', text: '再见' },
      ],
      answer: { rule: 'choice', values: ['A'] },
      explanation: 'Good morning 是“早上好”。',
    },
    {
      id: 'builtin_en_5',
      subject: 'english',
      type: 'single_choice',
      difficulty: 1,
      kp: 'kp_g3_english',
      text: 'Which number is “three”?',
      options: [
        { id: 'A', text: '2' },
        { id: 'B', text: '3' },
        { id: 'C', text: '4' },
      ],
      answer: { rule: 'choice', values: ['B'] },
      explanation: 'three 表示数字 3。',
    },
    {
      id: 'builtin_en_6',
      subject: 'english',
      type: 'fill_blank',
      difficulty: 2,
      kp: 'kp_g3_english',
      text: '补全单词：c_t（猫）',
      blanks: [{ id: 'b1', kind: 'text', placeholder: '缺少的字母' }],
      answer: {
        rule: 'blanks',
        blanks: [{ id: 'b1', rule: 'text', value: 'a', caseSensitive: false }],
      },
      explanation: 'cat 表示猫，缺少字母 a。',
    },
    {
      id: 'builtin_en_7',
      subject: 'english',
      type: 'single_choice',
      difficulty: 2,
      kp: 'kp_g3_english',
      text: '“How old are you?” 最合适的回答是：',
      options: [
        { id: 'A', text: "I'm nine." },
        { id: 'B', text: "I'm fine." },
        { id: 'C', text: "It's red." },
      ],
      answer: { rule: 'choice', values: ['A'] },
      explanation: 'How old are you? 问年龄，应回答年龄，如 I’m nine.（我九岁。）',
    },
    {
      id: 'builtin_en_8',
      subject: 'english',
      type: 'single_choice',
      difficulty: 1,
      kp: 'kp_g3_english',
      text: 'Which one can fly?',
      options: [
        { id: 'A', text: 'Bird' },
        { id: 'B', text: 'Fish' },
        { id: 'C', text: 'Dog' },
      ],
      answer: { rule: 'choice', values: ['A'] },
      explanation: 'Bird（鸟）会飞，Fish（鱼）和 Dog（狗）不会飞。',
    },
  ],
);

const kindergartenBank = buildBank(
  {
    id: 'builtin_kindergarten_cognition',
    title: '幼儿 · 颜色形状与数数',
    stage: 'kindergarten',
    grade: 2,
    term: 'first',
    subject: 'cognition',
    tags: ['内置', '幼儿', '认知'],
    source: 'builtin',
    verificationStatus: 'verified',
    description: '大图大字、短任务，适合幼儿启蒙。',
  },
  [{ id: 'kp_kg_cognition', name: '幼儿颜色形状与数数', subject: 'cognition', stage: 'kindergarten', grade: 2 }],
  [
    {
      id: 'builtin_kg_1',
      subject: 'cognition',
      type: 'single_choice',
      difficulty: 1,
      kp: 'kp_kg_cognition',
      text: '苹果是什么颜色的？',
      options: [
        { id: 'A', text: '红色' },
        { id: 'B', text: '蓝色' },
        { id: 'C', text: '黑色' },
      ],
      answer: { rule: 'choice', values: ['A'] },
      explanation: '常见的苹果是红色的。',
    },
    {
      id: 'builtin_kg_2',
      subject: 'cognition',
      type: 'single_choice',
      difficulty: 1,
      kp: 'kp_kg_cognition',
      text: '下面哪个东西是圆形的？',
      options: [
        { id: 'A', text: '皮球' },
        { id: 'B', text: '书本' },
        { id: 'C', text: '尺子' },
      ],
      answer: { rule: 'choice', values: ['A'] },
      explanation: '皮球是圆形的。',
    },
    {
      id: 'builtin_kg_3',
      subject: 'cognition',
      type: 'number_input',
      difficulty: 1,
      kp: 'kp_kg_cognition',
      text: '数一数：★★★ 一共有几颗星星？',
      answer: { rule: 'number', value: '3', tolerance: 0 },
      explanation: '图中一共有 3 颗星星。',
      keyboard: 'number',
    },
    {
      id: 'builtin_kg_4',
      subject: 'cognition',
      type: 'single_choice',
      difficulty: 1,
      kp: 'kp_kg_cognition',
      text: '大象和蚂蚁，谁更大？',
      options: [
        { id: 'A', text: '大象' },
        { id: 'B', text: '蚂蚁' },
      ],
      answer: { rule: 'choice', values: ['A'] },
      explanation: '大象比蚂蚁大得多。',
    },
    {
      id: 'builtin_kg_5',
      subject: 'cognition',
      type: 'single_choice',
      difficulty: 1,
      kp: 'kp_kg_cognition',
      text: '哪种动物会飞？',
      options: [
        { id: 'A', text: '小鸟' },
        { id: 'B', text: '小鱼' },
        { id: 'C', text: '小猫' },
      ],
      answer: { rule: 'choice', values: ['A'] },
      explanation: '小鸟有翅膀，会飞。',
    },
    {
      id: 'builtin_kg_6',
      subject: 'cognition',
      type: 'single_choice',
      difficulty: 1,
      kp: 'kp_kg_cognition',
      text: '下雨的时候，我们用什么遮雨？',
      options: [
        { id: 'A', text: '雨伞' },
        { id: 'B', text: '扇子' },
        { id: 'C', text: '帽子' },
      ],
      answer: { rule: 'choice', values: ['A'] },
      explanation: '下雨时打雨伞可以遮雨。',
    },
    {
      id: 'builtin_kg_7',
      subject: 'cognition',
      type: 'number_input',
      difficulty: 2,
      kp: 'kp_kg_cognition',
      text: '三角形有几条边？',
      answer: { rule: 'number', value: '3', tolerance: 0 },
      explanation: '三角形有 3 条边。',
      keyboard: 'number',
    },
    {
      id: 'builtin_kg_8',
      subject: 'cognition',
      type: 'single_choice',
      difficulty: 2,
      kp: 'kp_kg_cognition',
      text: '排队时，小明前面有 2 个人，后面有 1 个人，这一队一共有几个人？',
      options: [
        { id: 'A', text: '3 个' },
        { id: 'B', text: '4 个' },
        { id: 'C', text: '5 个' },
      ],
      answer: { rule: 'choice', values: ['B'] },
      explanation: '前面 2 人 + 小明自己 + 后面 1 人 = 4 人。',
    },
  ],
);

const juniorMathBank = buildBank(
  {
    id: 'builtin_math_g7_rational',
    title: '七年级 · 有理数运算',
    stage: 'junior',
    grade: 7,
    term: 'first',
    subject: 'math',
    tags: ['内置', '初中', '有理数'],
    source: 'builtin',
    verificationStatus: 'verified',
    description: '有理数加减乘除与绝对值基础练习。',
  },
  [{ id: 'kp_g7_rational', name: '有理数运算', subject: 'math', stage: 'junior', grade: 7 }],
  [
    { id: 'builtin_j7_1', subject: 'math', type: 'number_input', difficulty: 2, kp: 'kp_g7_rational', text: '(−3) + 5 = ?', answer: { rule: 'number', value: '2' }, explanation: '异号两数相加，取绝对值较大的符号，并用较大的绝对值减去较小的绝对值：5 − 3 = 2。', keyboard: 'number' },
    { id: 'builtin_j7_2', subject: 'math', type: 'number_input', difficulty: 2, kp: 'kp_g7_rational', text: '2 − (−4) = ?', answer: { rule: 'number', value: '6' }, explanation: '减去一个数等于加上它的相反数：2 + 4 = 6。', mistakes: ['忘记负负得正'], keyboard: 'number' },
    { id: 'builtin_j7_3', subject: 'math', type: 'number_input', difficulty: 2, kp: 'kp_g7_rational', text: '(−2) × 3 = ?', answer: { rule: 'number', value: '-6' }, explanation: '异号两数相乘得负：2 × 3 = 6，所以结果是 −6。', keyboard: 'number' },
    { id: 'builtin_j7_4', subject: 'math', type: 'number_input', difficulty: 2, kp: 'kp_g7_rational', text: '−8 ÷ 2 = ?', answer: { rule: 'number', value: '-4' }, explanation: '异号两数相除得负：8 ÷ 2 = 4，所以结果是 −4。', keyboard: 'number' },
    { id: 'builtin_j7_5', subject: 'math', type: 'number_input', difficulty: 1, kp: 'kp_g7_rational', text: '|−7| = ?', answer: { rule: 'number', value: '7' }, explanation: '一个负数的绝对值是它的相反数，|−7| = 7。', keyboard: 'number' },
    {
      id: 'builtin_j7_6',
      subject: 'math',
      type: 'single_choice',
      difficulty: 2,
      kp: 'kp_g7_rational',
      text: '比较大小：−3 ○ −5，○ 里应填什么？',
      options: [
        { id: 'A', text: '<' },
        { id: 'B', text: '=' },
        { id: 'C', text: '>' },
      ],
      answer: { rule: 'choice', values: ['C'] },
      explanation: '两个负数比较，绝对值大的反而小。|−3| < |−5|，所以 −3 > −5。',
      mistakes: ['误以为 −5 更大'],
    },
  ],
);

export function getBuiltinBanks(): BankDocument[] {
  return [mathBank, chineseBank, englishBank, kindergartenBank, juniorMathBank];
}

const BUILTIN_BANK_IDS = new Set(getBuiltinBanks().map((b) => b.bank.id));

/** 内置题库只服务于儿童端；成人端不展示，也不作为默认题目。 */
export function isBuiltinBankId(bankId: string): boolean {
  return BUILTIN_BANK_IDS.has(bankId) || bankId.startsWith('builtin_');
}

/** 首页体验入口使用的题库 ID */
export const EXPERIENCE_BANK_ID = 'builtin_math_g2_add_sub';