/**
 * 导入任务领域类型。
 */
import type { BankDocument } from './types';

export type ImportSourceType = 'json' | 'jsonl' | 'text' | 'dpqb' | 'zip' | 'clipboard';
export type ImportTaskStatus = 'pending' | 'parsing' | 'validated' | 'committed' | 'failed' | 'cancelled';

export interface ImportIssue {
  level: 'error' | 'warning';
  code: string;
  message: string;
  /** 例如 questions[2].interaction.options */
  path: string;
  questionId?: string;
  suggestion?: string;
}

export interface ImportPreview {
  taskId: string;
  fileName?: string;
  format: string;
  bankTitle: string;
  totalQuestions: number;
  validQuestions: number;
  duplicateQuestions: number;
  issues: ImportIssue[];
  warnings: ImportIssue[];
  /** 通过校验、可提交导入的题目 ID */
  acceptedQuestionIds: string[];
  /** 因错误被隔离的题目 ID */
  rejectedQuestionIds: string[];
  document?: BankDocument;
  notes?: string[];
  createdAt: number;
}

export interface ImportTask {
  id: string;
  createdAt: number;
  updatedAt: number;
  sourceType: ImportSourceType;
  fileName?: string;
  status: ImportTaskStatus;
  preview?: ImportPreview;
  error?: string;
  bankId?: string;
}