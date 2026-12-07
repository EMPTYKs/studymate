/**
 * AI 工坊提示词生成器。
 * 只生成可复制的提示词与协议约束，不内置密钥、不直接调用外部模型。
 */
import type { Stage } from '../../core/domain/types';

export type PromptTaskType =
  | 'new_questions'
  | 'sync_textbook'
  | 'image_paper'
  | 'expand_bank'
  | 'mistake_variation'
  | 'difficulty_tune'
  | 'fix_errors'
  | 'add_answers'
  | 'add_speech'
  | 'add_images'
  | 'format_fix'
  | 'text_convert'
  | 'batch_paper'
  | 'extract_kp'
  | 'report_analysis'
  | 'curriculum_convert'
  | 'custom_prompt';

export interface PromptSubtype {
  key: PromptTaskType;
  label: string;
  description: string;
  outputHint: string;
}

export const PROMPT_TASKS: PromptSubtype[] = [
  { key: 'new_questions', label: '全新出题', description: '按学段、科目、范围生成原创练习', outputHint: 'DPQB JSON' },
  { key: 'sync_textbook', label: '教材同步', description: '按已核验教材章节或家长确认范围出题', outputHint: 'DPQB JSON' },
  { key: 'image_paper', label: '图片试卷结构化', description: '把试卷图片转成结构化题目（含页面区域协议）', outputHint: 'DPQB JSON + pages' },
  { key: 'expand_bank', label: '旧题库扩充', description: '在既有题库基础上补充同范围新题', outputHint: 'DPQB JSON' },
  { key: 'mistake_variation', label: '错题变式', description: '按 L1-L5 变式等级生成同知识点新题', outputHint: 'DPQB JSON' },
  { key: 'difficulty_tune', label: '升降难度', description: '保持知识点不变，调整题目难度', outputHint: 'DPQB JSON' },
  { key: 'fix_errors', label: '纠错', description: '只返回有问题的题目与资源，保留 ID 并递增 revision', outputHint: 'DPQB JSON（增量）' },
  { key: 'add_answers', label: '补答案与解析', description: '为缺失答案或解析的题目补齐', outputHint: 'DPQB JSON（增量）' },
  { key: 'add_speech', label: '补朗读文本', description: '为题干与解析补语音文本，不得泄露答案', outputHint: 'DPQB JSON（增量）' },
  { key: 'add_images', label: '补题图', description: '生成参数化图形或真实 Base64 图片', outputHint: 'DPQB JSON（增量）' },
  { key: 'format_fix', label: '格式修复', description: '修复不符合 DPQB 3.0 的 JSON', outputHint: '合法 JSON' },
  { key: 'text_convert', label: '文案转换', description: '把普通文本题目转成 DPQB', outputHint: 'DPQB JSON' },
  { key: 'batch_paper', label: '批量组卷', description: '一次生成多套可打印试卷', outputHint: '多个 DPQB 包' },
  { key: 'extract_kp', label: '知识点提取', description: '从题干提取知识点树', outputHint: 'JSON 知识点列表' },
  { key: 'report_analysis', label: '匿名报告分析', description: '基于家长确认的匿名统计给建议', outputHint: '纯文本建议' },
  { key: 'curriculum_convert', label: '教材目录转换', description: '把粘贴的目录转为结构化单元/知识点', outputHint: 'JSON 目录' },
  { key: 'custom_prompt', label: '自定义提示词', description: '考公、考博、职业考试或任意自定义场景', outputHint: '自定义要求 + DPQB 格式要求' },
];

export const PROTOCOL_VERSION = '3.0.0';
export const PROMPT_VERSION = '1.0.0';

const DPQB_SCHEMA_SUMMARY = `DPQB 3.0 最小结构：
{
  "format": "DPQB",
  "schemaVersion": "3.0.0",
  "manifest": { "packageId": "pkg_xxx", "revision": 1, "source": "ai_generated", "language": "zh-CN", "verificationStatus": "unverified" },
  "bank": { "id": "bank_xxx", "title": "题库标题", "stage": "primary", "grade": 3, "term": "first", "subject": "math", "tags": [] },
  "curriculum": { "schoolSystem": "6-3", "academicYear": "2026-2027", "edition": "custom", "scopeVerified": false },
  "assets": [],
  "materials": [],
  "questions": [
    { "id": "q1", "revision": 1, "subject": "math", "type": "number_input", "difficulty": 2, "score": 5,
      "knowledgePointIds": ["k1"],
      "content": [{ "type": "text", "value": "3 + 5 = ?" }],
      "interaction": { "type": "number_input", "keyboard": "number" } }
  ],
  "answerKeys": [{ "questionId": "q1", "revision": 1, "answer": { "rule": "number", "value": "8", "tolerance": 0 } }],
  "explanations": [{ "questionId": "q1", "revision": 1, "summary": "3+5=8", "steps": ["3+5=8"] }],
  "rubrics": [],
  "knowledgePoints": [{ "id": "k1", "name": "20以内加法" }],
  "policies": { "mode": "practice", "gradingMode": "final_submit", "showAnswerBeforeSubmit": false, "showAnalysisBeforeSubmit": false }
}

约束：
- 顶层必须包含 format、schemaVersion=3.0.0、manifest、bank、questions、answerKeys。
- 所有 ID 唯一；answerKeys/explanations 通过 questionId 引用；knowledgePointIds 必须存在于 knowledgePoints。
- 答案用选项 ID，不用显示顺序。题干、选项、答案、解析分离。
- 只输出 UTF-8 JSON，不要 Markdown 围栏、注释或额外解释。
- 图片必须是真实 PNG/JPEG/WebP 的 Base64（含 data 字段），无法生成时省略并从题目中移除图片块，不得伪造编码。
- 主观题 answer.rule 使用 "manual"，并尽量提供 rubrics。
- 不得输出可执行脚本、远程 URL、个人信息。`;

/**
 * 放在提示词最末尾的硬约束。
 * 目的：即使前面的任务描述或用户自定义要求表述不清，也强制 AI 产出可导入的结构。
 */
const JSON_FORMAT_CONTRACT = `【输出格式要求（最高优先级，必须严格遵守；如与前文冲突，以本节为准）】
1. 只输出一个合法 UTF-8 JSON 对象，不要 Markdown 围栏、解释、注释或前后说明。
2. 顶层必须包含：format="DPQB"、schemaVersion="3.0.0"、manifest、bank、questions、answerKeys、knowledgePoints、policies。
3. 每题必须包含：id、revision、subject、type、difficulty(1-5)、score、knowledgePointIds、content、interaction。
4. answerKeys[].answer.rule 只允许：choice、boolean、number、fraction、blanks、ordering、matching、manual。
   - 不要使用 "single_choice"、"multiple_choice"、"fill_blank"、"judge" 作为 rule。
   - 单选/多选统一用 choice + values 数组，values 必须是选项 id，例如 {"rule":"choice","values":["A"]}。
   - 判断题用 {"rule":"boolean","value":true}。
   - 数字题用 {"rule":"number","value":"24","tolerance":0}。
   - 填空题统一用 {"rule":"blanks","blanks":[{"id":"b1","rule":"number","value":"24"}]}，答案空位的 id 必须与 interaction.blanks 的 id 一致，不能使用 blankId。
5. 选择题 options 必须写成 [{"id":"A","text":"选项内容"}]；不要用 content 块表示选项。
6. interaction.blanks 每项必须有 id 和 kind（text|number|fraction）；正文 content 不要出现 "blank" 类型的块，需要空位时写文本占位符或仅依赖 interaction.blanks。
7. 所有 id 在本包内唯一；answerKeys/explanations 通过 questionId 引用；knowledgePointIds 必须存在于 knowledgePoints。
8. 图片/音频必须是真实 Base64 或参数化 diagram；禁止外部 URL、脚本、个人信息。
9. policies 必须包含 gradingMode="final_submit"、showAnswerBeforeSubmit=false、showAnalysisBeforeSubmit=false。
10. 输出前自检：JSON 可解析；题量准确；每题有答案与解析；选项/知识点引用存在；填空数量一致；没有使用禁止的 rule 名。若无法满足，宁可减少题量，也不要输出不合格 JSON。
11. 若任务明确要求“只返回修复/补充的题目”或“批量多套试卷”，可只输出相关题目的增量对象或多套结构；此时仍必须遵守上述答案规则与引用规则，顶层至少保留 questions，以及对应的 answerKeys/explanations。不要以增量要求为由省略答案或引用。
12. 每道题都必须有可判定的答案。即使用户只给题干，也要自行解答并给出 answerKey；无法确定答案时不要生成该题，宁可减少题量也不要输出缺答案的题。`;

const JSONL_FORMAT_CONTRACT = `【输出格式要求（最高优先级，必须严格遵守；如与前文冲突，以本节为准）】
1. 第一行输出题库头：包含 format="DPQB"、schemaVersion="3.0.0"、manifest、bank、knowledgePoints。
2. 之后每行一道题，必须是独立合法 JSON；题目行内包含 id、type、content、interaction、answer（或 answerKey）。
3. answer 规则同上：只允许 choice/boolean/number/fraction/blanks/ordering/matching/manual；禁止 single_choice/multiple_choice/fill_blank/judge。
4. 选择题 options 用 [{"id":"A","text":"..."}]；填空答案用 id，不用 blankId；interaction.blanks 必须有 id 和 kind。
5. 不要输出 Markdown 围栏、解释或空行中的其他内容。
6. 输出前自检：逐行可解析；题量准确；每题有答案；引用完整。`;

const TEXT_FORMAT_CONTRACT = `【输出格式要求（最高优先级；如与前文冲突，以本节为准）】
1. 按标准文本输出，不要 JSON，不要 Markdown 表格。
2. 每题格式：题号、题干；如有选项，每行一个 A/B/C/D 选项；随后输出「答案：」「解析：」「知识点：」「分值：」。
3. 填空题答案用 text 或数字；多空答案使用「|」分隔，例如：答案：24|3。
4. 判断题答案写「对」或「错」。
5. 题目之间空一行；不要输出其他说明文字。
6. 输出前自检：题号连续；每题有答案；选择题答案在 A-H 内。`;

const KP_JSON_CONTRACT = `【输出格式要求（最高优先级；如与前文冲突，以本节为准）】
只输出一个合法 JSON 对象：{ "knowledgePoints": [{ "id": "k1", "name": "知识点名称", "prerequisiteIds": [] }] }。
不要输出题目、Markdown 围栏、解释或额外文字；id 唯一，引用必须存在。`;

const CURRICULUM_JSON_CONTRACT = `【输出格式要求（最高优先级；如与前文冲突，以本节为准）】
只输出一个合法 JSON 对象：{ "units": [{ "title": "单元", "sections": [{ "title": "章节", "knowledgePoints": ["知识点"] }] }] }。
无法确认的内容标记 unverified；不要虚构章节，不要输出题目、Markdown 围栏或额外文字。`;

const REPORT_TEXT_CONTRACT = `【输出格式要求（最高优先级；如与前文冲突，以本节为准）】
1. 只输出纯文本学习建议，不要 JSON、题号、答案、Markdown 表格或代码块。
2. 只引用给定统计中的数字，不推断身份、学校或情绪，不编造数据。
3. 输出 3 条以内事实观察、2-3 条可执行建议，以及一句“仅供家庭参考”的提醒。`;

function isDpqbTask(taskType: PromptTaskType): boolean {
  return !['extract_kp', 'curriculum_convert', 'report_analysis'].includes(taskType);
}

export interface PromptDistributionItem {
  type: string;
  count: number;
  difficulty?: number;
}

export interface PromptBuildRequest {
  taskType: PromptTaskType;
  stage: Stage;
  stageLabel: string;
  gradeLabel: string;
  termLabel: string;
  subjectLabel: string;
  subjectKey?: string;
  edition?: string;
  region?: string;
  schoolSystem?: string;
  verifiedScope?: string;
  scope: string;
  excludedScope?: string;
  count: number;
  batchIndex: number;
  totalBatches: number;
  taskId: string;
  distribution?: PromptDistributionItem[];
  language?: string;
  outputMode?: 'json' | 'jsonl' | 'text';
  existingSummaries?: string[];
  userRequirements?: string;
  includeSpeech?: boolean;
  includeImages?: boolean;
  variationLevel?: 1 | 2 | 3 | 4 | 5;
  anonymizedStats?: string;
  /** 自定义场景：如公务员考试、考博、职业资格 */
  customScenario?: string;
  /** 自定义科目/内容，如行测、申论、考博英语、专业课 */
  customSubjectLabel?: string;
  /** 自定义题型/配比，如“单选50%、判断20%、填空30%”或“只出单选题” */
  customTypePlan?: string;
  /** 用户自己撰写的提示词正文 */
  customPromptBody?: string;
}

export interface BuiltPrompt {
  taskId: string;
  taskType: PromptTaskType;
  promptVersion: string;
  protocolVersion: string;
  outputMode: 'json' | 'jsonl' | 'text';
  prompt: string;
}

export function buildPrompt(request: PromptBuildRequest): BuiltPrompt {
  const outputMode = request.outputMode ?? 'json';
  const isCustom = request.taskType === 'custom_prompt';
  const stageLine = `${request.stageLabel} / ${request.gradeLabel} / ${request.termLabel}`;
  const distribution =
    request.distribution && request.distribution.length > 0
      ? request.distribution
          .map((d) => `${d.type} ${d.count} 题（难度 ${d.difficulty ?? '适中'}）`)
          .join('；')
      : '由系统按题型多样性自动分配';

  const header = isCustom
    ? [
        '你是严谨的考试命题与刷题内容助手。',
        `场景：${request.customScenario ?? '自定义考试/学习场景'}；科目/内容：${request.customSubjectLabel ?? request.subjectLabel}。`,
        `范围/要求：${request.scope}；禁止范围：${request.excludedScope ?? '无'}。`,
        `任务 ${request.taskId}，第 ${request.batchIndex}/${request.totalBatches} 批，共 ${request.count} 题；题型、难度、分值：${request.customTypePlan?.trim() || '按用户自定义要求分配'}。`,
        '题目必须原创、准确、无歧义；不得声称是官方真题或内部题库，除非用户明确提供了原题或材料。',
      ]
    : request.taskType === 'report_analysis'
      ? [
          '你是学习数据解读助手。',
          '只能根据下面家长确认的匿名统计给学习建议，不推断身份、学校或情绪，不编造数据。',
          `任务范围：${request.scope}。`,
        ]
      : request.taskType === 'extract_kp'
        ? [
            '你是教研知识点提取助手。',
            `范围/内容：${request.scope}。`,
            '只提取知识点树，不生成题目；无法确认的内容标记未核验。',
          ]
        : request.taskType === 'curriculum_convert'
          ? [
              '你是教材目录结构化助手。',
              `范围/内容：${request.scope}。`,
              '只转换目录为结构化单元/章节/知识点，不虚构章节、不生成题目。',
            ]
          : [
              '你是严谨的教研出题助手。',
              `为 ${stageLine} 的 ${request.subjectLabel} 生成原创练习。`,
              `教材：${request.edition ?? '自定义/未绑定'}；地区/学制：${request.region ?? '未指定'}/${request.schoolSystem ?? '6-3'}；已核验目录：${request.verifiedScope ?? '无'}；用户确认范围：${request.scope}；禁止范围：${request.excludedScope ?? '无'}。`,
              '如果教材目录未核验，不得声称与具体教材章节完全一致；只按用户给出的知识范围出题。适龄、无歧义、不超纲。',
              `任务 ${request.taskId}，第 ${request.batchIndex}/${request.totalBatches} 批，共 ${request.count} 题；题型、难度、分值：${distribution}。`,
            ];

  if (request.existingSummaries && request.existingSummaries.length > 0) {
    header.push(
      `避免与以下已有题目重复（题干预览，最多 ${Math.min(30, request.existingSummaries.length)} 条）：`,
      request.existingSummaries
        .slice(0, 30)
        .map((s, i) => `${i + 1}. ${sanitize(s)}`)
        .join('\n'),
    );
  }

  const taskSpecific = buildTaskSpecific(request);
  const speechLine = request.includeSpeech
    ? '为每题提供 speech 字段（language/text），题干朗读不得包含答案，听力原文不可在交卷前泄露。'
    : '如题目需要朗读，可提供 speech；否则省略。';
  const imageLine = request.includeImages
    ? '如需配图，使用 diagram 参数化图形或真实 Base64 图片；不得生成外部链接。'
    : '没有真实图片时不要编造图片编码，应省略图片块。';

  const outputRule =
    request.taskType === 'report_analysis'
      ? '只输出纯文本学习建议，不要 JSON、题号、答案行或 Markdown 表格。'
      : request.taskType === 'extract_kp' || request.taskType === 'curriculum_convert'
        ? '按任务要求输出合法 JSON，不要附加解释、Markdown 围栏或多余说明。'
        : outputMode === 'jsonl'
          ? '按 JSONL 输出：第一行为含 manifest 与 bank 的头记录，之后每行一道题（含 answerKey/explanation）；每行必须是独立合法 JSON。'
          : outputMode === 'text'
            ? '按标准文本格式输出：每题以题号开头，选项用 A/B/C/D，答案行以「答案：」开头，解析行以「解析：」开头；不要使用 Markdown 表格。'
            : '按下附 DPQB 3.0 Schema 输出合法 UTF-8 JSON，不要附加解释、Markdown 围栏或注释。';

  const rules: string[] = [outputRule];
  if (isDpqbTask(request.taskType)) {
    rules.push(
      'ID 在本批内唯一，引用完整。题干、材料、选项与答案解析分离。答案引用选项 ID 而不是显示顺序。',
      '每题提供知识点、难度、分值、正确答案、分步思路、易错点；主观题提供评分细则和参考答案。先自行复核计算和答案，不确定时标记待核验。',
      '数学使用受支持的 LaTeX 或纯文本公式，化学使用上下标或公式块。不得输出可执行脚本、远程资源或个人信息。',
      speechLine,
      imageLine,
      '交卷前不得以任何形式泄露答案或解析；听力原文 visibility 设为 listening，解析中才可见。',
    );
  } else {
    rules.push('严格按任务要求输出；不要输出题目、答案、解题步骤或格式外内容。');
  }

  if (request.userRequirements) {
    rules.push(`用户额外要求：${sanitize(request.userRequirements)}`);
  }

  const schemaBlock =
    outputMode === 'json' && isDpqbTask(request.taskType)
      ? `\n\n${DPQB_SCHEMA_SUMMARY}`
      : '';
  const formatContract =
    request.taskType === 'report_analysis'
      ? REPORT_TEXT_CONTRACT
      : request.taskType === 'extract_kp'
        ? KP_JSON_CONTRACT
        : request.taskType === 'curriculum_convert'
          ? CURRICULUM_JSON_CONTRACT
          : outputMode === 'json'
            ? JSON_FORMAT_CONTRACT
            : outputMode === 'jsonl'
              ? JSONL_FORMAT_CONTRACT
              : TEXT_FORMAT_CONTRACT;

  const prompt = [
    header.join('\n'),
    taskSpecific,
    rules.join('\n'),
    schemaBlock,
    formatContract,
  ]
    .filter(Boolean)
    .join('\n\n');

  return {
    taskId: request.taskId,
    taskType: request.taskType,
    promptVersion: PROMPT_VERSION,
    protocolVersion: PROTOCOL_VERSION,
    outputMode,
    prompt,
  };
}

function buildTaskSpecific(request: PromptBuildRequest): string {
  switch (request.taskType) {
    case 'custom_prompt':
      return [
        '任务：按用户自定义的考试/学习场景与要求生成题目。',
        '【用户自定义要求】',
        sanitize(
          request.customPromptBody ??
            request.userRequirements ??
            '按场景正常出题，覆盖典型考点，难度递进。',
        ),
        '如果用户提供了原题、材料或官方范围，必须忠实使用；不得编造官方来源或声称命中真题。',
        '自定义场景同样使用通用题型；无法归类的题型用题干描述实现，不要发明协议外字段。',
      ].join('\n');
    case 'image_paper':
      return [
        '任务：识别图片试卷并结构化。',
        '要求：识别题号、材料、子题、公式、图表、答题框；答题框输出归一化坐标（0-1）到 pages[].regions[]；',
        '模糊内容标记 verificationStatus=unverified 并在题目中保留原文，不要猜测；原图答案区域用 mask 标注；',
        '无法识别的公式使用可读文本并在 extensions 中记录待核验。',
      ].join('\n');
    case 'fix_errors':
      return '任务：修复有问题的题目。只返回有问题的题与相关资源，保持原 ID 不变并将 revision 加 1；不要返回未修改的题目。';
    case 'add_answers':
      return '任务：为缺少答案或解析的题目补齐。保持题目 ID 与 revision 语义，补充 answerKeys、explanations；不要改动题干事实。';
    case 'mistake_variation':
      return `任务：生成错题变式。变式等级 L${request.variationLevel ?? 1}（1数字、2表达、3干扰项、4场景、5综合），保留同一知识点与解题结构，不得与错题原题完全相同。`;
    case 'difficulty_tune':
      return '任务：调整难度。保持知识点与题型不变，提高或降低数值范围/干扰项/步骤数量，并说明难度变化依据。';
    case 'add_speech':
      return '任务：补充朗读文本。为题干、选项、材料提供 speech，语言准确；听力原文 visible 仅 listening；解析朗读不得出现在交卷前。';
    case 'add_images':
      return '任务：补充题图。只生成参数化 diagram 或真实 Base64 图片；图片不得包含答案；无法生成时说明缺失，不要伪造。';
    case 'format_fix':
      return '任务：把输入内容修复为合法 DPQB 3.0 JSON，不改变题意与答案；只输出修复后的 JSON。';
    case 'text_convert':
      return '任务：把普通文本题目转换为 DPQB 3.0；保留原有题号顺序到 sections，规范选项与答案。';
    case 'batch_paper':
      return '任务：生成多套同范围试卷，每套独立 packageId 与 bank.id，题量均衡、难度分布一致，套间重复率低。';
    case 'extract_kp':
      return '任务：从给定内容提取知识点树，输出 JSON：{ "knowledgePoints": [{ "id", "name", "prerequisiteIds" }] }。不要生成题目。';
    case 'report_analysis':
      return `任务：只根据下面家长确认的匿名统计给学习建议，不推断身份、学校或情绪，不编造数据：\n${sanitize(request.anonymizedStats ?? '（无统计）')}`;
    case 'curriculum_convert':
      return '任务：把粘贴的教材目录转换为结构化 JSON：{ "units": [{ "title", "sections": [{ "title", "knowledgePoints": [] }] }] }。无法确认的内容标记 unverified，不要虚构章节。';
    case 'expand_bank':
      return '任务：在已有题库范围内扩充新题，避免与原题重复，保持相同教材范围与评分标准。';
    case 'sync_textbook':
      return '任务：按用户确认的教材范围出题；若目录未核验，明确在 extensions 中标注 scopeVerified=false。';
    case 'new_questions':
    default:
      return '任务：生成全新原创练习，覆盖指定知识点，题型多样，难度递进。';
  }
}

function sanitize(input: string): string {
  return input.replace(/[\u0000-\u001f]/g, ' ').slice(0, 2000);
}