/** 展示标签集合（避免页面重复拼接中文）。 */
import type { Stage, SchoolSystem, Term } from '../core/domain/types';

export const STAGE_TEXT: Record<Stage, string> = {
  kindergarten: '幼儿园',
  primary: '小学',
  junior: '初中',
  adult: '成人模式',
  custom: '成人模式',
};

export const TERM_TEXT: Record<Term, string> = {
  first: '上册',
  second: '下册',
};

export const SYSTEM_TEXT: Record<SchoolSystem, string> = {
  '6-3': '六三学制',
  '5-4': '五四学制',
  custom: '自定义学制',
};

export function stageLabel(stage: Stage): string {
  return STAGE_TEXT[stage] ?? '成人模式';
}

export function isAdultStage(stage: Stage): boolean {
  return stage === 'adult' || stage === 'custom';
}

export function termLabel(term: Term): string {
  return TERM_TEXT[term] ?? '上册';
}

export function gradeLabel(stage: Stage, grade: number): string {
  if (isAdultStage(stage)) return '自定义刷题';
  if (stage === 'kindergarten') {
    return ['小班', '中班', '大班'][grade - 1] ?? `${grade}班`;
  }
  const names = ['一年级', '二年级', '三年级', '四年级', '五年级', '六年级', '七年级', '八年级', '九年级'];
  return names[grade - 1] ?? `${grade}年级`;
}