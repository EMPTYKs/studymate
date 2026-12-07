/** 学段与年级配置。儿童端：幼儿园 / 小学 / 初中；成人端：自定义刷题。 */
import type { Stage, SchoolSystem, Term, LearningMode } from '../core/domain/types';

export const STAGE_LABELS: Record<Stage, string> = {
  kindergarten: '幼儿园',
  primary: '小学',
  junior: '初中',
  adult: '成人模式',
  custom: '成人模式',
};

export const KINDERGARTEN_GRADES: Record<number, string> = {
  1: '小班',
  2: '中班',
  3: '大班',
};

export const PRIMARY_GRADES: Record<number, string> = {
  1: '一年级',
  2: '二年级',
  3: '三年级',
  4: '四年级',
  5: '五年级',
  6: '六年级',
};

export const JUNIOR_GRADES: Record<number, string> = {
  7: '七年级',
  8: '八年级',
  9: '九年级',
};

export const TERM_LABELS: Record<Term, string> = {
  first: '上册',
  second: '下册',
};

export const SCHOOL_SYSTEM_LABELS: Record<SchoolSystem, string> = {
  '6-3': '六三学制',
  '5-4': '五四学制',
  custom: '自定义学制',
};

/** 幼儿园 1-3、小学 1-6（内部对话统一为 1-6）、初中 7-9。 */
export const GRADE_MIN = 1;
export const GRADE_MAX = 9;

export function isAdultStage(stage: Stage): boolean {
  return stage === 'adult' || stage === 'custom';
}

/** 根据档案学段得到产品模式。 */
export function modeOf(stage: Stage): LearningMode {
  return isAdultStage(stage) ? 'adult' : 'kids';
}

export function gradeLabel(stage: Stage, grade: number): string {
  if (isAdultStage(stage)) return '自定义刷题';
  if (stage === 'kindergarten') return KINDERGARTEN_GRADES[grade] ?? `${grade}班`;
  return PRIMARY_GRADES[grade] ?? JUNIOR_GRADES[grade] ?? `${grade}年级`;
}

export function stageLabel(stage: Stage): string {
  return STAGE_LABELS[stage] ?? '成人模式';
}

export function stageOfGrade(grade: number): Stage {
  if (grade <= 3) return 'kindergarten';
  if (grade <= 6) return 'primary';
  return 'junior';
}

export function gradeOptions(stage: Stage): Array<{ value: number; label: string }> {
  if (isAdultStage(stage)) return [{ value: 0, label: '自定义刷题' }];
  if (stage === 'kindergarten') {
    return [1, 2, 3].map((g) => ({ value: g, label: KINDERGARTEN_GRADES[g] }));
  }
  if (stage === 'primary') {
    return [1, 2, 3, 4, 5, 6].map((g) => ({ value: g, label: PRIMARY_GRADES[g] }));
  }
  return [7, 8, 9].map((g) => ({ value: g, label: JUNIOR_GRADES[g] }));
}

export function profileSummary(stage: Stage, grade: number, term: Term): string {
  if (isAdultStage(stage)) return '成人模式 · 自定义刷题';
  return `${STAGE_LABELS[stage]} · ${gradeLabel(stage, grade)} · ${TERM_LABELS[term]}`;
}

export function termOptions(): Array<{ value: Term; label: string }> {
  return [
    { value: 'first', label: TERM_LABELS.first },
    { value: 'second', label: TERM_LABELS.second },
  ];
}

export function schoolSystemOptions(): Array<{ value: SchoolSystem; label: string }> {
  return (['6-3', '5-4', 'custom'] as SchoolSystem[]).map((v) => ({
    value: v,
    label: SCHOOL_SYSTEM_LABELS[v],
  }));
}