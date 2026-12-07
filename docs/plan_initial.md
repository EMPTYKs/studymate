# 每日练 V4.0 · 实施计划

## 1. Context

依据根目录 `CLAUDE.md`（每日练 V4.0 全量需求基线）从空模板创建原生微信小程序。目标：单机优先、无后端、无内置模型密钥，支持多孩子档案、全科练习、最终交卷批改、DPQB 3.0 开放题库、AI 提示词、错题复习、家长管理与本地备份。

本次交付范围：可导入微信开发者工具的完整 TypeScript 小程序 + 可独立运行的纯 TS 引擎测试 + 协议 Schema/真实样例 + 交付文档。微信开发者工具与真机验证不在本机环境内，明确列为待验证项。

## 2. 涉及文件清单

### 工程与配置（新建/修改）
- `package.json`、`package-lock.json`、`vitest.config.ts`、`.gitignore`
- `project.config.json`（`miniprogramRoot: miniprogram/`、TypeScript 编译插件、AppID 占位）
- `miniprogram/app.ts`、`app.json`、`app.wxss`、`theme.json`、`sitemap.json`、`tsconfig.json`、`typings/index.d.ts`

### 核心领域与引擎（纯 TS）
- `miniprogram/core/domain/types.ts`、`session.ts`、`responses.ts`、`import.ts`
- `miniprogram/core/utils/*`（result/hash/text/date/random/ids/sha256）
- `miniprogram/engines/grading/{grade,numeric}.ts`
- `miniprogram/engines/practice/{state-machine,access-policy}.ts`
- `miniprogram/engines/generation/arithmetic.ts`
- `miniprogram/engines/assembly/paper.ts`
- `miniprogram/engines/review/schedule.ts`
- `miniprogram/engines/mastery/mastery.ts`
- `miniprogram/engines/report/report.ts`
- `miniprogram/engines/prompt/prompt-builder.ts`
- `miniprogram/engines/question/registry.ts`
- `miniprogram/engines/import/{dpqb,parse,image-meta}.ts`

### 配置与数据
- `miniprogram/config/{subjects,stages,labels,scope}.ts`
- `miniprogram/data/{defaults,store,builtin}.ts`
- `miniprogram/infrastructure/{platform,kv,files}.ts`
- `miniprogram/services/*`（practice/review/review-runner/import/daily/report/prompt/bank/backup/manual-grading/pin/parent-guard/dashboard）

### 页面与组件（17 页 + 1 组件）
- 主包：`pages/{home,specialty,banks,review,profile}/index.*`
- 分包：`packages/practice`（config/session/result）、`packages/banks/detail`、`packages/importer`、`packages/ai`、`packages/report`、`packages/parent`（index/grading）、`packages/profile`（edit/backup）、`packages/onboarding`
- `components/diagram/*`（Canvas 参数化图形）

### 协议、样例与测试
- `schemas/dpqb-3.0.schema.json`、`schemas/README.md`
- `fixtures/dpqb/sample_primary_math.dpqb.json`、`fixtures/text/sample_chinese.txt`、`fixtures/jsonl/sample_english.jsonl`、`fixtures/README.md`
- `prompt-templates/*`
- `curriculum-data/general-scope-templates.json`
- `tests/*.test.ts`（10 个文件）
- `scripts/check-project.mjs`

### 文档
- `README.md`、`docs/REQUIREMENTS.md`、`PROGRESS.md`、`DECISIONS.md`、`BLOCKERS.md`、`TEST_REPORT.md`、`CHANGELOG.md`

## 3. 详细设计

### 3.1 目录与构建
- 小程序根为 `miniprogram/`，由 `project.config.json` 的 `miniprogramRoot` 指定。
- TypeScript 由微信开发者工具的 `useCompilerPlugins: ["typescript"]` 编译；`miniprogram-api-typings` 仅用于类型检查，不进入运行时包。
- 运行时零 npm 依赖，不需要「构建 npm」。

### 3.2 存储
- `wx.setStorageSync` 只存小索引：档案、设置、题库索引、会话索引、每日任务、计划、AI 任务。
- 大对象存 `wx.env.USER_DATA_PATH/studymate/`：题库、会话、答案隔离文件、复习数据、导入预览、备份、资源（内容寻址）。
- 内存实现 `MemoryKeyValueStore` / `MemoryFileStore` 供 Node 测试与预览。

### 3.3 答案隔离
- 创建会话时，题目内容快照写入会话文件（过滤 `answer`/`explanation`/`parent_only` 内容块）。
- 答案键、解析、评分细则写入独立 `sessions/<id>.key.json`，答题页从不读取。
- 交卷时读取答案文件批改；状态机强制 `SUBMITTING → SUBMITTED → GRADED/PENDING_MANUAL`，重复提交幂等。

### 3.4 DPQB 3.0
- 导入：格式识别 → 解析 → 安全扫描（原型污染/深度/长度）→ 资源 Base64 解码与哈希校验 → 逐题校验与隔离 → 去重 → 预览 → 确认写入。
- 单题错误隔离，包级错误阻断；未知扩展字段保留在 `extensions`。
- 资源：PNG/JPEG/WebP + 音频白名单，单文件 512KB、总量 8MB、像素/边长限制；按 sha256 内容寻址转存文件。

### 3.5 批改与学习闭环
- 客观题：稳定 ID 比较；多选 `per_option` 规则；填空逐空部分分；数值/分数使用精确有理数；文本支持同义答案与大小写策略。
- 主观题：`pending_manual`，家长评分后重算 `summarizeGrades`，保留 `manualGrades` 审计。
- 错题、间隔复习（0/1/3/7/14/30 天）、知识点统计与掌握度（30/30/20/15/5 权重，样本 <5 标记 insufficient）。

### 3.6 生成与组卷
- 口算/分数/比较大小生成器使用种子随机数，答案由算法精确计算；同日同配置稳定复现，可「换一组」。
- 组卷按新题/错题/复习题比例抽取，不足时如实报告短缺与补位。

## 4. 复用组件

- `core/utils/sha256.ts`：资源哈希、PIN、备份完整性。
- `core/utils/hash.ts`：稳定序列化、FNV 指纹、文本相似度。
- `engines/grading/grade.ts`：批改与人工评分重算共用。
- `engines/review/schedule.ts`：Review 页面与每日任务共用。
- `services/parent-guard.ts`：导入/编辑/备份/批改统一家长验证。
- `utils/session-view.ts`：答题渲染统一构建。
- `components/diagram`：参数化图形统一渲染。

## 5. 实现完成状态

| 模块 | 状态 | 证据 |
|---|---|---|
| 工程/TS/分包/主题 | 已完成 | `miniprogram/app.json`、`project.config.json`、`npm run check:project` |
| 领域/引擎/存储/服务 | 已完成 | `miniprogram/{core,engines,services,infrastructure}`、157 项测试 |
| 五栏页面与答题闭环 | 已完成 | `pages/*`、`packages/practice/*`、服务集成测试 |
| 导入（JSON/JSONL/文本） | 已完成 | `engines/import/*`、fixtures 测试 |
| AI 提示词工坊 | 已完成（本地） | `engines/prompt/*`、`packages/ai` |
| 错题/复习/报告/人工批改 | 已完成（核心） | `pages/review`、`packages/report`、`packages/parent/grading`、测试 |
| 备份与恢复 | 已完成（合并恢复） | `services/backup-service.ts`、测试 |
| 图片试卷三模式/手写/打印/TTS | 未实现 | 见 `docs/BLOCKERS.md` |
| 微信开发者工具/真机验证 | 待验证 | 本机无工具环境 |

## 6. 验证方式

```bash
npm install
npm run typecheck
npm run test          # 157 项
npm run check:project # 页面/JSON/组件/事件/包体估算
npm run check         # 全部串行执行
```

微信开发者工具：导入项目根目录，确认 `miniprogramRoot` 与 TypeScript 编译插件生效；真机验证答题、交卷、导入、备份。详见 `docs/TEST_REPORT.md` 与 `docs/BLOCKERS.md`。















