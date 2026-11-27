# Paperboy Frog（青蛙送报员）— 开发执行计划（v2.0 · 全栈 TypeScript）

> **项目名称**：Paperboy Frog（青蛙送报员） ｜ **仓库名**：`paperboy-frog`  
> **技术路线**：全栈 TypeScript（Electron + React + Node.js `utilityProcess` + 内置 Chromium `printToPDF`）  
> **执行原则**：**Visual-First（视觉与演出先行）→ 端到端真实闭环 → 三支柱全面丰满 → 开源发布**  
> **当前进度**：Stage 0 – Stage 4 核心功能与测试套件已落地（含双标杆 + 扩展主题连环蛙刊、内置三性格 + 自定义 YAML、像素剧场与 Web Audio 音效、ReAct 编采引擎）；Stage 5 跨平台安装包打包待推进  
> **关联文档**：[项目文档（PROJECT_DOC.md）](./PROJECT_DOC.md) ｜ [视觉与刊物设计圣经（ART_AND_DESIGN_SPEC.md）](./ART_AND_DESIGN_SPEC.md) ｜ [技术文档（TECH_DOC.md）](./TECH_DOC.md)  
> **最后更新**：2026-11-27

---

## 1. 开发总节奏与核心策略

本项目作为一款面向 GitHub 的开源作品集与桌面治愈系小消遣，**成败的核心锚点在“视觉美术风格、待机动画生命力、像素聊天气泡微 UI、以及青蛙报纸/杂志排版质感”**。

采用**全栈 TypeScript** 后，视觉开发、刊物 TSX 排版与后台探索共享同一套语言和类型系统，整体推进极为顺滑。我们严格按以下 6 个阶段推进，每个阶段都设立**明确的视觉/工程验收门禁（Gate）**：

```mermaid
flowchart LR
    S0["Stage 0: TypeScript 工程底座与 utilityProcess 联通"] --> S1["Stage 1: Visual-First A (精细像素青蛙、待机剧场与像素气泡 UI)"]
    S0 --> S2["Stage 2: Visual-First B (固定双标杆青蛙报刊/杂志 PDF + 协议反馈)"]
    S1 --> S3["Stage 3: 端到端真实闭环 (引导气泡 + 公开双引擎 + 真实出刊领取)"]
    S2 --> S3
    S3 --> S4["Stage 4: 三支柱深度打磨 (完整生活剧场 + 双标杆精修 + 多性格 + 记忆进化)"]
    S4 --> S5["Stage 5: GitHub 开源原生打包与作品集门面"]
```

> **并行红利**：Stage 0 底座搭通后，**Stage 1（桌宠像素与待机演出/气泡 UI）** 与 **Stage 2（固定双标杆报纸/杂志 HTML→PDF 视觉样张）** 几乎无强耦合，可按节奏逐个打穿或交替推进。

---

## 2. 分阶段详细执行拆解

### Stage 0：全栈 TypeScript 工程底座与后台 Worker 联通

**目标**：完成 Electron + `electron-vite` + React + `utilityProcess` 基础工程配置，跑通三进程类型安全通信与密钥加密存储。

| 编号 | 任务项 | 负责模块 | 具体交付物 |
| :--- | :--- | :--- | :--- |
| **0.1** | 工作区依赖与构建配置 | 根目录 | 配置 `electron-vite.config.ts`、`package.json` 依赖、ESLint/Prettier 与 Vitest，统一 `@shared/*` 路径别名。 |
| **0.2** | Electron 最小桌面壳与托盘 | `src/main/` | 实现应用入口、单实例锁、系统托盘菜单（设置/退出）及预加载 `contextBridge` 桥接。 |
| **0.3** | 共享 IPC 契约与 `utilityProcess` 托管 | `src/shared/` & `src/main/workerManager.ts` & `src/worker/` | 定义强类型 RPC 与事件广播契约；主进程拉起独立 Node `utilityProcess`，跑通健康检查、崩溃重启与优雅退出回收。 |
| **0.4** | 密钥安全存储与轻量设置骨架 | `src/main/secretStore.ts` | 接入 Electron `safeStorage` 加密保存 LLM API Key / Base URL / Model，并在运行时安全同步至 Worker 内存。 |

**验收门禁（Gate 0）**：
- `pnpm dev` 一键拉起 Electron 桌面壳与独立后台 `utilityProcess`；
- 托盘显示后台引擎健康状态，退出应用后零残留子进程；
- 设置页填写的 API Key 经系统级加密存储，重启可恢复且磁盘无明文泄露。

---

### Stage 1：Visual-First 里程碑 A — 精细像素青蛙、待机剧场与像素气泡 UI

**目标**：立起项目第一张灵魂王牌——戴着复古报童帽、背着帆布报袋的精细像素小青蛙在真实桌面上活灵活现地生活，并配上浑然一体的 9-Slice 复古信纸像素聊天气泡与微 UI。

| 编号 | 任务项 | 负责模块 | 具体交付物 |
| :--- | :--- | :--- | :--- |
| **1.1** | 角色定妆与色板锁定 | `assets/sprites/default-frog/` | 确定 64×64 本体 / 96×96 动作画布的精细像素青蛙造型（复古报童帽、斜挎报袋、柔和 Hue-Shifting 描边、核心色板），经实机审阅定稿。 |
| **1.2** | 核心三段式 Sprite Sheet 制作 | `assets/sprites/default-frog/` | 产出第一梯队完整动作包：`idle_breathe`（呼吸眨眼）、`walk`/`hop`（散步小跳）、`fishing`（甩钩/等待/随机钓起彩蛋/收竿）、`nap`（打盹冒泡）、`read_paper`（翻报冒灵感星光）、`react_click`/`drag`、`hold_paper`（抱系红丝带报纸）、`deliver_gift`（递出欢呼）及 `manifest.json`。 |
| **1.3** | 透明置顶窗体与精准鼠标穿透 | `src/main/petWindow.ts` | 实现无边框透明窗体、多显示器边界感知、按像素 Alpha 与气泡矩形动态切换 `setIgnoreMouseEvents`。 |
| **1.4** | 整数倍像素 Canvas 与 HFSM 状态机 | `src/renderer/pet/` | 实现 `imageSmoothingEnabled = false` 整数倍渲染引擎 + 三段式（`enter → loop + microEvents → exit`）层次化概率状态机，支持拖拽悬空交互与冷却权重控制。 |
| **1.5** | 聊天气泡与桌面微 UI 美术体系 | `assets/ui/` & `src/renderer/bubble/` & `src/renderer/settings/` | 精雕 9-Slice 复古信纸像素聊天气泡（四向自适应尾标 + 阶梯式弹性展开 + 轻柔打字机演出 + 荷叶点点思考态）、带微型像素图标的邮票风快捷胶囊（三态按压手感）、迷你反馈小气泡、抱报浮标、以及复古手账风右键菜单/设置页与定制托盘图标。 |

**验收门禁（Gate 1 — 视觉实机验收）**：
- 在真实桌面上连续观察小青蛙待机 10 分钟：**边缘锐利无发虚、无混合像素密度、动作切换自然不跳帧、钓鱼与打盹细节足够耐看**；
- 空白区域 100% 鼠标穿透不影响正常办公软件点击，拖拽青蛙流畅且有悬空反应；
- 点击本体弹出像素聊天气泡时：**九宫格信纸边框、屏幕边角自动翻转尾标、邮票风胶囊三态按压手感、打字机语感与青蛙本体画风浑然一体**；切换至 `hold_paper` 时抱报浮标低干扰且一眼可见。

---

### Stage 2：Visual-First 里程碑 B — 固定双标杆青蛙报刊/杂志 PDF 与协议反馈联动

**目标**：立起项目第二张灵魂王牌——在接复杂抓取逻辑之前，先用精选真实文章夹具把 **《THE FROG POST 经典晨报》**（固定报纸风格）与 **《FROG ZINE 精品青蛙杂志》**（固定杂志风格）打磨到“打开就想收藏”的平面设计水准，并打通 `paperboyfrog://` 一键反馈联动。

| 编号 | 任务项 | 负责模块 | 具体交付物 |
| :--- | :--- | :--- | :--- |
| **2.1** | 开源中英文字体与出版装饰资产包 | `assets/fonts/` & `assets/themes/_shared/` | 引入开源商用免费字体（思源宋体/黑体、霞鹜文楷、Playfair Display、JetBrains Mono 等）；绘制像素青蛙发行邮戳、报头徽章、主题青蛙小插画（科技/游戏/动漫/阅读/寻宝蛙）与极克制的像素反馈微标。 |
| **2.2** | 四层解耦 TSX 静态排版骨架 | `src/shared/` & `src/worker/publisher/` | 定义强类型 `EditionPlan` Zod Schema（严格绑定 `itemUid` 与真实来源）与基于 `renderToStaticMarkup` 的模块化出版布局组件。 |
| **2.3** | 固定报纸风格：《THE FROG POST 经典晨报》 | `assets/themes/classic_newspaper/` | 复古新闻纸底色、经典双线报头、期号与像素邮戳、不对称多栏排版、头条主图、右侧晨间速览与清晰来源脚注。 |
| **2.4** | 固定杂志风格：《FROG ZINE 精品青蛙杂志》 | `assets/themes/frog_zine/` | 潮流全幅杂志封面、精细像素与杂志分镜感卡片网格、撞色标签胶囊、卷首「青蛙手记」手写便签与条目旁青蛙短评气泡。 |
| **2.5** | Electron 内置 Chromium PDF 渲染与质检 | `src/main/pdfRenderer.ts` & `fileDelivery.ts` | 隐藏沙箱 `BrowserWindow` 加载 HTML → DOM 溢出/破图/合法链接检测 → `printToPDF()` → 页数与空白页校验 → 原子落盘至 `Desktop/PaperboyFrog_Issues/`。 |
| **2.6** | `paperboyfrog://` 自定义协议一键反馈闭环 | `src/main/index.ts` & `src/worker/` | 注册 `paperboyfrog://` 协议；在 PDF 条目角落嵌入克制像素图标链接，点击后 Electron 拦截并转发 Worker，桌角小青蛙同步蹦跳/记笔记并冒出短回应气泡。 |

**验收门禁（Gate 2 — 出版视觉逐页验收）**：
- 使用开发期样张脚本（`scripts/render-sample.ts`，含长标题、无图、多图、多来源等边界数据）分别导出 **经典晨报** 与 **精品青蛙杂志** 两份真实 PDF；
- 人工逐页审阅：**纸张底色舒适、留白呼吸感恰当、零横向溢出、零丑陋跨页截断、字体清晰嵌入、外链 100% 可点击**；
- 在系统 PDF 阅读器中点击文章角落的“喜欢/少推”像素小图标，桌面小青蛙在 1 秒内做出对应动画与语言回应。

---

### Stage 3：端到端真实闭环（引导对话 + 双引擎公开探索 + 真实出刊）

**目标**：把高颜值的外壳与真正的 AI 探索大脑接通，跑通“跟青蛙聊几句 → 后台公开双引擎寻宝 → 抱回真实专属报刊存桌面 → PDF 点图标反馈”完整端到端闭环。

| 编号 | 任务项 | 负责模块 | 具体交付物 |
| :--- | :--- | :--- | :--- |
| **3.1** | 性格 A 配置与全链路语感落地 | `assets/personas/gentle_traveler.yaml` & `src/worker/persona/` | 精雕默认性格 **A（治愈系小旅人）** 的引导话术、日常回应、出发告别、反馈短句与刊物「青蛙手记」Prompt。 |
| **3.2** | 引导式对话状态机与自然语言解析 | `src/worker/dialogue/` | 实现 3–4 轮轻引导（主题 → 灵活探索时长 → 报纸/杂志形态 → 确认），支持快捷胶囊与自由文本混用；老用户一句自然语言直达确认。 |
| **3.3** | SQLite 持久化与长期记忆服务 | `src/worker/db/` & `src/worker/memory/` | 建立 8 张核心 Drizzle 表（WAL 模式），实现对话偏好自动抽取、PDF 一键反馈权重更新，以及复古手账风设置页里的记忆查看/修改/删除。 |
| **3.4** | 统一 LLM 适配层与双引擎公开连接器 | `src/worker/llm/` & `src/worker/connectors/` | 实现 OpenAI 兼容协议 + 原生 Search Grounding 适配；落地首批直连公开连接器：**GitHub、Hacker News、RSS/Atom（`rss-parser`）、Steam、Bangumi、arXiv、Reddit、网页正文提取（`@mozilla/readability` + `linkedom`）** + `llmWebSearch.ts`（带真实 HTTP URL 存活校验与严格 `evidenceLevel` 分级）。 |
| **3.5** | 自主探索调度、内容池去重与 AI 主编 | `src/worker/explorer/` & `src/worker/scheduler/` | 实现灵活时间窗调度、单次 Token/请求预算熔断、URL 与语义去重、分层模型初筛+鉴赏打分、生成强校验 `EditionPlan`。 |
| **3.6** | 全链路联调与交付体验打通 | 全栈 | 串联进程事件流：`task.progress` → `edition.ready_to_render` → 主进程静默渲染 → `edition.ready_to_claim` → 青蛙切换抱报状态 → 点击领取播放递出动画并落盘桌面。 |

**验收门禁（Gate 3 — MVP 端到端完整验收）**：
- 真实配置 API Key 后，与性格 A 小青蛙完成一轮引导对话（如“帮我逛 10 分钟独立游戏和近期有趣开源项目，出一份青蛙杂志”）；
- Worker 在不阻塞桌宠 60fps 动画的前提下完成多源公开检索、链接核验与内容池入库；
- 产出的 PDF **100% 来源真实可点击、无基于标题脑补的虚假总结、含贴合当期内容的青蛙手记**；点击青蛙领取落盘后，在 PDF 中点反馈图标可成功触发青蛙联动回应并写入记忆。

---

### Stage 4：三支柱深度打磨与丰富度拉满

**目标**：把作品集质感推到天花板，让长期陪伴与每次翻阅都充满新鲜感。

| 编号 | 任务项 | 核心内容 |
| :--- | :--- | :--- |
| **4.1** | 第二梯队生活剧场与情境彩蛋 | 扩充喝热茶（冒热气）、玩掌机、浇小三叶草、追萤火虫摔跤、深夜点小油灯、特殊日期配饰彩蛋，结合昼夜系数动态轮转。 |
| **4.2** | 双标杆版式精修与风格拓展插槽 | 深度打磨固定版式的**经典晨报**与**精品青蛙杂志**（补齐丰富主题青蛙像素插画库与复杂长短文压力测试）；同时规范好主题注册表插槽，为后续“根据检索内容智能定制风格”拓展选项留好扩展点。 |
| **4.3** | 多性格预设与自定义性格系统 | 内置 **B（毒舌拾荒老编）** 与 **C（复古日系报童）** 性格包，开放手账风设置页切换与用户自定义 YAML 性格配置。 |
| **4.4** | 内容深度进化与异常鲁棒性 | 完善跨平台实体聚合（同作品多源合并成深度专题）、休眠/关机开机补检索机制、连续 3–5 组模拟画像盲评调优内容品味。 |
| **4.5** | 治愈系像素音效与随机拟声语音 | 新增 `assets/audio/` 短音效包与基于 Web Audio API 的轻量 `SoundManager`：覆盖活动拟音（钓鱼入水、翻报沙沙声、落地轻响）、交互微音效（气泡弹出、胶囊按压、递报邮铃、PDF 反馈联动）及低频随机“呱呱”拟声（带 Pitch Jitter 防重复）；配套一键静音、分场景开关与夜间免打扰冷却。 |

---

### Stage 5：GitHub 开源打磨与跨平台发布

**目标**：以高星开源项目的专业度对外发布 **Paperboy Frog**。

| 编号 | 任务项 | 核心内容 |
| :--- | :--- | :--- |
| **5.1** | 原生跨平台一键安装包 | 配置 `electron-builder`，直接构建干净的 macOS（`.dmg`）与 Windows（`.exe`）单包安装器（零外部运行时依赖）并实机测试。 |
| **5.2** | 插件与社区扩展文档 | 编写清晰的 `CONTRIBUTING.md` 及 4 份扩展指南：如何新增数据源 Connector（含封闭平台实验扩展目录规范）、如何新增性格包、如何编写新杂志主题、如何制作青蛙像素皮肤包。 |
| **5.3** | 作品集级开源门面 | 制作高传播力中英双语 README：嵌入实机高清 GIF（青蛙钓鱼 + 像素气泡引导 + 抱报领取 + PDF 点图标联动青蛙）以及固定双标杆的高清报纸/杂志页面预览图。 |

---

## 3. 美术与排版落地实操建议（防卡壳策略）

1. **像素资产采用“单帧定标 → 模块拆件 → 渐进加帧”工作流**：
   - 先死磕 **1 张完美的基础立绘**，锁死比例、色板与报童帽细节；
   - 将“青蛙身体”“报童帽”“报袋”“钓竿/报纸道具”分图层绘制，微动帧只需微调 2–4 个像素位移即可极为自然，大幅降低纯重绘成本。
2. **排版调优坚持“真内容长度压测”**：
   - 同时测试“极短 1 行标题”“超长 40 字标题”“无配图条目”“纯英文技术标题”四种边界情况，确保固定双标杆在任何真实数据下都体面优雅。
3. **每完成一个 Stage 立刻归档视觉快照**：
   - 在 `docs/showcase/` 留存每个阶段的桌面录屏与 PDF 样张，既是质量回归基准，也是最终 GitHub README 的绝佳素材。
