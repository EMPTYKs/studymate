# DPQB 输出格式硬约束（追加在提示词最后）

小程序生成提示词时，会自动把以下契约追加到末尾；手动编辑提示词时，也请保留在最后，并注明“如与前文冲突，以本节为准”。

## JSON 模式

```text
【输出格式要求（最高优先级，必须严格遵守；如与前文冲突，以本节为准）】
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
6. interaction.blanks 每项必须有 id 和 kind（text|number|fraction）；正文 content 不要出现 "blank" 类型的块。
7. 所有 id 在本包内唯一；answerKeys/explanations 通过 questionId 引用；knowledgePointIds 必须存在于 knowledgePoints。
8. 图片/音频必须是真实 Base64 或参数化 diagram；禁止外部 URL、脚本、个人信息。
9. policies 必须包含 gradingMode="final_submit"、showAnswerBeforeSubmit=false、showAnalysisBeforeSubmit=false。
10. 输出前自检：JSON 可解析；题量准确；每题有答案与解析；选项/知识点引用存在；填空数量一致；没有使用禁止的 rule 名。
11. 增量修复或多套试卷任务可只输出相关题目或多套结构，但仍须保留 questions 与 answerKeys/explanations，不得省略答案或引用。
12. 每道题都必须有可判定的答案。即使用户只给题干，也要自行解答并给出 answerKey；无法确定答案时不要生成该题，宁可减少题量也不要输出缺答案的题。
```

## JSONL 模式

```text
【输出格式要求（最高优先级；如与前文冲突，以本节为准）】
1. 第一行输出题库头：包含 format="DPQB"、schemaVersion="3.0.0"、manifest、bank、knowledgePoints。
2. 之后每行一道题，必须是独立合法 JSON；题目行内包含 id、type、content、interaction、answer（或 answerKey）。
3. answer 规则同上：只允许 choice/boolean/number/fraction/blanks/ordering/matching/manual；禁止 single_choice/multiple_choice/fill_blank/judge。
4. 选择题 options 用 [{"id":"A","text":"..."}]；填空答案用 id，不用 blankId；interaction.blanks 必须有 id 和 kind。
5. 不要输出 Markdown 围栏、解释或空行中的其他内容。
6. 输出前自检：逐行可解析；题量准确；每题有答案；引用完整。
```

## 标准文本模式

```text
【输出格式要求（最高优先级；如与前文冲突，以本节为准）】
1. 按标准文本输出，不要 JSON，不要 Markdown 表格。
2. 每题格式：题号、题干；如有选项，每行一个 A/B/C/D 选项；随后输出「答案：」「解析：」「知识点：」「分值：」。
3. 填空题答案用 text 或数字；多空答案使用「|」分隔，例如：答案：24|3。
4. 判断题答案写「对」或「错」。
5. 题目之间空一行；不要输出其他说明文字。
6. 输出前自检：题号连续；每题有答案；选择题答案在 A-H 内。
```

> 导入器也会做宽松识别与修复，但提示词仍应以严格格式为目标，减少校验失败与人工修复。修复项会在导入预览中列出。