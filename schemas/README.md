# DPQB 3.0 导入指南

DPQB（Daily Practice Question Bank）是每日练的开放题库交换格式。小程序导入器是最终校验权威；`dpqb-3.0.schema.json` 用于编辑器提示与外部 AI 约束。

## 1. 支持的输入

| 格式 | 说明 |
|---|---|
| DPQB JSON | 完整文档，推荐；扩展名可为 `.json` / `.dpqb` |
| JSONL | 首行题库头（manifest + bank），之后每行一道题；可用 `question/answerKey/explanation` 包装 |
| 标准文本 | 题号 + 选项 + `答案：` + `解析：` + `知识点：` + `分值：` |
| 旧版 2.x JSON | 尽力迁移：识别 questions 数组、内联 answer、字符串 content；无法识别时明确拒绝 |
| AI 回复文本 | 自动识别说明文字/Markdown 代码块中的 JSON，并修复常见脏格式（见 1.1） |

### 1.1 AI 回复自动识别

用户可以直接粘贴整段 AI 回复，不需要手动只保留 JSON。导入器会：

- 从 Markdown 代码块、说明文字前后、整段文本中提取平衡的 JSON；
- 修复单引号字符串、未加引号的键、`//` 与 `/* */` 注释、尾随逗号、全角括号/冒号/逗号、中文引号、Python `True/False/None`、字符串内换行；
- 解包 `data` / `result` / `output` / `response` / `questionBank` 等外层对象；
- 支持题目数组、多个独立 JSON 题目对象合并、ID 冲突自动改名；
- 支持中文字段名：`题目`、`题干`、`选项`、`答案`、`解析`、`知识点`、`题库`；
- 支持内联 `answer` / `correctAnswer`，并把选项文本答案映射到选项 ID；
- 兼容 AI 题库常见差异：`single_choice` / `multiple_choice` / `fill_blank` / `judge` 等答案规则名、`value` 单选答案、选项 `content` 内容块、`blank` 内容块、`blankId`、缺省空位 `kind`、行尾续行反斜杠与 HTML 空白实体；
- 缺少答案时不虚构答案，题目仍由校验器隔离；所有修复项和警告会显示在预览的“自动识别与修复”中。

限制：JSON 必须完整（截断内容会报错而不是猜测补齐）；不识别 Markdown 表格、PDF/Word 或图片 OCR。自动识别后仍会执行 DPQB 校验，请务必在预览中确认题目、答案与资源。

不支持：HTML、JavaScript、宏、远程 URL 资源、ZIP 资源包（当前版本）、PDF/Word 直接解析。

## 2. 顶层字段

必填：`format`（=DPQB）、`schemaVersion`（3.x）、`manifest`、`bank`、`questions`、`answerKeys`。

推荐：`curriculum`、`generation`、`explanations`、`rubrics`、`knowledgePoints`、`policies`、`extensions`。

`policies` 中的 `showAnswerBeforeSubmit` / `showAnalysisBeforeSubmit` 若为 `true`，导入器会给出警告并强制改为 `false`；`gradingMode` 固定为 `final_submit`。

## 3. 题目类型与答案规则

| 题型 | 答案规则 |
|---|---|
| single_choice | `{ "rule": "choice", "values": ["A"] }` |
| multiple_choice | `{ "rule": "choice", "values": ["A","C"], "partialCredit": "per_option" }` |
| true_false | `{ "rule": "boolean", "value": true }` |
| number_input | `{ "rule": "number", "value": "26", "unit": "厘米", "tolerance": 0 }` |
| fraction_input | `{ "rule": "fraction", "numerator": 1, "denominator": 2, "allowEquivalent": true }` |
| fill_blank | `{ "rule": "blanks", "blanks": [{ "id": "b1", "rule": "text", "value": "苹果", "alternatives": ["果实"] }] }` |
| ordering | `{ "rule": "ordering", "values": ["b","c","a"] }` |
| matching | `{ "rule": "matching", "pairs": [{ "left": "L1", "right": "R1" }] }` |
| short_answer / essay | `{ "rule": "manual" }`（进入人工批改，可附 rubrics） |
| listening | `choice` 或 `blanks`；`interaction.playLimit` 限制播放次数 |

数值使用精确有理数比较，不走浮点相等；文本答案支持同义答案、大小写策略与 Unicode NFKC 规范化。

## 4. 内容块

`text`、`rich_text`（纯文本，不允许 HTML 标签）、`math`（LaTeX 文本）、`chemistry`、`pinyin`、`phonetic`、`image`、`diagram`、`table`、`audio`、`material_ref`、`code`（只读）、`line_break`。

可见性：`question`、`listening`、`answer`、`explanation`、`parent_only`。答题端会过滤 `answer` / `explanation` / `parent_only` 块。

## 5. 参数化图形

```json
{
  "id": "d1",
  "type": "diagram",
  "diagramType": "rectangle",
  "parameters": { "width": 8, "height": 5, "unit": "厘米", "showLabels": true },
  "visibility": "question"
}
```

支持：rectangle、triangle、circle、number_line、coordinate、bar_chart、fraction、circuit、force、shape。参数仅允许数字、字符串、布尔值；禁止外部 URL 与脚本。渲染器只读取白名单参数。

## 6. Base64 资源

```json
{
  "id": "img1",
  "type": "image",
  "mimeType": "image/png",
  "encoding": "base64",
  "data": "iVBORw0KGgo...",
  "visibility": "question"
}
```

- 图片：`image/png`、`image/jpeg`、`image/webp`；单文件 ≤ 512KB；总资源 ≤ 8MB；像素 ≤ 16M；边长 ≤ 8192。
- 音频：`audio/mpeg`、`audio/mp4`、`audio/aac`、`audio/wav`、`audio/ogg`、`audio/x-m4a`（需真机确认）。
- 导入器重新计算 sha256、字节数与图片尺寸；若声明 sha256 不一致则拒绝。
- 解码后按 sha256 写入本地文件，预览中不再保留 Base64。

## 7. 安全限制

- 拒绝 `__proto__`、`prototype`、`constructor` 键；
- 嵌套深度 ≤ 20，文本 ≤ 20000 字符，单包题数 ≤ 5000，资源数 ≤ 2000；
- 拒绝外部 URL、未知可执行格式、HTML 标签与脚本片段；
- 单题错误隔离，包级错误阻断；未知字段保留但不执行；
- 去重：与现有题库规范化内容指纹完全相同的题会跳过并提示。

## 8. JSONL 示例

```
{"format":"DPQB","schemaVersion":"3.0.0","manifest":{...},"bank":{...},"knowledgePoints":[...]}
{"id":"q1","revision":1,"subject":"math","type":"number_input","content":[...],"interaction":{...},"answer":"8","explanation":"3+5=8"}
```

题行 `answer` 可以是字符串、数组或布尔值，导入器按题型推断答案规则；也可以显式写 `answerKeys` / `explanations`。

## 9. 标准文本示例

```
1. 6 + 7 = ?
答案：13
解析：6+7=13
知识点：20以内加法
分值：5

2. 下面哪个是水果？
A. 苹果
B. 椅子
答案：A
知识点：生活常识
```

多空答案使用 `|` 分隔，例如 `答案：8 | 24`；`题型：` 可显式指定单选/多选/判断/填空。

## 10. 迁移与版本

- 主版本 3：接受。
- 主版本 2：调用尽力迁移器，识别 questions 数组、内联 answer、字符串 content；无法识别时提示重新导出。
- 其他主版本：拒绝，并提示使用 DPQB 3.0。

导入前请务必在预览中检查题数、错误路径、重复数与资源状态。AI 生成内容保留「未核验」标记，重要内容由家长复核。