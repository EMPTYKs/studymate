# 示例文件

| 文件 | 用途 | 验证 |
|---|---|---|
| `fixtures/dpqb/sample_primary_math.dpqb.json` | DPQB 3.0 完整示例（数字、单选、判断 + 参数化长方形） | `tests/fixtures.test.ts` |
| `fixtures/text/sample_chinese.txt` | 标准文本导入（单选、填空、判断） | 同上 |
| `fixtures/jsonl/sample_english.jsonl` | JSONL（头行 + 内联答案题行） | 同上 |
| `fixtures/ai-reply/sample_ai_reply.txt` | 整段 AI 回复：说明文字 + Markdown 代码块 + 内联答案 | `tests/fixtures.test.ts` |
| `fixtures/dpqb/ai_generated_quirks.dpqb.json` | AI 常见差异：`single_choice`/`fill_blank` 规则名、选项 content 块、blank 内容块、blankId、缺省 kind | `tests/fixtures.test.ts` |

这些文件为原创示例，不复制任何教材或商业试卷。运行：

```bash
npm run fixtures:validate
```

测试会实际调用导入器解析并校验，断言可接受题目 ID 与资源类型，而不是只检查文件能读。

在小程序中体验：`我的 → 家长中心`（未设 PIN 可直接进入）→ 导入题库 → 填入示例 → 校验并预览。也可以把文件内容复制到「导入题库」的文本框，或保存为文件后通过「选择聊天文件」导入。