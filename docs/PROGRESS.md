# 项目进度（PROGRESS）

> 本文件在每次会话结束前更新。新会话先读本文件、`docs/BLOCKERS.md` 与 Git 状态。

更新：2026-12-07

## 当前阶段

「核心单机学习闭环」已完成并通过本机自动化验证；已完成「儿童端 / 成人端双模式」定位重构；进入「微信开发者工具编译 + 真机验证」与剩余专项能力补齐阶段。

## 已完成

| 项目 | 证据 |
|---|---|
| 双模式定位：儿童端（幼儿园/小学/初中）与成人端（成人模式） | `config/stages.ts`、`config/subjects.ts`、`docs/plan_adult_mode.md` |
| 成人端深色控制台：无默认题目、随机刷题、出题/题包/错题/导入/报告/备份 | `pages/home`、`pages/specialty`、`pages/banks`、`pages/review` |
| 成人出题工坊：自然语言要求 → 固定 DPQB 3.0 提示词 → 复制/导入 | `pages/specialty`、`services/prompt-service.ts` |
| 成人档案与家长门禁豁免 | `packages/profile/pages/edit`、`services/parent-guard.ts` |
| 原生 TypeScript 工程、miniprogramRoot、分包、主题、深色 | `project.config.json`、`miniprogram/app.*`、`theme.json` |
| 纯 TS 领域模型与引擎（批改/状态机/答案隔离/生成/组卷/复习/掌握度/报告/提示词/导入） | `miniprogram/core`、`miniprogram/engines` |
| 存储层（KV 索引 + 文件分片 + 内容寻址资源）与仓库 | `miniprogram/infrastructure`、`miniprogram/data/store.ts` |
| 五栏页面 + 8 个分包共 17 页 | `miniprogram/pages`、`miniprogram/packages` |
| UI 设计系统重构（蓝紫渐变、卡片层级、按钮/筛选/表单/答题选项、空状态） | `miniprogram/app.wxss`、各页面 WXSS |
| iPad / PC 响应式：px 基准、600/900/1280px 断点、限宽居中、多栏布局、`resizable` | `scripts/convert-rpx-to-px.mjs`、`app.wxss` 媒体查询、`app.json` |
| 底部 tabBar 自绘图标与选中态 | `miniprogram/images/tabbar/*`、`scripts/generate-tabbar-icons.mjs` |
| 答题闭环：配置→答题→自动保存→最终交卷→结果解析→重练 | `packages/practice/*`、`tests/services.test.ts` |
| 内置 5 套原创题库（37 题），首次启动安装 | `data/builtin.ts`、`tests/builtin.test.ts` |
| DPQB 3.0 校验/导入/去重/Base64 资源/文本与 JSONL | `engines/import/*`、`fixtures/*`、`tests/dpqb.test.ts`、`tests/fixtures.test.ts` |
| AI 回复宽松 JSON 识别与修复（说明文字、代码块、脏格式、外层解包、中文字段） | `engines/import/json-extract.ts`、`tests/loose-json.test.ts` |
| AI 工坊 17 类提示词与本地任务记录 | `packages/ai`、`services/prompt-service.ts` |
| 自定义考试场景（考公/考博/职业考试）与提示词导出 `.txt` | `pages/ai`、`services/prompt-service.ts`、`services/prompt-export.ts` |
| 交互细节：骨架屏、首页周轨迹/建议、自动保存状态、结果/导入筛选 | `app.wxss`、`pages/home`、`packages/practice`、`packages/importer` |
| 统一线性图标系统与浅色页头、卡片圆角/阴影精修 | `miniprogram/images/icons/*`、`scripts/generate-app-icons.mjs`、各页 WXML/WXSS |
| 错题、到期复习、掌握度、报告 | `pages/review`、`packages/report`、`services/*` |
| 家长 PIN、门禁、人工批改、档案教材、备份恢复、数据清除 | `packages/parent`、`packages/profile`、`services/pin|parent-guard|manual-grading|backup-service` |
| 使用引导 | `packages/onboarding` |
| 协议 Schema、样例、提示词模板、通用范围数据 | `schemas/`、`fixtures/`、`prompt-templates/`、`curriculum-data/` |
| 交付文档 | `README.md`、`docs/*` |

## 本机验证结果

```
npm run typecheck   → 通过（无输出）
npm run test        → 13 个测试文件，166 项全部通过
npm run check:project → 17 页、WXML/JSON/组件/事件/图标检查通过；主包源码估算 610.1 KB
```

详见 `docs/TEST_REPORT.md`。

## 下一步（按优先级）

1. **成人模式真机验证**：新建成人档案 → 写要求生成提示词 → 复制到外部 AI → 粘贴导入 → 随机刷题 → 交卷 → 错题本 → 报告；确认儿童端不受影响。
2. **微信开发者工具编译**：确认 `useCompilerPlugins: ["typescript"]`、`miniprogramRoot`、`theme.json` 生效；修复工具特有报错（如 WXML 表达式、Canvas 2D、`showModal editable` 基础库差异）。
3. **真机 E2E**：首次体验 → 10 题 → 交卷 → 解析 → 错题 → 复习 → 报告；导入 → 预览 → 提交 → 练习；主观题 → 家长批改 → 报告重算；备份 → 新设备恢复。
4. **修复真机问题**：音频播放、文件选择、`wx.shareFileMessage`、深色模式、字体缩放、低内存。
5. **补齐高价值缺口**：成人题包管理（重命名/合并/删除确认）、图片试卷三模式、打印/PDF、题库题目编辑、疑似重复提示、计划模板 UI。
6. **性能与包体实测**：在开发者工具/真机记录首页可交互、切题、选项响应、包体与用户文件容量。
7. **合规与发布**：教育类目、隐私政策、AppID 替换。

## 恢复方式

```bash
cd E:\WeChatProjects\studymate
npm install
npm run check
```

若要从头核对页面：`npm run check:project`。若只需验证协议样例：`npm run fixtures:validate`。

## 当前未完成/未验证

- 微信开发者工具编译与真机运行（本机无工具环境）
- 图片试卷/手写、打印、TTS/录音、OCR、ZIP 导入、题库编辑器
- 真实教材目录核验与地区开设年级配置
- 搜索获客、真机性能与兼容矩阵

完整清单见 `docs/BLOCKERS.md`。















