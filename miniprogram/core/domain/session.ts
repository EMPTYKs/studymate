/**
 * 练习会话领域类型。
 */
import type { PracticeResponseValue } from './responses';

export type SessionState =
  | 'CREATED'
  | 'IN_PROGRESS'
  | 'PAUSED'
  | 'SUBMITTING'
  | 'SUBMITTED'
  | 'GRADED'
  | 'PENDING_MANUAL'
  | 'REVIEWED'
  | 'ABANDONED';

export interface SessionPolicy {
  mode: 'practice' | 'exam';
  gradingMode: 'final_submit';
  showAnswerBeforeSubmit: false;
  showAnalysisBeforeSubmit: false;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  /** 限时（毫秒），null 表示不限时 */
  timeLimitMs: number | null;
}

export interface PracticeResponse {
  questionId: string;
  revision: number;
  value: PracticeResponseValue;
  updatedAt: number;
  timeSpentMs?: number;
  flagged?: boolean;
}

export type GradeStatus =
  | 'correct'
  | 'incorrect'
  | 'partial'
  | 'unanswered'
  | 'pending_manual'
  | 'invalid';

export interface QuestionGrade {
  questionId: string;
  status: GradeStatus;
  scoreEarned: number;
  maxScore: number;
  detail?: string;
  blankResults?: Array<{ id: string; correct: boolean; detail?: string }>;
}

export interface SessionResult {
  totalScore: number;
  maxScore: number;
  gradableMaxScore: number;
  correctCount: number;
  gradableCount: number;
  pendingManualCount: number;
  unansweredCount: number;
  invalidCount: number;
  /** 客观题正确率（不含未批改主观题） */
  accuracy: number;
  gradedAt: number;
  questions: QuestionGrade[];
  algorithmVersion: string;
}

export interface QuestionSnapshot {
  id: string;
  revision: number;
  subject: string;
  type: string;
  difficulty: number;
  score: number;
  knowledgePointIds: string[];
  content: unknown[];
  interaction: Record<string, unknown>;
  speech?: Record<string, unknown>;
}

/** 答题端可安全携带的资源（不含答案可见性资源）。 */
export interface SessionAsset {
  id: string;
  type: 'image' | 'audio' | 'diagram';
  mimeType?: string;
  path?: string;
  alt?: string;
  width?: number;
  height?: number;
  diagramType?: string;
  parameters?: Record<string, number | string | boolean>;
  duration?: number;
}

export interface ManualGradeEntry {
  questionId: string;
  score: number;
  maxScore: number;
  gradedAt: number;
  by: 'parent';
}

export interface PracticeSession {
  id: string;
  profileId: string;
  title: string;
  bankId: string;
  source: 'generator' | 'bank' | 'review' | 'ai';
  questionIds: string[];
  /** 题目版本快照：questionId -> revision */
  revisions: Record<string, number>;
  state: SessionState;
  responses: Record<string, PracticeResponse>;
  flagged: string[];
  currentIndex: number;
  createdAt: number;
  updatedAt: number;
  startedAt: number;
  submittedAt?: number;
  gradedAt?: number;
  accumulatedMs: number;
  lastResumeAt?: number;
  seed: number;
  policy: SessionPolicy;
  /** 选项展示顺序（选项 ID 数组），交卷前保持稳定 */
  optionOrders: Record<string, string[]>;
  /** 题目快照，保证题库后续编辑不影响历史会话（答题端不含答案） */
  snapshots: QuestionSnapshot[];
  /** 答题所需图片/音频/参数图资源 */
  assets?: SessionAsset[];
  /** 家长人工评分审计记录 */
  manualGrades?: ManualGradeEntry[];
  result?: SessionResult;
}

export interface MistakeRecord {
  id: string;
  profileId: string;
  questionId: string;
  bankId: string;
  revision: number;
  subject: string;
  knowledgePointIds: string[];
  lastUserAnswer: string;
  wrongCount: number;
  lastWrongAt: number;
  lastPracticedAt?: number;
  mastered: boolean;
  archived: boolean;
  reason?: string;
}

export interface ReviewSchedule {
  id: string;
  profileId: string;
  questionId: string;
  bankId: string;
  dueAt: number;
  intervalDays: number;
  stepIndex: number;
  consecutiveCorrect: number;
  lastReviewedAt?: number;
  createdAt: number;
}

export type MasteryLevel = 'mastered' | 'consolidating' | 'weak' | 'unlearned' | 'insufficient';

export interface MasteryRecord {
  profileId: string;
  knowledgePointId: string;
  subject: string;
  score: number;
  level: MasteryLevel;
  sampleCount: number;
  historicalAccuracy: number;
  recentAccuracy: number;
  coverage: number;
  reviewScore: number;
  difficultyScore: number;
  updatedAt: number;
  algorithmVersion: string;
}

export interface StudyPlan {
  id: string;
  profileId: string;
  template: string;
  name: string;
  dailyQuestions: number;
  minutes: number;
  subjectKeys: string[];
  active: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface DailyTaskItem {
  id: string;
  kind: 'practice' | 'review' | 'listening' | 'dictation';
  title: string;
  subject: string;
  targetCount: number;
  doneCount: number;
  sessionId?: string;
  route?: string;
}

export interface DailyTask {
  id: string;
  profileId: string;
  date: string;
  items: DailyTaskItem[];
  createdAt: number;
  updatedAt: number;
}

export interface AnswerAccessContext {
  state: SessionState;
  isParentMode: boolean;
  isReviewAfterSubmit: boolean;
}