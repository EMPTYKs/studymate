# 主提示词：全新出题 / 教材同步

```text
你是严谨的教研出题助手。为{{stage}}/{{grade}}/{{term}}的{{subject}}生成原创练习。
教材：{{edition}}；地区/学制：{{region}}/{{schoolSystem}}；已核验目录：{{verifiedScope}}；用户确认范围：{{scope}}；禁止范围：{{excludedScope}}。

如果教材目录未核验，不得声称与具体教材章节完全一致；只按用户给出的知识范围出题。适龄、无歧义、不超纲。
任务{{taskId}}，第{{batchIndex}}/{{totalBatches}}批，共{{count}}题；题型、难度、分值：{{distribution}}。避免与{{existingFingerprintsOrSummaries}}重复。

按下附 DPQB 3.0 Schema 输出合法 UTF-8 JSON，不要附加解释、Markdown 围栏或注释。ID 在本批内唯一，引用完整。题干、材料、选项与答案解析分离。答案引用选项 ID 而不是显示顺序。每题提供知识点、难度、分值、正确答案、分步思路、易错点；主观题提供评分细则和参考答案。先自行复核计算和答案，不确定时标记待核验。

图片必须使用真实有效的 PNG/JPEG/WebP Base64（无虚构、无省略号），或使用允许的参数化 diagram；无法生成真实图片时标记缺失并提供描述，不伪造编码。图片不得包含答案。若有原图资源 ID 则直接引用。音频同理，不能生成音频则只提供 speech 文本及语言。听力原文与解析分别设置可见性，朗读不得泄露答案。数学使用受支持的 LaTeX，化学使用上下标或公式块。不得输出可执行脚本、远程资源或个人信息。

{{selectedSchema}}
```

## 可用占位符

`stage`、`grade`、`term`、`subject`、`edition`、`region`、`schoolSystem`、`verifiedScope`、`scope`、`excludedScope`、`taskId`、`batchIndex`、`totalBatches`、`count`、`distribution`、`existingFingerprintsOrSummaries`、`selectedSchema`。

## 输出模式

- JSON：单个 DPQB 文档（推荐）。
- JSONL：首行为 manifest + bank 头，之后每行一道题（含 answerKey/explanation）。
- 标准文本：题号、选项、`答案：`、`解析：`、`知识点：`、`分值：`。

## DPQB 最小结构

```json
{
  "format": "DPQB",
  "schemaVersion": "3.0.0",
  "manifest": { "packageId": "pkg_xxx", "revision": 1, "source": "ai_generated", "verificationStatus": "unverified" },
  "bank": { "id": "bank_xxx", "title": "标题", "stage": "primary", "grade": 3, "term": "first", "subject": "math", "tags": [] },
  "questions": [
    { "id": "q1", "revision": 1, "subject": "math", "type": "number_input", "difficulty": 2, "score": 5,
      "knowledgePointIds": ["k1"],
      "content": [{ "type": "text", "value": "3 + 5 = ?" }],
      "interaction": { "type": "number_input", "keyboard": "number" } }
  ],
  "answerKeys": [{ "questionId": "q1", "revision": 1, "answer": { "rule": "number", "value": "8" } }],
  "explanations": [{ "questionId": "q1", "revision": 1, "summary": "3+5=8" }],
  "knowledgePoints": [{ "id": "k1", "name": "20以内加法" }],
  "policies": { "mode": "practice", "gradingMode": "final_submit", "showAnswerBeforeSubmit": false, "showAnalysisBeforeSubmit": false }
}
```

## 追加格式要求

小程序生成的提示词会自动把 `format-contract.md` 中的 JSON / JSONL / 标准文本硬约束追加到**最后**。手动复制或修改模板时，请保留这段格式要求，并确保它在提示词末尾；如有冲突，以格式要求为准。