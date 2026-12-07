/** 把会话快照渲染为答题端视图（不含答案与解析）。 */
import type { PracticeSession, SessionAsset } from '../core/domain/session';
import type {
  BlankSpec,
  ContentBlock,
  Interaction,
} from '../core/domain/types';
import type { PracticeResponseValue } from '../core/domain/responses';
import { typeLabel } from '../engines/question/registry';

export type QuestionShape =
  | 'choice'
  | 'boolean'
  | 'number'
  | 'fraction'
  | 'blanks'
  | 'free_text'
  | 'ordering'
  | 'matching';

export interface BlockView {
  key: string;
  type: 'text' | 'image' | 'diagram' | 'table' | 'space';
  text?: string;
  style?: 'math' | 'code' | 'pinyin';
  src?: string;
  alt?: string;
  asset?: SessionAsset;
  headers?: string[];
  rows?: string[][];
}

export interface OptionView {
  id: string;
  text: string;
  selected: boolean;
}

export interface BlankView {
  id: string;
  label: string;
  placeholder: string;
  unit: string;
  numeric: boolean;
  value: string;
}

export interface OrderItemView {
  id: string;
  text: string;
}

export interface MatchLeftView {
  id: string;
  text: string;
  pickIndex: number;
  pickLabel: string;
}

export interface QuestionView {
  id: string;
  type: string;
  typeLabel: string;
  score: number;
  shape: QuestionShape;
  blocks: BlockView[];
  options: OptionView[];
  isMulti: boolean;
  unit: string;
  booleanValue: boolean | null;
  numberValue: string;
  fractionNum: string;
  fractionDen: string;
  blanks: BlankView[];
  freeText: string;
  maxLength: number;
  orderingItems: OrderItemView[];
  matchingLeft: MatchLeftView[];
  matchingRightIds: string[];
  matchingRightTexts: string[];
  hasAudio: boolean;
  audioPath: string;
  audioAlt: string;
  playLimit: number;
}

export interface BuiltQuestion {
  view: QuestionView;
  response: PracticeResponseValue | null;
}

const TEXT_BLOCK_TYPES = new Set(['text', 'rich_text', 'math', 'chemistry', 'pinyin', 'phonetic', 'code']);

function shapeFor(type: string): QuestionShape {
  switch (type) {
    case 'single_choice':
    case 'multiple_choice':
    case 'listening':
      return 'choice';
    case 'true_false':
      return 'boolean';
    case 'number_input':
      return 'number';
    case 'fraction_input':
      return 'fraction';
    case 'fill_blank':
      return 'blanks';
    case 'ordering':
      return 'ordering';
    case 'matching':
      return 'matching';
    default:
      return 'free_text';
  }
}

function splitFraction(value: string): { num: string; den: string } {
  const match = value.trim().match(/^([+-]?\d+)\s*\/\s*([+-]?\d+)$/);
  if (!match) return { num: value.trim(), den: '' };
  return { num: match[1], den: match[2] };
}

export function buildQuestionView(
  session: PracticeSession,
  index: number,
  playedMap: Record<string, number> = {},
): BuiltQuestion | null {
  const snapshot = session.snapshots[index];
  if (!snapshot) return null;
  const interaction = snapshot.interaction as unknown as Interaction;
  const response = session.responses[snapshot.id]?.value ?? null;
  const assets = new Map((session.assets ?? []).map((a) => [a.id, a]));
  const blocks: BlockView[] = [];
  let audioPath = '';
  let audioAlt = '';

  const content = snapshot.content as ContentBlock[];
  content.forEach((block, i) => {
    const key = `${snapshot.id}_b${i}`;
    if (block.type === 'line_break') {
      blocks.push({ key, type: 'space' });
      return;
    }
    if (block.type === 'table') {
      blocks.push({
        key,
        type: 'table',
        headers: block.headers ?? [],
        rows: block.rows ?? [],
      });
      return;
    }
    if (block.type === 'image' || block.type === 'diagram' || block.type === 'audio') {
      const asset = block.assetId ? assets.get(block.assetId) : undefined;
      if (block.type === 'audio') {
        if (asset?.path && !audioPath) {
          audioPath = asset.path;
          audioAlt = asset.alt ?? '听力音频';
        }
        return;
      }
      if (block.type === 'diagram' || asset?.type === 'diagram') {
        blocks.push({
          key,
          type: 'diagram',
          asset: asset ?? undefined,
          alt: block.alt ?? asset?.alt ?? '图形',
        });
        return;
      }
      blocks.push({
        key,
        type: 'image',
        src: asset?.path ?? '',
        alt: block.alt ?? asset?.alt ?? '图片',
      });
      return;
    }
    if (TEXT_BLOCK_TYPES.has(block.type)) {
      const style = block.type === 'math'
        ? 'math'
        : block.type === 'code'
          ? 'code'
          : block.type === 'pinyin' || block.type === 'phonetic'
            ? 'pinyin'
            : undefined;
      blocks.push({
        key,
        type: 'text',
        text: block.value ?? '',
        style,
      });
    }
  });

  const shape = shapeFor(snapshot.type);
  const optionIds = session.optionOrders[snapshot.id] ??
    (interaction.options ?? []).map((o) => o.id);
  const optionMap = new Map((interaction.options ?? []).map((o) => [o.id, o.text]));
  const selectedIds = response?.kind === 'choice' ? response.optionIds : [];

  const options: OptionView[] = optionIds
    .filter((id) => optionMap.has(id))
    .map((id) => ({
      id,
      text: optionMap.get(id) ?? '',
      selected: selectedIds.includes(id),
    }));

  const blanks: BlankView[] = (interaction.blanks ?? []).map((blank: BlankSpec) => {
    const value =
      response?.kind === 'blanks' ? response.values[blank.id] ?? '' : '';
    return {
      id: blank.id,
      label: blank.label ?? '',
      placeholder: blank.placeholder ?? '填写答案',
      unit: blank.unit ?? '',
      numeric: blank.kind === 'number' || blank.kind === 'fraction',
      value,
    };
  });

  let orderingItems: OrderItemView[] = [];
  if (shape === 'ordering') {
    const base: string[] = response?.kind === 'ordering'
      ? response.values
      : interaction.items ?? [];
    orderingItems = base.map((item) => ({ id: item, text: item }));
  }

  const matchingLeft: MatchLeftView[] = [];
  const matchingRightTexts: string[] = [];
  const matchingRightIds: string[] = [];
  if (shape === 'matching') {
    const rights = interaction.matchingRight ?? [];
    rights.forEach((r) => {
      matchingRightTexts.push(r.text);
      matchingRightIds.push(r.id);
    });
    const pairs = response?.kind === 'matching' ? response.pairs : [];
    (interaction.matchingLeft ?? []).forEach((left) => {
      const pair = pairs.find((p) => p.left === left.id);
      const pickedRight = pair ? rights.find((r) => r.id === pair.right) : undefined;
      const pickIndex = pickedRight ? rights.findIndex((r) => r.id === pickedRight.id) : -1;
      matchingLeft.push({
        id: left.id,
        text: left.text,
        pickIndex,
        pickLabel: pickedRight?.text ?? '',
      });
    });
  }

  const fractionSource = response?.kind === 'text' || response?.kind === 'number'
    ? response.value
    : '';
  const fraction = splitFraction(fractionSource);

  const view: QuestionView = {
    id: snapshot.id,
    type: snapshot.type,
    typeLabel: typeLabel(snapshot.type),
    score: snapshot.score,
    shape,
    blocks,
    options,
    isMulti: snapshot.type === 'multiple_choice',
    unit: interaction.unit ?? '',
    booleanValue: response?.kind === 'boolean' ? response.value : null,
    numberValue: response?.kind === 'number' ? response.value : '',
    fractionNum: fraction.num,
    fractionDen: fraction.den,
    blanks,
    freeText:
      response?.kind === 'free_text'
        ? response.value
        : response?.kind === 'text'
          ? response.value
          : '',
    maxLength: interaction.maxLength ?? 3000,
    orderingItems,
    matchingLeft,
    matchingRightIds,
    matchingRightTexts,
    hasAudio: !!audioPath,
    audioPath,
    audioAlt,
    playLimit: interaction.playLimit ?? 0,
  };
  // 让未使用参数不触发 lint 告警，同时保留后续扩展能力
  void playedMap;
  return { view, response };
}

export function isQuestionAnswered(response: PracticeResponseValue | null): boolean {
  if (!response) return false;
  switch (response.kind) {
    case 'choice':
      return response.optionIds.length > 0;
    case 'boolean':
      return typeof response.value === 'boolean';
    case 'number':
    case 'text':
    case 'free_text':
      return response.value.trim().length > 0;
    case 'blanks':
      return Object.values(response.values).some((v) => v.trim().length > 0);
    case 'ordering':
      return response.values.length > 0;
    case 'matching':
      return response.pairs.length > 0;
    default:
      return false;
  }
}