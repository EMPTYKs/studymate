/**
 * 题型注册表：统一声明渲染、输入与批改能力。
 * 未实现自动批改的题型明确进入人工批改，不伪装自动理解。
 */
import type { QuestionType } from '../../core/domain/types';

export type InputKind =
  | 'choice'
  | 'multi_choice'
  | 'boolean'
  | 'number'
  | 'fraction'
  | 'blanks'
  | 'ordering'
  | 'matching'
  | 'free_text'
  | 'audio';

export interface QuestionTypeDef {
  key: QuestionType;
  label: string;
  inputKind: InputKind;
  autoGrade: boolean;
  supportsPartial: boolean;
  description: string;
}

export const QUESTION_TYPE_REGISTRY: Record<QuestionType, QuestionTypeDef> = {
  single_choice: {
    key: 'single_choice',
    label: '单选题',
    inputKind: 'choice',
    autoGrade: true,
    supportsPartial: false,
    description: '从 A/B/C/D 等选项中选一个',
  },
  multiple_choice: {
    key: 'multiple_choice',
    label: '多选题',
    inputKind: 'multi_choice',
    autoGrade: true,
    supportsPartial: true,
    description: '可选多个选项，按规则给部分分',
  },
  true_false: {
    key: 'true_false',
    label: '判断题',
    inputKind: 'boolean',
    autoGrade: true,
    supportsPartial: false,
    description: '判断对错',
  },
  fill_blank: {
    key: 'fill_blank',
    label: '填空题',
    inputKind: 'blanks',
    autoGrade: true,
    supportsPartial: true,
    description: '一个或多个空位，支持文本/数字/分数',
  },
  number_input: {
    key: 'number_input',
    label: '数字题',
    inputKind: 'number',
    autoGrade: true,
    supportsPartial: false,
    description: '口算、单位换算等数值作答',
  },
  fraction_input: {
    key: 'fraction_input',
    label: '分数题',
    inputKind: 'fraction',
    autoGrade: true,
    supportsPartial: false,
    description: '分数加减，等值分数可接受',
  },
  ordering: {
    key: 'ordering',
    label: '排序题',
    inputKind: 'ordering',
    autoGrade: true,
    supportsPartial: false,
    description: '按正确顺序排列项目',
  },
  matching: {
    key: 'matching',
    label: '匹配题',
    inputKind: 'matching',
    autoGrade: true,
    supportsPartial: false,
    description: '左右项一一匹配',
  },
  short_answer: {
    key: 'short_answer',
    label: '简答题',
    inputKind: 'free_text',
    autoGrade: false,
    supportsPartial: false,
    description: '主观作答，由家长人工评分',
  },
  essay: {
    key: 'essay',
    label: '作文题',
    inputKind: 'free_text',
    autoGrade: false,
    supportsPartial: false,
    description: '长文本作答，人工评分',
  },
  listening: {
    key: 'listening',
    label: '听力题',
    inputKind: 'choice',
    autoGrade: true,
    supportsPartial: false,
    description: '播放音频后选择答案，原文交卷后可见',
  },
};

export function getTypeDef(type: QuestionType): QuestionTypeDef | undefined {
  return QUESTION_TYPE_REGISTRY[type];
}

export function typeLabel(type: string): string {
  return QUESTION_TYPE_REGISTRY[type as QuestionType]?.label ?? type;
}

export function isAutoGradable(type: QuestionType): boolean {
  return QUESTION_TYPE_REGISTRY[type]?.autoGrade ?? false;
}

export function inputKindFor(type: QuestionType): InputKind {
  return QUESTION_TYPE_REGISTRY[type]?.inputKind ?? 'free_text';
}

export const ALL_QUESTION_TYPES: QuestionType[] = Object.keys(
  QUESTION_TYPE_REGISTRY,
) as QuestionType[];