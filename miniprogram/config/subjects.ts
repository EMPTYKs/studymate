/** 科目注册表：小学与初中按地区/教材配置开设年级，不硬编码全国统一。 */
import type { Stage, SubjectDef } from '../core/domain/types';

const PRIMARY: Stage[] = ['primary'];
const JUNIOR: Stage[] = ['junior'];
const KINDER: Stage[] = ['kindergarten'];
/** 成人模式：高中、大学、考研、考公、职业资格、职场等自定义刷题。 */
const ADULT: Stage[] = ['adult', 'custom'];
const P1_6 = [1, 2, 3, 4, 5, 6];
const J7_9 = [7, 8, 9];

export interface SubjectMeta extends SubjectDef {
  defaultGrades: number[];
}

export const SUBJECTS: SubjectMeta[] = [
  // —— 幼儿园五领域 + 启蒙 ——
  {
    key: 'kg_health', name: '健康', shortName: '健康', icon: '健', color: '#5AC8A8',
    stages: KINDER, kindergartenDomain: '健康', types: ['single_choice', 'true_false'],
    editable: false, defaultGrades: [1, 2, 3],
  },
  {
    key: 'kg_language', name: '语言', shortName: '语言', icon: '语', color: '#FF9F43',
    stages: KINDER, kindergartenDomain: '语言', types: ['single_choice', 'fill_blank'],
    editable: false, defaultGrades: [1, 2, 3],
  },
  {
    key: 'kg_social', name: '社会', shortName: '社会', icon: '社', color: '#FF7B9C',
    stages: KINDER, kindergartenDomain: '社会', types: ['single_choice', 'true_false'],
    editable: false, defaultGrades: [1, 2, 3],
  },
  {
    key: 'kg_science', name: '科学', shortName: '科学', icon: '科', color: '#4DB3FF',
    stages: KINDER, kindergartenDomain: '科学', types: ['single_choice', 'true_false'],
    editable: false, defaultGrades: [1, 2, 3],
  },
  {
    key: 'kg_art', name: '艺术', shortName: '艺术', icon: '艺', color: '#B57BFF',
    stages: KINDER, kindergartenDomain: '艺术', types: ['single_choice'],
    editable: false, defaultGrades: [1, 2, 3],
  },
  {
    key: 'cognition', name: '认知启蒙', shortName: '认知', icon: '知', color: '#FFC542',
    stages: KINDER, kindergartenDomain: '认知', types: ['single_choice', 'number_input'],
    editable: true, defaultGrades: [1, 2, 3],
  },
  {
    key: 'math_enlightenment', name: '数学启蒙', shortName: '数启蒙', icon: '数', color: '#36CFC9',
    stages: KINDER, kindergartenDomain: '数学启蒙', types: ['number_input', 'single_choice'],
    editable: true, defaultGrades: [1, 2, 3],
  },
  {
    key: 'english_enlightenment', name: '英语启蒙', shortName: '英启蒙', icon: '英', color: '#7A9BFF',
    stages: KINDER, kindergartenDomain: '英语启蒙', types: ['single_choice', 'listening'],
    editable: true, defaultGrades: [1, 2, 3],
  },
  // —— 小学 ——
  { key: 'chinese', name: '语文', shortName: '语文', icon: '语', color: '#FF8A5B', stages: PRIMARY, types: ['single_choice', 'fill_blank', 'short_answer', 'essay', 'ordering'], editable: true, defaultGrades: P1_6 },
  { key: 'math', name: '数学', shortName: '数学', icon: '数', color: '#4DB3FF', stages: PRIMARY, types: ['number_input', 'single_choice', 'fill_blank', 'fraction_input'], editable: true, defaultGrades: P1_6 },
  { key: 'english', name: '英语', shortName: '英语', icon: '英', color: '#7A9BFF', stages: PRIMARY, types: ['single_choice', 'fill_blank', 'listening', 'short_answer'], editable: true, defaultGrades: [3, 4, 5, 6] },
  { key: 'foreign_language', name: '其他外语', shortName: '外语', icon: '外', color: '#9B8CFF', stages: PRIMARY, types: ['single_choice', 'fill_blank'], editable: true, defaultGrades: [] },
  { key: 'morality', name: '道德与法治', shortName: '道法', icon: '德', color: '#FF7B9C', stages: PRIMARY, types: ['single_choice', 'true_false', 'short_answer'], editable: true, defaultGrades: P1_6 },
  { key: 'science', name: '科学', shortName: '科学', icon: '科', color: '#36CFC9', stages: PRIMARY, types: ['single_choice', 'fill_blank', 'short_answer'], editable: true, defaultGrades: [1, 2, 3, 4, 5, 6] },
  { key: 'info_tech', name: '信息科技', shortName: '信息', icon: '信', color: '#5A8DEE', stages: PRIMARY, types: ['single_choice', 'true_false'], editable: true, defaultGrades: [3, 4, 5, 6] },
  { key: 'music', name: '音乐', shortName: '音乐', icon: '音', color: '#B57BFF', stages: PRIMARY, types: ['single_choice'], editable: true, defaultGrades: P1_6 },
  { key: 'art', name: '美术', shortName: '美术', icon: '美', color: '#FF9FC7', stages: PRIMARY, types: ['single_choice'], editable: true, defaultGrades: P1_6 },
  { key: 'pe', name: '体育与健康', shortName: '体育', icon: '体', color: '#5AC8A8', stages: PRIMARY, types: ['single_choice', 'true_false'], editable: true, defaultGrades: P1_6 },
  { key: 'labor', name: '劳动', shortName: '劳动', icon: '劳', color: '#FFB84D', stages: PRIMARY, types: ['single_choice', 'ordering'], editable: true, defaultGrades: P1_6 },
  { key: 'practice', name: '综合实践', shortName: '实践', icon: '综', color: '#68C79F', stages: PRIMARY, types: ['short_answer', 'single_choice'], editable: true, defaultGrades: P1_6 },
  { key: 'local', name: '地方与校本课程', shortName: '校本', icon: '本', color: '#9AA5B1', stages: [...PRIMARY, ...JUNIOR], types: ['single_choice', 'short_answer'], editable: true, defaultGrades: P1_6 },
  // —— 初中 ——
  { key: 'chinese_j', name: '语文', shortName: '语文', icon: '语', color: '#FF8A5B', stages: JUNIOR, types: ['single_choice', 'fill_blank', 'short_answer', 'essay', 'ordering'], editable: true, defaultGrades: J7_9 },
  { key: 'math_j', name: '数学', shortName: '数学', icon: '数', color: '#4DB3FF', stages: JUNIOR, types: ['number_input', 'single_choice', 'fill_blank', 'fraction_input'], editable: true, defaultGrades: J7_9 },
  { key: 'english_j', name: '英语', shortName: '英语', icon: '英', color: '#7A9BFF', stages: JUNIOR, types: ['single_choice', 'fill_blank', 'listening', 'short_answer'], editable: true, defaultGrades: J7_9 },
  { key: 'history', name: '历史', shortName: '历史', icon: '史', color: '#C08B5C', stages: JUNIOR, types: ['single_choice', 'ordering', 'short_answer'], editable: true, defaultGrades: J7_9 },
  { key: 'geography', name: '地理', shortName: '地理', icon: '地', color: '#4DA88A', stages: JUNIOR, types: ['single_choice', 'fill_blank'], editable: true, defaultGrades: [7, 8] },
  { key: 'physics', name: '物理', shortName: '物理', icon: '物', color: '#5A8DEE', stages: JUNIOR, types: ['single_choice', 'number_input', 'fill_blank'], editable: true, defaultGrades: [8, 9] },
  { key: 'chemistry', name: '化学', shortName: '化学', icon: '化', color: '#5AC8A8', stages: JUNIOR, types: ['single_choice', 'fill_blank'], editable: true, defaultGrades: [9] },
  { key: 'biology', name: '生物', shortName: '生物', icon: '生', color: '#68C79F', stages: JUNIOR, types: ['single_choice', 'fill_blank'], editable: true, defaultGrades: [7, 8] },
  { key: 'science_integrated', name: '科学（综合）', shortName: '综合科学', icon: '综', color: '#36CFC9', stages: JUNIOR, types: ['single_choice', 'short_answer'], editable: true, defaultGrades: J7_9 },
  { key: 'morality_j', name: '道德与法治', shortName: '道法', icon: '德', color: '#FF7B9C', stages: JUNIOR, types: ['single_choice', 'short_answer'], editable: true, defaultGrades: J7_9 },
  { key: 'info_tech_j', name: '信息科技', shortName: '信息', icon: '信', color: '#5A8DEE', stages: JUNIOR, types: ['single_choice', 'true_false'], editable: true, defaultGrades: J7_9 },
  { key: 'pe_j', name: '体育与健康', shortName: '体育', icon: '体', color: '#5AC8A8', stages: JUNIOR, types: ['single_choice'], editable: true, defaultGrades: J7_9 },
  { key: 'art_j', name: '美术', shortName: '美术', icon: '美', color: '#FF9FC7', stages: JUNIOR, types: ['single_choice'], editable: true, defaultGrades: J7_9 },
  { key: 'music_j', name: '音乐', shortName: '音乐', icon: '音', color: '#B57BFF', stages: JUNIOR, types: ['single_choice'], editable: true, defaultGrades: J7_9 },
  { key: 'labor_j', name: '劳动', shortName: '劳动', icon: '劳', color: '#FFB84D', stages: JUNIOR, types: ['single_choice', 'ordering'], editable: true, defaultGrades: J7_9 },
  { key: 'practice_j', name: '综合实践', shortName: '实践', icon: '综', color: '#68C79F', stages: JUNIOR, types: ['short_answer'], editable: true, defaultGrades: J7_9 },
  // —— 成人模式（无默认题库，只通过提示词生成/导入） ——
  { key: 'adult_general', name: '通用刷题', shortName: '通用', icon: '通', color: '#64748B', stages: ADULT, types: ['single_choice', 'multiple_choice', 'true_false', 'fill_blank', 'short_answer'], editable: true, defaultGrades: [] },
  { key: 'adult_civil', name: '行测', shortName: '行测', icon: '测', color: '#2563EB', stages: ADULT, types: ['single_choice', 'multiple_choice', 'true_false'], editable: true, defaultGrades: [] },
  { key: 'adult_essay', name: '申论与写作', shortName: '申论', icon: '申', color: '#0F766E', stages: ADULT, types: ['short_answer', 'essay', 'single_choice'], editable: true, defaultGrades: [] },
  { key: 'adult_politics', name: '政治理论', shortName: '政治', icon: '政', color: '#B91C1C', stages: ADULT, types: ['single_choice', 'multiple_choice', 'fill_blank', 'short_answer'], editable: true, defaultGrades: [] },
  { key: 'adult_english', name: '英语（考研/四六级/雅思）', shortName: '英语', icon: '英', color: '#7C3AED', stages: ADULT, types: ['single_choice', 'fill_blank', 'short_answer', 'essay'], editable: true, defaultGrades: [] },
  { key: 'adult_math', name: '数学（高数/考研）', shortName: '数学', icon: '数', color: '#1D4ED8', stages: ADULT, types: ['single_choice', 'fill_blank', 'number_input', 'short_answer'], editable: true, defaultGrades: [] },
  { key: 'adult_major', name: '专业课（考研/资格）', shortName: '专业课', icon: '专', color: '#9333EA', stages: ADULT, types: ['single_choice', 'multiple_choice', 'fill_blank', 'short_answer', 'essay'], editable: true, defaultGrades: [] },
  { key: 'adult_law', name: '法律与职业资格', shortName: '法律', icon: '法', color: '#B45309', stages: ADULT, types: ['single_choice', 'multiple_choice', 'true_false', 'short_answer'], editable: true, defaultGrades: [] },
  { key: 'adult_it', name: '计算机与编程', shortName: '编程', icon: '码', color: '#0891B2', stages: ADULT, types: ['single_choice', 'multiple_choice', 'fill_blank', 'short_answer'], editable: true, defaultGrades: [] },
  { key: 'adult_finance', name: '财经与证书', shortName: '财经', icon: '财', color: '#15803D', stages: ADULT, types: ['single_choice', 'multiple_choice', 'true_false', 'short_answer'], editable: true, defaultGrades: [] },
  { key: 'adult_interview', name: '面试与职场', shortName: '面试', icon: '面', color: '#C2410C', stages: ADULT, types: ['short_answer', 'essay', 'single_choice'], editable: true, defaultGrades: [] },
  { key: 'adult_language', name: '外语与小语种', shortName: '外语', icon: '外', color: '#4338CA', stages: ADULT, types: ['single_choice', 'fill_blank', 'short_answer'], editable: true, defaultGrades: [] },
];

export const SUBJECT_MAP: Record<string, SubjectMeta> = SUBJECTS.reduce(
  (acc, item) => {
    acc[item.key] = item;
    return acc;
  },
  {} as Record<string, SubjectMeta>,
);

export function getSubject(key: string): SubjectMeta | undefined {
  return SUBJECT_MAP[key];
}

export function subjectName(key: string): string {
  return SUBJECT_MAP[key]?.name ?? key;
}

export function subjectsForStage(stage: Stage): SubjectMeta[] {
  return SUBJECTS.filter((s) => s.stages.includes(stage));
}

/** 跨阶段统一的科目别名（用于统计聚合）。 */
export function subjectFamily(key: string): string {
  const map: Record<string, string> = {
    chinese_j: 'chinese',
    math_j: 'math',
    english_j: 'english',
    morality_j: 'morality',
    info_tech_j: 'info_tech',
    pe_j: 'pe',
    art_j: 'art',
    music_j: 'music',
    labor_j: 'labor',
    practice_j: 'practice',
  };
  return map[key] ?? key;
}

/** 自定义科目校验 */
export function validateCustomSubject(input: {
  key: string;
  name: string;
  types: string[];
}): string | null {
  if (!/^custom_[a-z0-9_]{2,30}$/.test(input.key)) {
    return '自定义科目 key 需以 custom_ 开头，仅含小写字母、数字和下划线';
  }
  if (!input.name.trim()) return '科目名称不能为空';
  if (input.types.length === 0) return '至少选择一种题型';
  if (SUBJECT_MAP[input.key]) return '科目已存在';
  return null;
}