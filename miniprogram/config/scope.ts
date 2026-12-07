/**
 * 默认出题范围（通用教学区间，非精确教材目录）。
 * 教材精确目录需核验后导入；未核验时以此作为保守范围，并明确标记。
 */
import type { Stage } from '../core/domain/types';

export interface ScopeTemplate {
  stage: Stage;
  grades: number[];
  subjectFamily: string;
  summary: string;
  topics: string[];
  excluded: string[];
  verified: false;
}

function scope(
  stage: Stage,
  grades: number[],
  subjectFamily: string,
  summary: string,
  topics: string[],
  excluded: string[] = [],
): ScopeTemplate {
  return { stage, grades, subjectFamily, summary, topics, excluded, verified: false };
}

export const SCOPE_TEMPLATES: ScopeTemplate[] = [
  // 幼儿园
  scope('kindergarten', [1], 'math', '少量物品、颜色、形状、大小', ['5以内数量', '颜色辨认', '基本形状', '大小比较']),
  scope('kindergarten', [1], 'chinese', '听说、图物对应', ['日常用语', '看图说话', '简单儿歌']),
  scope('kindergarten', [2], 'math', '数量比较、分类、简单规律、空间', ['10以内数量', '分类', '简单规律', '上下前后']),
  scope('kindergarten', [2], 'chinese', '看图表达、故事理解', ['故事问答', '口语表达']),
  scope('kindergarten', [3], 'math', '数与量、简单加减、图形、排序', ['10以内加减', '图形组合', '排序']),
  scope('kindergarten', [3], 'chinese', '口语、前书写、可选拼音启蒙', ['拼音认读', '前书写', '口语表达']),
  scope('kindergarten', [3], 'english', '字母及词汇启蒙，避免超前学科化', ['26个字母', '日常词汇听读']),
  // 小学数学
  scope('primary', [1], 'math', '10/20/100以内数与加减、认识图形', ['20以内加减', '100以内数的认识', '常见图形']),
  scope('primary', [2], 'math', '表内乘除、进退位、长度与时间', ['表内乘法', '除法初步', '长度单位', '认识时间']),
  scope('primary', [3], 'math', '多位数乘除、周长面积初步', ['多位数乘一位数', '除数是一位数的除法', '长方形周长', '面积初步']),
  scope('primary', [4], 'math', '混合运算、运算律、小数', ['四则混合运算', '运算律', '小数加减法']),
  scope('primary', [5], 'math', '分数、小数乘除、简易方程、体积', ['分数加减', '小数乘除', '简易方程', '长方体体积']),
  scope('primary', [6], 'math', '分数、百分数、比例、圆、统计', ['分数乘除', '百分数', '比例', '圆', '统计图']),
  scope('primary', [1, 2], 'chinese', '拼音、识字、基础词句', ['拼音', '常用字词', '简单句子']),
  scope('primary', [3, 4], 'chinese', '词句、段落、阅读、习作', ['词语搭配', '段落理解', '古诗', '习作']),
  scope('primary', [5, 6], 'chinese', '阅读策略、习作、古诗、综合复习', ['阅读理解', '古诗文', '习作']),
  scope('primary', [3, 4], 'english', '基础词汇、简单句、日常对话', ['日常词汇', '简单句', '问候对话']),
  scope('primary', [5, 6], 'english', '时态入门、阅读、写作', ['一般现在时', '一般过去时', '短文阅读', '书面表达']),
  // 初中
  scope('junior', [7], 'math', '有理数、整式、方程、不等式、几何基础', ['有理数运算', '整式加减', '一元一次方程', '不等式', '相交线与平行线']),
  scope('junior', [8], 'math', '因式分解、分式、根式、函数、几何', ['因式分解', '分式', '二次根式', '一次函数', '全等三角形']),
  scope('junior', [9], 'math', '二次方程、二次函数、圆、概率、综合', ['一元二次方程', '二次函数', '圆', '概率']),
  scope('junior', [7, 8, 9], 'chinese', '现代文、古诗文、写作', ['现代文阅读', '文言文', '古诗词', '写作']),
  scope('junior', [7, 8, 9], 'english', '英语综合听说读写', ['词汇', '语法', '阅读', '写作', '听力']),
  scope('junior', [8, 9], 'physics', '力热声光电磁与实验', ['力', '运动', '声', '光', '电', '实验']),
  scope('junior', [9], 'chemistry', '物质、反应、实验与安全', ['物质构成', '化学式', '化学方程式', '实验安全']),
  scope('junior', [7, 8], 'biology', '细胞、人体、植物、生态', ['细胞', '人体系统', '植物', '生态系统']),
  scope('junior', [7, 8, 9], 'history', '时序、史料、因果', ['中国古代史', '近代史', '世界史']),
  scope('junior', [7, 8], 'geography', '地图、自然、人文、区域', ['经纬度', '地图', '气候', '中国地理']),
  scope('junior', [7, 8, 9], 'morality', '规则、权利义务、情景分析', ['规则', '权利义务', '情景分析']),
];

export function scopeFor(stage: Stage, grade: number, subjectFamily: string): ScopeTemplate | null {
  const exact = SCOPE_TEMPLATES.find(
    (s) => s.stage === stage && s.grades.includes(grade) && s.subjectFamily === subjectFamily,
  );
  if (exact) return exact;
  const family = SCOPE_TEMPLATES.find(
    (s) => s.stage === stage && s.subjectFamily === subjectFamily,
  );
  return family ?? null;
}

export function scopeSummary(template: ScopeTemplate | null): string {
  if (!template) return '未配置教材与范围，请先在校本设置中选择学段科目，或粘贴已学章节。';
  return template.summary;
}

export function scopePromptText(template: ScopeTemplate | null): string {
  if (!template) return '未提供';
  return `${template.summary}；知识点：${template.topics.join('、')}`;
}