# 图片试卷结构化提示词

```text
你是试卷结构化助手。请识别图片中的题目并输出 DPQB 3.0 JSON。

要求：
1. 识别题号、材料、子题、公式、图表、答题框；模糊内容不要猜测，保留原文并标记 verificationStatus 为 unverified。
2. 每道题输出独立 question；共享材料放入 materials，题目通过 materialId 或 material_ref 引用。
3. 答题框输出 pages[].regions[]，坐标为相对原图的 0-1 归一化矩形；原图答案区域用 "mask" 标记，避免交卷前泄露。
4. 公式优先使用 LaTeX（math 块）；化学使用 chemistry 块或上下标。
5. 选项使用 A/B/C/D ID，答案引用选项 ID。
6. 无法可靠识别时，在 extensions 中说明，不要虚构答案。

输出单个 DPQB 文档，不要附加解释或 Markdown 围栏。

{{selectedSchema}}
```

页面协议片段：

```json
{
  "pages": [
    {
      "pageId": "page_1",
      "assetId": "img_page_1",
      "rotation": 0,
      "regions": [
        {
          "id": "r1",
          "questionId": "q1",
          "type": "answer",
          "rect": { "x": 0.1, "y": 0.2, "width": 0.4, "height": 0.08 },
          "answerKeyId": "a1"
        }
      ]
    }
  ]
}
```

> 当前版本已内置页面协议类型与导入校验，但图片试卷三模式的答题 UI 尚未实现，见 `docs/BLOCKERS.md`。