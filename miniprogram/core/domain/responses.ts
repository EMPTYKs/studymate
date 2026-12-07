/**
 * 用户作答值的领域类型。禁止把答案键混入作答值。
 */

export interface ChoiceResponse {
  kind: 'choice';
  optionIds: string[];
}

export interface BooleanResponse {
  kind: 'boolean';
  value: boolean;
}

export interface TextResponse {
  kind: 'text';
  value: string;
}

export interface NumberResponse {
  kind: 'number';
  value: string;
  unit?: string;
}

export interface BlanksResponse {
  kind: 'blanks';
  values: Record<string, string>;
}

export interface OrderingResponse {
  kind: 'ordering';
  values: string[];
}

export interface MatchingResponse {
  kind: 'matching';
  pairs: Array<{ left: string; right: string }>;
}

export interface FreeTextResponse {
  kind: 'free_text';
  value: string;
  attachments?: string[];
}

export type PracticeResponseValue =
  | ChoiceResponse
  | BooleanResponse
  | TextResponse
  | NumberResponse
  | BlanksResponse
  | OrderingResponse
  | MatchingResponse
  | FreeTextResponse;

export function isAnswered(value: PracticeResponseValue | undefined): boolean {
  if (!value) return false;
  switch (value.kind) {
    case 'choice':
      return value.optionIds.length > 0;
    case 'boolean':
      return typeof value.value === 'boolean';
    case 'text':
      return value.value.trim().length > 0;
    case 'number':
      return value.value.trim().length > 0;
    case 'blanks':
      return Object.values(value.values).some((v) => v.trim().length > 0);
    case 'ordering':
      return value.values.length > 0;
    case 'matching':
      return value.pairs.length > 0;
    case 'free_text':
      return value.value.trim().length > 0;
    default:
      return false;
  }
}