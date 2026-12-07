# 计划：儿童端 / 成人端双模式定位

## Context

原产品面向幼儿园到初中，但「自定义」阶段与成人刷题需求混在一起：成人用户打开后仍会看到儿童内置题库、教材与年级配置，且没有针对「写要求 → 生成题目 → 刷题 → 错题本」的高效界面。

本次重构把用户明确拆成两类：

- **儿童端（主定位）**：幼儿园、小学、初中。保留内置原创题库、数学/认知生成器、教材范围、每日计划、家长门禁。
- **成人端**：高中、大学、研究生、职场、考公、职业资格等自定义刷题。**没有默认题目**，只通过「写题目要求 → 生成固定 DPQB 3.0 提示词 → 外部 AI 出题 → 粘贴导入 → 刷题 / 错题本」闭环；界面换成深色效率风，不出现教材、年级、家长 PIN 门禁。

## 涉及文件清单

### 新建

- `tests/adult-mode.test.ts` — 双模式映射、成人科目、内置题库排除、成人提示词测试
- `docs/plan_adult_mode.md` — 本计划

### 修改

| 文件 | 改动 |
|---|---|
| `miniprogram/core/domain/types.ts` | `Stage` 增加 `adult`；新增 `LearningMode` |
| `miniprogram/config/stages.ts` | 成人标签、`isAdultStage`、`modeOf`、成人无年级选项、成人摘要 |
| `miniprogram/config/labels.ts` | 成人阶段与年级展示 |
| `miniprogram/config/subjects.ts` | 新增 12 个成人科目（行测、申论、政治、英语、数学、专业课、法律、编程、财经、面试、外语、通用） |
| `miniprogram/data/builtin.ts` | `isBuiltinBankId`，供成人端排除内置题库 |
| `miniprogram/utils/format.ts` | 成人档案摘要不显示学期 |
| `miniprogram/services/parent-guard.ts` | 成人模式跳过家长 PIN |
| `miniprogram/packages/profile/pages/edit/index.ts/.wxml` | 档案增加「成人模式」；隐藏年级/学期/学制/教材；旧 `custom` 档案落到成人选项 |
| `miniprogram/pages/home/index.ts/.wxml/.wxss` | 成人深色控制台：指标、继续刷题（随机 10 题）、出题/题包/错题/导入/报告/备份 |
| `miniprogram/pages/specialty/index.ts/.wxml/.wxss` | 成人「出题工坊」：场景、科目、要求、题量、题型 → 固定 DPQB 提示词 → 复制 / 导入 |
| `miniprogram/pages/banks/index.ts/.wxml` | 成人「我的题包」：过滤内置题库，空状态引导出题 |
| `miniprogram/pages/review/index.ts/.wxml` | 成人「错题本」文案与标题 |
| `miniprogram/pages/profile/index.ts/.wxml` | 成人档案页文案、入口命名 |

## 详细设计

### 1. 模式判定

```ts
export type Stage = 'kindergarten' | 'primary' | 'junior' | 'adult' | 'custom';
export function isAdultStage(stage: Stage): boolean {
  return stage === 'adult' || stage === 'custom';
}
export function modeOf(stage: Stage): 'kids' | 'adult' {
  return isAdultStage(stage) ? 'adult' : 'kids';
}
```

`custom` 作为旧档案兼容值保留，语义等同成人模式。

### 2. 成人档案

- `grade = 0`、`term = 'first'`、`schoolSystem = 'custom'`、`textbooks = []`。
- 档案页面隐藏年级、学期、学制、教材与范围配置。
- 同一设备可同时存在儿童与成人档案，切换后界面与题库视图随之变化。

### 3. 无默认题目

- 内置题库仍安装（儿童档案需要），但成人端所有题库列表通过 `isBuiltinBankId` 过滤。
- 成人首页、题库页、刷题入口都不会出现内置题。
- 成人「继续刷题」从最近成人题包随机抽 10 题；无题包时引导去出题工坊。

### 4. 成人出题（固定格式）

输入：

- 场景预设：考研 / 考公 / 大学课程 / 四六级 / 职业资格 / 面试 / 编程 / 自定义
- 科目：成人科目表
- 题目要求：自然语言（范围、考点、难度、风格）
- 题量：1–100
- 题型配比：单选 / 多选 / 判断 / 填空 / 简答 / 论述 / 混合

输出：`createCustomPromptTask` 生成的提示词，末尾强制附带：

- DPQB 3.0 最小结构
- `format="DPQB"`、`schemaVersion="3.0.0"`
- 答案键 / 解析 / 知识点 / 难度 / 分值
- 交卷前不泄露答案

提示词可复制、可导出，任务记录落盘；导入复用现有宽松 JSON 解析。

### 5. 成人界面

- 深色控制台（#0b1220 + 蓝紫/青渐变），与儿童端浅色卡片风格区分。
- 首页：累计刷题、客观正确率、错题数、继续刷题、六个快捷入口、我的题包。
- 专项：出题工坊。
- 题库：我的题包。
- 复习：错题本。
- 我的：成人档案与数据。

### 6. 家长门禁

`requireParent` 在当前档案为成人时直接放行；儿童端逻辑不变。

## 复用组件

- 会话与批改：`services/practice-service.ts`、`services/review-runner.ts`
- 提示词：`engines/prompt/prompt-builder.ts`、`services/prompt-service.ts`
- 导入：`services/import-service.ts`、`packages/importer`
- 错题与复习：`services/review-service.ts`、`pages/review`
- 报告与备份：`packages/report`、`packages/profile/pages/backup`
- 图标：`miniprogram/images/icons/*`

## 实现完成状态

| 文件 | 状态 |
|---|---|
| `core/domain/types.ts` | ✅ |
| `config/stages.ts` / `labels.ts` / `subjects.ts` | ✅ |
| `data/builtin.ts` | ✅ |
| `utils/format.ts` | ✅ |
| `services/parent-guard.ts` | ✅ |
| 档案编辑页 | ✅ |
| 首页成人控制台 | ✅ |
| 专项出题工坊 | ✅ |
| 题库成人题包 | ✅ |
| 复习错题本 | ✅ |
| 我的成人页 | ✅ |
| `tests/adult-mode.test.ts` | ✅ 9 项 |
| 文档更新 | ✅ |

## 验证方式

```bash
cd E:\WeChatProjects\studymate
npm run typecheck
npm run test
npm run check:project
```

- 类型检查必须通过。
- 全量测试（166 项）通过，其中 `adult-mode.test.ts` 覆盖模式映射、成人科目、内置题库排除、成人提示词。
- 项目自检通过（页面、WXML 标签、事件、图标）。
- 真机验证待执行：成人档案切换、出题提示词复制、AI 回复导入、随机刷题、错题本。