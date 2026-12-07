# 测试报告（TEST_REPORT）

日期：2026-12-07
环境：Windows 11 Home（10.0.26300），Node v24.15.0，npm 11.12.1，Vitest 2.1.9，TypeScript 5.7.x（devDependency）

> 本报告只记录实际执行的测试。微信开发者工具编译、真机 E2E、性能压测未执行，见文末与 `docs/BLOCKERS.md`。

## 1. 执行命令与结果

```bash
npm install
npm run typecheck
npm run test
npm run check:project
```

| 命令 | 结果 |
|---|---|
| `npm install` | 成功，48 个开发依赖包 |
| `npm run typecheck`（`tsc -p tsconfig.json --noEmit`） | 通过，无输出 |
| `npm run test`（`vitest run`） | 13 个测试文件、166 项测试全部通过 |
| `npm run check:project` | 页面/WXML 标签/JSON/组件/事件/tabBar 图标/本地图片引用/WXSS 花括号与 rpx 残留检查通过；主包源码估算 610.1 KB |

Vitest 摘要：

```
 ✓ tests/session.test.ts (7 tests)
 ✓ tests/grading.test.ts (13 tests)
 ✓ tests/fixtures.test.ts (6 tests)
 ✓ tests/builtin.test.ts (6 tests)
 ✓ tests/utils.test.ts (12 tests)
 ✓ tests/dpqb.test.ts (23 tests)
 ✓ tests/arithmetic.test.ts (12 tests)
 ✓ tests/learning.test.ts (17 tests)
 ✓ tests/loose-json.test.ts (25 tests)
 ✓ tests/prompt.test.ts (8 tests)
 ✓ tests/manual-grading.test.ts (7 tests)
 ✓ tests/services.test.ts (21 tests)
 ✓ tests/adult-mode.test.ts (9 tests)

 Test Files  13 passed (13)
      Tests  166 passed (166)
```

项目自检摘要：

```
页面数量：17
主包：575.2 KB（源码未压缩，目标 ≤ 1.5 MB）
分包 packages/practice：70.0 KB
分包 packages/banks：9.6 KB
分包 packages/importer：18.4 KB
分包 packages/ai：22.2 KB
分包 packages/report：11.8 KB
分包 packages/parent：24.2 KB
分包 packages/profile：28.2 KB
分包 packages/onboarding：6.3 KB
合计：766.0 KB
✓ 页面、WXML 标签、JSON、组件、事件、tabBar 图标、WXSS 花括号与 rpx 残留检查通过
```

## 2. 覆盖内容

### 2.1 基础与工具（`tests/utils.test.ts`）

- SHA-256 已知向量（`abc`、空串、中文）、Base64 往返、非法 Base64 拒绝；
- 稳定序列化、FNV 指纹、题目指纹忽略 ID、文本相似度；
- 答案归一化、同义答案、大小写、数值单位剥离；
- 有理数化简/解析/等价，分母为零拒绝；
- 本地日期与种子随机可复现。

### 2.2 批改（`tests/grading.test.ts`）

- 单选正确/错误/未答；
- 多选全对、部分分、错选扣分；
- 作答类型不匹配判 invalid；
- 精确数值、容差、非法数值判错、分数等价与严格模式；
- 判断、多空填空部分分、空白空位；
- 排序、匹配、主观题与缺答案键进入人工批改；
- 答案键版本不一致判 invalid；
- 汇总正确率不含待批改与无效题。

### 2.3 数学生成器（`tests/arithmetic.test.ts`）

- 题量、答案/解析完整性、ID 唯一；
- 30 个种子逐题校验表达式与答案一致（自写求值器，不使用 eval）；
- 同种子完全一致、不同种子不同题；
- 不重复、不越界、乘除合法、除数非零；
- 有余数除法两空位；
- 题目不足不死循环；
- 分数的同分母、非负结果；
- 比较大小选项与答案一致。

### 2.4 DPQB 导入（`tests/dpqb.test.ts`）

- 合法文档通过；
- 强制关闭交卷前显示答案并警告；
- 参数化图形、真实 Base64 PNG 尺寸/哈希；
- 未知扩展保留、未知顶层字段归档；
- 单题错误隔离、重复 ID、缺答案键、答案引用不存在选项；
- 危险键（`__proto__`）阻断、未知主版本拒绝；
- 损坏 Base64、远程 URL 图片；
- 题数上限；
- 格式识别（DPQB/JSONL）、JSONL 解析、标准文本选择/填空、缺答案跳过、未知格式错误；
- 图片试卷 `pages` 协议保留、归一化矩形解析、越界区域拒绝。

### 2.5 会话状态与答案隔离（`tests/session.test.ts`）

- 合法/非法状态转换；
- 提交后不可编辑；
- 交卷前（含家长模式）一律拒绝答案访问；
- 交卷后（含待批改）允许；
- 内容块可见性过滤。

### 2.6 组卷、复习、掌握度、报告（`tests/learning.test.ts`）

- 组卷比例、补齐、短缺报告、种子确定性、过滤、排除；
- 复习间隔 0/1/3/7/14/30、答对延长、答错缩短、封顶、自然日到期；
- 掌握度权重、样本不足收缩、前置知识循环检测、拓扑顺序；
- 报告聚合、范围过滤、空状态、待批改提示。

### 2.7 服务集成（`tests/services.test.ts`）

- 首次初始化（档案 + 5 套内置题库），重复初始化不重复安装；
- 练习 → 保存作答 → 交卷 → 结果/错题/复习/掌握度；
- 重复提交幂等，不重复计分/错题；
- 会话文件不含答案键与解析；答案键在独立文件；
- 答题快照不包含答案可见性内容块；
- 暂停/恢复计时、交卷后禁止修改、未答统计、重练；
- 每日任务进度来自真实会话；
- 导入预览/提交/完全重复跳过；
- 报告只统计已交卷；
- AI 提示词任务；
- 首页聚合包含近 7 天轨迹、今日标记与可执行建议；
- 备份创建、预览、合并恢复、非法备份拒绝；
- 图片 Base64 资源随备份打包，并在新设备恢复到内容寻址文件。

### 2.8 内置题库（`tests/builtin.test.ts`）

- 5 套题库、ID 唯一、题数一致、策略安全；
- 题目/答案/解析/知识点引用完整；
- 每题用正确答案批改必须为 correct（防止答案键与题型错配）；
- 选择题答案引用现有选项；
- 题库内题干不重复。

### 2.9 人工批改与 PIN（`tests/manual-grading.test.ts`）

- 主观题交卷进入 PENDING_MANUAL，分数与报告；
- 家长评分后状态 GRADED、审计记录、报告重算；
- 超范围分数夹紧、重复批改拒绝；
- 答题视图不含答案键/解析；
- PIN 格式、加盐哈希、失败锁定。

### 2.10 示例文件（`tests/fixtures.test.ts`）

- `sample_primary_math.dpqb.json`：3 题 + 参数化图形；
- `sample_chinese.txt`：标准文本 3 题；
- `sample_english.jsonl`：头行 + 内联答案 2 题；
- `sample_ai_reply.txt`：整段 AI 回复（说明文字 + Markdown 代码块 + 内联答案）；
- `ai_generated_quirks.dpqb.json`：AI 常见格式差异（答案规则名、选项 content 块、blank 块、blankId、缺省 kind）；
- Schema 为合法 JSON。

### 2.11 AI 回复宽松 JSON（`tests/loose-json.test.ts`）

- Markdown 代码块 + 前后说明文字；
- 无围栏、夹杂说明的直接 JSON；
- 单引号、未加引号键、注释、尾逗号、Python 字面量修复；
- 全角括号、中文引号、全角标点；
- `result/data/output` 外层解包与字符串化 JSON；
- 题目数组、答案文本映射到选项 ID；
- 多个独立 JSON 题目对象合并且 ID 冲突重映射；
- 缺答案不虚构，交由校验器隔离；
- 截断 JSON 明确报错；
- 标准文本夹杂 AI 说明与 Markdown 粗体；
- 中文字段名（题目/题干/选项/答案/解析/知识点）；
- 标准 DPQB 缺答案键时从内联 `answer` 补全；
- 中文未加引号键名、按顺序排列的 answers 数组；
- 行尾续行反斜杠、HTML 空白实体；
- 兼容 `single_choice` / `fill_blank` 规则名、`value` 答案、选项 content 块、blank 内容块、`blankId`、缺省空位 kind，并验证修复后客观题可真实批改；
- 答案位于 `interaction.answer`、`correct_option`、`answerIndex`、顶层 `answers`（1-based/0-based 序号）以及独立 JSON 答案片段时均可补全。

### 2.12 提示词与自定义考试（`tests/prompt.test.ts`）

- JSON 提示词末尾包含格式硬约束与自检清单；
- JSONL / 标准文本任务使用对应契约；
- 报告分析与知识点提取不误加题目 Schema；
- 自定义考公/考博场景、题型配比、自定义正文；
- 格式要求位于自定义正文之后（末尾），且任务记录落盘。

## 2.13 双模式与成人端（`tests/adult-mode.test.ts`）

- 幼儿园/小学/初中映射儿童模式；成人模式与旧版 custom 档案映射成人模式；
- 成人模式无年级选项、档案摘要不出现学期；
- 成人科目表独立于儿童科目，覆盖行测、申论、政治、英语、数学、专业课、法律、编程、财经、面试、外语、通用；
- 旧版自定义档案获得成人科目；
- 内置题库 ID 可识别，成人端过滤后不出现任何内置题目；
- 成人提示词包含 DPQB 3.0 硬约束（`format="DPQB"`、`schemaVersion="3.0.0"`）、用户要求与题量，不包含年级信息；
- 成人提示词任务落盘可找回；
- 未知成人科目仍能生成默认题型分配。

## 3. 未执行 / 未覆盖

| 项目 | 原因 | 处理 |
|---|---|---|
| 微信开发者工具编译 | 本机无工具 | `BLOCKERS B-01` |
| 真机 E2E（答题/交卷/导入/备份/音频/文件选择） | 无设备环境 | `BLOCKERS B-02` |
| 页面 WXML 渲染与交互 | Node 无小程序渲染层 | 依赖工具/真机验证 |
| 成人模式真机流程（建档 → 出题 → 复制 → 导入 → 刷题 → 错题本） | 无设备环境 | 真机验证 |
| 文件系统与 storage 实测 | Node 使用内存实现 | 真机验证 |
| 性能（首页 2s、切题 150ms、低内存） | 无实测环境 | `BLOCKERS B-13` |
| 打印/图片试卷/TTS/OCR | 功能未实现 | `BLOCKERS B-04/05/06/07` |
| 教材目录正确性 | 无授权来源 | `BLOCKERS B-03` |

## 4. 复现

```bash
cd E:\WeChatProjects\studymate
npm install
npm run check
```

`npm run check` 依次执行类型检查、157 项测试与项目自检；全部通过时退出码为 0。
















