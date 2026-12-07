/**
 * 基础领域类型。此文件不依赖任何微信 API，可在 Node 中直接单测。
 */

/**
 * 学段。
 * - kindergarten / primary / junior：儿童学习模式（主定位）
 * - adult：成人模式（高中、大学、考研、考公、职业资格、职场等自定义刷题）
 * - custom：旧版自定义阶段，等价于成人模式，仅为兼容历史档案保留
 */
export type Stage = 'kindergarten' | 'primary' | 'junior' | 'adult' | 'custom';

/** 产品双模式：儿童端与成人端。 */
export type LearningMode = 'kids' | 'adult';
export type Term = 'first' | 'second';
export type SchoolSystem = '6-3' | '5-4' | 'custom';
export type VerificationStatus = 'verified' | 'unverified' | 'user_confirmed';
export type Difficulty = 1 | 2 | 3 | 4 | 5;
export type Visibility = 'question' | 'listening' | 'answer' | 'explanation' | 'parent_only';

export type QuestionType =
  | 'single_choice'
  | 'multiple_choice'
  | 'true_false'
  | 'fill_blank'
  | 'number_input'
  | 'fraction_input'
  | 'ordering'
  | 'matching'
  | 'short_answer'
  | 'essay'
  | 'listening';

export type ContentBlockType =
  | 'text'
  | 'rich_text'
  | 'math'
  | 'chemistry'
  | 'pinyin'
  | 'phonetic'
  | 'image'
  | 'diagram'
  | 'table'
  | 'audio'
  | 'material_ref'
  | 'code'
  | 'line_break';

/** 内容块仅允许白名单结构，禁止 HTML/脚本。 */
export interface ContentBlock {
  type: ContentBlockType;
  /** 纯文本 / LaTeX / 代码 / 拼音 / 音标内容 */
  value?: string;
  assetId?: string;
  materialId?: string;
  language?: string;
  visibility?: Visibility;
  alt?: string;
  /** table */
  headers?: string[];
  rows?: string[][];
  fontSize?: 'sm' | 'md' | 'lg';
}

export interface ChoiceOption {
  id: string;
  text: string;
  assetId?: string;
}

export interface BlankSpec {
  id: string;
  label?: string;
  kind: 'text' | 'number' | 'fraction' | 'symbol' | 'pinyin' | 'word' | 'sentence';
  unit?: string;
  placeholder?: string;
  width?: number;
}

export interface Interaction {
  type: QuestionType;
  options?: ChoiceOption[];
  blanks?: BlankSpec[];
  unit?: string;
  /** ordering：正确顺序以 answerKey 为准，此处仅提供待排序项 */
  items?: string[];
  matchingLeft?: Array<{ id: string; text: string }>;
  matchingRight?: Array<{ id: string; text: string }>;
  multiline?: boolean;
  maxLength?: number;
  keyboard?: 'number' | 'fraction' | 'text' | 'pinyin' | 'english' | 'chemistry';
  /** 播放次数上限（听力题） */
  playLimit?: number;
}

export type DiagramType =
  | 'rectangle'
  | 'triangle'
  | 'circle'
  | 'number_line'
  | 'coordinate'
  | 'bar_chart'
  | 'fraction'
  | 'circuit'
  | 'force'
  | 'shape';

export interface DiagramAsset {
  id: string;
  type: 'diagram';
  diagramType: DiagramType;
  parameters: Record<string, number | string | boolean>;
  visibility: Visibility;
  alt?: string;
}

export interface BinaryAsset {
  id: string;
  type: 'image' | 'audio';
  mimeType: string;
  encoding: 'base64';
  /** 原始 Base64 数据；导入后转存为本地文件并置空，仅保留 path。 */
  data?: string;
  /** 本地文件路径（导入后写入） */
  path?: string;
  sourceUrl?: string;
  width?: number;
  height?: number;
  duration?: number;
  byteLength?: number;
  sha256?: string;
  alt?: string;
  visibility: Visibility;
}

export type Asset = DiagramAsset | BinaryAsset;

export interface SpeechSpec {
  language: string;
  text: string;
  readOptions?: boolean;
  repeat?: number;
  rate?: number;
  voice?: 'female' | 'male' | 'child';
}

export interface Question {
  id: string;
  /** 题目版本号，历史会话按 revision 快照引用。 */
  revision: number;
  subject: string;
  type: QuestionType;
  difficulty: Difficulty;
  score: number;
  knowledgePointIds: string[];
  content: ContentBlock[];
  interaction: Interaction;
  speech?: SpeechSpec;
  materialId?: string;
  parentId?: string;
  source?: string;
  verificationStatus?: VerificationStatus;
  tags?: string[];
  /** 未知扩展字段保留，不执行 */
  extensions?: Record<string, unknown>;
}

export interface BlankAnswer {
  id: string;
  rule: 'text' | 'number' | 'fraction';
  value: string;
  tolerance?: number;
  unit?: string;
  alternatives?: string[];
  caseSensitive?: boolean;
}

export type AnswerRule =
  | { rule: 'choice'; values: string[]; partialCredit?: 'none' | 'per_option' }
  | { rule: 'boolean'; value: boolean }
  | { rule: 'number'; value: string; unit?: string; tolerance?: number }
  | { rule: 'fraction'; numerator: number; denominator: number; allowEquivalent?: boolean }
  | { rule: 'blanks'; blanks: BlankAnswer[] }
  | { rule: 'ordering'; values: string[] }
  | { rule: 'matching'; pairs: Array<{ left: string; right: string }> }
  | { rule: 'manual' };

export interface AnswerKey {
  questionId: string;
  revision: number;
  answer: AnswerRule;
}

export interface Explanation {
  questionId: string;
  revision: number;
  summary: string;
  steps?: string[];
  commonMistakes?: string[];
  resources?: ContentBlock[];
  speech?: SpeechSpec;
}

export interface RubricItem {
  id: string;
  label: string;
  points: number;
}

export interface Rubric {
  questionId: string;
  revision: number;
  fullScore: number;
  items: RubricItem[];
  referenceAnswer?: string;
  partialRule?: string;
}

export interface KnowledgePoint {
  id: string;
  name: string;
  subject?: string;
  stage?: Stage;
  grade?: number;
  prerequisiteIds?: string[];
}

export interface Material {
  id: string;
  title?: string;
  content: ContentBlock[];
  questionIds?: string[];
  visibility?: Visibility;
}

/** 图片试卷页面协议，坐标 0-1 归一化。 */
export interface PaperRegion {
  id: string;
  questionId?: string;
  type: 'answer' | 'mask' | 'crop';
  rect: { x: number; y: number; width: number; height: number };
  answerKeyId?: string;
}

export interface PaperPage {
  pageId: string;
  assetId: string;
  rotation: 0 | 90 | 180 | 270;
  regions: PaperRegion[];
}

export interface BankPolicies {
  mode: 'practice' | 'exam';
  gradingMode: 'final_submit';
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  showAnswerBeforeSubmit: boolean;
  showAnalysisBeforeSubmit: boolean;
}

export interface QuestionBank {
  id: string;
  title: string;
  stage: Stage;
  grade: number;
  term: Term;
  subject: string;
  tags: string[];
  source: 'builtin' | 'ai_generated' | 'imported' | 'user_created' | 'generated';
  verificationStatus: VerificationStatus;
  questionCount: number;
  revision: number;
  createdAt: number;
  updatedAt: number;
  description?: string;
}

/** 题库的完整持久化文档。索引与题目分离存放。 */
export interface BankDocument {
  bank: QuestionBank;
  questions: Question[];
  answerKeys: AnswerKey[];
  explanations: Explanation[];
  rubrics: Rubric[];
  knowledgePoints: KnowledgePoint[];
  assets: Asset[];
  policies: BankPolicies;
  materials?: Material[];
  pages?: PaperPage[];
  /** 协议中未知/扩展字段原样保留，但不参与执行。 */
  extensions?: Record<string, unknown>;
}

/** 导入校验的中间结果：可只导入部分题目。 */
export interface ValidatedBank {
  document: BankDocument;
  acceptedQuestionIds: string[];
  rejectedQuestionIds: string[];
  issues: Array<{
    level: 'error' | 'warning';
    code: string;
    message: string;
    path: string;
    questionId?: string;
    suggestion?: string;
  }>;
}

export interface TextbookConfig {
  subject: string;
  edition: string;
  editionVerified: boolean;
  grade: number;
  term: Term;
  scopeMode: 'synced' | 'review' | 'preview' | 'cross';
  verifiedScope: string;
  excludedScope?: string;
  academicYear?: string;
  schoolSystem?: SchoolSystem;
}

export interface StudentProfile {
  id: string;
  name: string;
  stage: Stage;
  grade: number;
  term: Term;
  schoolSystem: SchoolSystem;
  textbooks: TextbookConfig[];
  createdAt: number;
  updatedAt: number;
  avatarColor?: string;
}

export interface SubjectDef {
  key: string;
  name: string;
  shortName: string;
  icon: string;
  color: string;
  stages: Stage[];
  /** 幼儿园按领域划分，不按学科 */
  kindergartenDomain?: string;
  types: QuestionType[];
  editable: boolean;
}