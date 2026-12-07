# 提示词模板库

这些模板与 `miniprogram/engines/prompt/prompt-builder.ts` 生成的提示词保持一致，便于离线查看、打印或自行修改。

| 文件 | 用途 |
|---|---|
| `main_questions.md` | 全新出题 / 教材同步主模板（DPQB 3.0） |
| `image_paper.md` | 图片试卷结构化（含页面区域协议） |
| `mistake_variation.md` | 错题变式 L1-L5 |
| `fix_errors.md` | 修复导入错误 / 补答案解析 |
| `report_analysis.md` | 匿名学习报告分析 |
| `custom_exam.md` | 考公 / 考博 / 职业考试等自定义场景提示词 |
| `format-contract.md` | 追加在提示词末尾的 DPQB 格式硬约束与自检清单 |

使用流程：在小程序「AI 工坊」选择任务与范围 → 生成提示词 → 复制或导出 `.txt` → 粘贴到外部 AI（DeepSeek、豆包、Claude、ChatGPT 等）→ 保存返回的 JSON/文本 → 在「导入题库」粘贴或选择文件 → 预览校验 → 确认导入。

所有题目类提示词末尾都会自动追加 `format-contract.md` 中的格式硬约束与自检清单；自定义考公/考博/职业考试场景见 `custom_exam.md`。

注意：

- 不保证教材目录准确；未核验范围只能按用户提供的知识点出题。
- AI 输出可能包含事实错误，导入后保留「未核验」标记。
- 不要把儿童姓名、学校、照片、录音等个人信息发送给外部 AI。
- 图片必须为真实 Base64，且不得包含答案。