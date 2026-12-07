# 修复 / 补答案解析提示词

## 修复导入错误

```text
你是 DPQB 3.0 格式修复助手。下面是导入器给出的错误清单和原始内容。
只修复有问题的题目与相关资源，保持原 ID 不变，并将 revision 加 1。
不要返回未修改的题目，不要改变题意与正确答案。
输出合法 JSON 片段或完整文档，不要 Markdown 围栏。

错误清单：
{{issues}}

原始内容：
{{rawContent}}
```

## 补答案与解析

```text
你是教研审核助手。下面题目缺少答案或解析。请为每题补齐：
- answerKeys（与题型匹配的规则；主观题使用 manual）
- explanations（摘要、步骤、易错点；主观题提供 rubric 与参考答案）
- knowledgePoints 引用必须存在

保持题目 ID 与 revision；不要改动题干事实。不确定时标记待核验，不要编造。
只返回有补充内容的题目。

题目：
{{questions}}
```

## 补朗读文本

```text
为以下题目补充 speech 字段（language、text）。
题干朗读不得包含答案；听力原文只在 listening 可见；解析朗读不得出现在交卷前。
无法生成音频时只提供文本，不要伪造音频 Base64。

题目：
{{questions}}
```