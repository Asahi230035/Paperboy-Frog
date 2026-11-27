# Paperboy Frog（青蛙送报员）— 技术架构与实现文档（v2.0 · 全栈 TypeScript）

> **项目名称**：Paperboy Frog（青蛙送报员） ｜ **仓库名**：`paperboy-frog`  
> **文档状态**：已切换并锁定**全栈 TypeScript（Electron + React + Node.js `utilityProcess`）**架构  
> **关联文档**：[项目与产品设计文档（PROJECT_DOC.md）](./PROJECT_DOC.md) ｜ [视觉美术、待机动画与刊物设计圣经（ART_AND_DESIGN_SPEC.md）](./ART_AND_DESIGN_SPEC.md) ｜ [开发执行计划（EXECUTION_PLAN.md）](./EXECUTION_PLAN.md)  
> **最后更新**：2026-11-27

---

## 1. 技术选型总览

本项目采用 **全栈 TypeScript** 本地优先架构：**Electron 主进程 + React 渲染进程（桌宠与像素 UI）+ Electron `utilityProcess` 独立 Node 后台引擎 + 内置 Chromium `printToPDF` 渲染**。

| 层级 | 核心技术栈 | 选型理由 |
| :--- | :--- | :--- |
| **桌面壳与窗口层** | Electron + TypeScript + `electron-vite` + React | 跨平台（macOS / Windows）透明无边框窗体与精准鼠标穿透最成熟；原生单包分发零外部运行时依赖；**直接复用内置 Chromium `webContents.printToPDF()`**。 |
| **像素动画表现层** | HTML5 Canvas 2D + 层次化概率状态机（HFSM） | `imageSmoothingEnabled = false` 整数倍高清渲染，极低开销，支持逐像素 Alpha 命中测试以实现精准穿透。 |
| **后台 AI 与探索引擎** | Electron `utilityProcess`（独立 Node.js 进程）+ TypeScript + Zod | 与渲染进程完全进程隔离（不阻塞桌宠 60fps 动画），通过内置 `MessagePort` 类型安全通信，**零端口冲突、零孤儿进程、零多语言打包负担**。 |
| **模型接入层** | 官方 SDK（`openai` / `@google/genai` / `@anthropic-ai/sdk` 或 Vercel AI SDK）+ Zod | 统一兼容 OpenAI 协议与原生 Search Grounding 联网搜索，IDE 全链路端到端类型校验。 |
| **公开采集与正文提取** | 原生 `fetch` / `undici` + `rss-parser` + `@mozilla/readability` + `linkedom` | 高并发异步抓取，Firefox 阅读模式同款正文提取质量极高。 |
| **本地持久化** | SQLite 3（WAL 模式）+ Node.js 内置 `node:sqlite` + Drizzle ORM | 同步高性能本地单文件数据库，零原生 C++ 编译依赖与 ABI 冲突，承载用户画像、长期记忆、持续内容池与交付队列。 |
| **出版排版与渲染** | React/TSX 静态渲染（`renderToStaticMarkup`）+ 独立 `theme.css` → Electron 隐藏 `BrowserWindow.printToPDF()` | 与前端共享 TypeScript 类型与设计 Token，完整支持现代 CSS（Grid / 多栏 / `@page` / 开源字体 / 可点击超链接）。 |
| **安全与密钥** | Electron `safeStorage`（OS Keychain / DPAPI）+ `contextBridge` | API Key 操作系统级加密存储，不落明文文件；主进程与渲染进程严格隔离。 |

---

## 2. 系统总体架构与目录结构

### 2.1 三进程隔离架构图

```mermaid
flowchart TB
    subgraph Renderer["Electron 渲染进程 (React + Canvas, 60fps)"]
        PixelCanvas["像素渲染引擎 (Sprite Sheet + 整数倍缩放 + Alpha 穿透)"]
        PetFSM["三段式待机演出状态机 (enter / loop / micro / exit)"]
        BubbleUI["9-Slice 复古信纸引导气泡 + 邮票风快捷胶囊"]
        SettingsUI["复古手账风设置与长期记忆面板"]
    end

    subgraph Main["Electron 主进程 (系统桥梁与安全沙箱)"]
        WinMgr["透明置顶桌宠窗 / 多屏边界 / 托盘菜单"]
        ProtoMgr["paperboyfrog:// 自定义协议拦截与分发"]
        SecretStore["safeStorage 密钥加密管理"]
        PdfWorker["隐藏沙箱 BrowserWindow (printToPDF + DOM 质检)"]
        FileWriter["原子文件写入器 (Desktop 交付)"]
        WorkerHost["utilityProcess 后台引擎托管"]
    end

    subgraph Worker["Node.js 后台引擎 (Electron utilityProcess)"]
        PersonaMgr["性格加载器 (assets/personas/*.yaml)"]
        DialogueMgr["引导式对话状态机与意图解析 (Zod)"]
        MemorySvc["长期画像、偏好与反馈权重服务"]
        Scheduler["灵活时间窗调度器 (含休眠开机补偿)"]
        Explorer["自主探索 Agent (规划 / 预算熔断 / 去重聚类 / 鉴赏)"]
        ConnReg["双引擎检索层 (公开 Connector 插件 + LLM 联网搜索)"]
        Editorial["AI 主编策展 + TSX/CSS 自包含 HTML 组装"]
        DB["SQLite (node:sqlite + Drizzle, WAL 模式)"]
    end

    Renderer <-->|"Typed IPC (contextBridge)"| Main
    Main <-->|"MessagePort RPC + 事件流"| Worker
    WorkerHost --> Worker
    Editorial -->|"成品 HTML + 校验清单"| PdfWorker
    PdfWorker -->|"PDF Buffer + 质检通过"| FileWriter
    ProtoMgr -->|"一键反馈事件"| Worker
    ProtoMgr -->|"联动青蛙动画与迷你气泡"| Renderer
    DialogueMgr <--> PersonaMgr
    DialogueMgr <--> MemorySvc
    DialogueMgr --> Scheduler
    Scheduler --> Explorer
    Explorer <--> ConnReg
    Explorer <--> DB
    MemorySvc <--> DB
    Editorial <--> DB
    Editorial <--> PersonaMgr
```

### 2.2 统一 TypeScript 工作区结构

```text
paperboy-frog/
├── package.json                      # 根级工程配置（pnpm + electron-vite + vitest）
├── tsconfig.json                     # 严格 TypeScript 配置与 @shared/* 路径别名
├── src/
│   ├── shared/                       # 全项目单一真相源：TypeScript 类型、Zod Schema、IPC 通道与 LLM 预设
│   ├── main/                         # Electron 主进程
│   │   ├── index.ts                  # 应用入口、单实例锁、paperboyfrog:// 协议注册
│   │   ├── petWindow.ts              # 透明置顶窗体、多屏边界、动态鼠标穿透
│   │   ├── petBounds.ts              # 多显示器坐标约束与气泡弹出方向计算
│   │   ├── tray.ts                   # 系统托盘菜单与状态同步
│   │   ├── assetProtocol.ts          # paperboy-asset:// 本地安全静态资源协议
│   │   ├── imageBridge.ts            # 基于 nativeImage 的图片缩放与比例探测桥接
│   │   ├── workerManager.ts          # utilityProcess 后台引擎拉起、心跳、重启与回收
│   │   ├── pdfRenderer.ts            # 隐藏 BrowserWindow 渲染 HTML -> PDF 与 DOM 质检
│   │   ├── fileDelivery.ts           # 原子写入桌面目录与规范命名
│   │   ├── secretStore.ts            # Electron safeStorage 密钥封装
│   │   ├── settingsStore.ts          # 本地设置持久化
│   │   ├── paths.ts                  # 应用数据、资产与交付路径解析
│   │   └── ipcHandlers.ts            # 类型安全 IPC 路由注册
│   ├── preload/
│   │   └── index.ts                  # 严格受控的 contextBridge API
│   ├── worker/                       # 独立 Node.js 后台引擎（utilityProcess）
│   │   ├── index.ts                  # MessagePort 入口与进程生命周期处理
│   │   ├── runtime.ts                # 核心 RPC 分发器与任务/反馈/出版编排
│   │   ├── agent/                    # 轻量化 ReAct 闲聊与两段式编报蓝图 Agent（chatAgent / editorialAgent）
│   │   ├── db/                       # node:sqlite 连接、Drizzle Schema 与初始化 DDL
│   │   ├── llm/                      # 统一 LLM Client 与协议辅助层（OpenAI 兼容 / Gemini / Anthropic + 联网搜索）
│   │   ├── persona/                  # YAML 性格加载、自定义性格保存与 Prompt 渲染器
│   │   ├── dialogue/                 # 引导式会话状态机、意图识别、TaskSpec 提取
│   │   ├── memory/                   # 画像抽取、偏好更新、反馈权重与记忆管理
│   │   ├── media/                    # 外部配图拉取、比例路由与安全校验
│   │   ├── connectors/               # 插件化公开数据源层
│   │   │   ├── base.ts               # BaseConnector 抽象协议与 ContentItem Schema
│   │   │   ├── registry.ts           # 连接器自动发现与动态路由
│   │   │   ├── github.ts             # GitHub 公开 API / Trending
│   │   │   ├── hackernews.ts         # HN Firebase / Algolia API
│   │   │   ├── rss.ts                # 通用 RSS / Atom（rss-parser）
│   │   │   ├── steam.ts              # Steam 公开商店与新闻
│   │   │   ├── bangumi.ts            # Bangumi 公开 API
│   │   │   ├── arxiv.ts              # arXiv 公开 API
│   │   │   ├── reddit.ts             # Reddit 公开 JSON / RSS
│   │   │   ├── webSearchRss.ts       # 开放搜索 RSS 聚合连接器
│   │   │   ├── webExtractor.ts       # 公开网页正文提取（@mozilla/readability + linkedom）
│   │   │   ├── llmWebSearch.ts       # 大模型原生 Search Grounding / 可选搜索 API
│   │   │   └── experimental/         # 预留：后续难接入封闭平台实验插件目录
│   │   ├── explorer/                 # 自主探索 Agent、预算熔断、去重聚类、鉴赏打分与编采管线
│   │   ├── scheduler/                # 灵活时间窗调度、休眠开机补偿
│   │   └── publisher/                # AI 主编策展、权重分页、EditionPlan 校验、React/TSX HTML 组装
│   └── renderer/                     # Electron 渲染进程（React + Canvas）
│       ├── audio/                    # Web Audio 复古像素音效合成器与自定义音频覆写
│       ├── pet/                      # PixelCanvas、SpriteLoader、HFSM 状态机、PixelTheater、Alpha 穿透命中
│       ├── bubble/                   # 9-Slice 复古信纸像素气泡、邮票风快捷胶囊、迷你反馈气泡、悬停手账菜单
│       ├── settings/                 # 复古手账风设置主壳 + 5 个独立 Tab 子组件（tabs/）
│       └── services/                 # 渲染进程类型安全 IPC 客户端
├── assets/                           # 独立可扩展资产目录
│   ├── audio/                        # 可选自定义短音效覆写目录（.wav / .ogg）
│   ├── sprites/default-frog/         # 96×96 精细像素 Sprite Sheet + manifest.json + palette.json
│   ├── ui/                           # 9-Slice 像素气泡边框、立绘、托盘与微图标资产
│   ├── fonts/                        # 预留本地字体目录
│   ├── personas/                     # 内置三套性格包 YAML（gentle_traveler / snarky_editor / retro_paperboy）
│   └── themes/                       # 出版视觉主题包
│       ├── _shared/                  # 共享 A4 打印基础 CSS（print_base.css）、模块化版面 CSS、报头徽章与主题插画
│       ├── classic_newspaper/        # 报纸标杆：经典晨报（THE FROG POST）
│       ├── frog_zine/                # 杂志标杆：青蛙画报（FROG ZINE）
│       └── extensions/
│           └── anime_zine/           # 扩展主题：连环蛙刊（FROG! 蛙刊）
├── tests/                            # Vitest 单元、契约与端到端闭环测试
├── docs/                             # 产品、视觉、技术、执行文档及 showcase/ 样刊 PDF
└── scripts/                          # 开发期排版样张渲染脚本（render-sample.ts）
```

---

## 3. 进程通信与核心契约协议

### 3.1 `utilityProcess` 生命周期管理

1. Electron 主进程启动时，通过 `utilityProcess.fork(workerEntryPath, [], { env: { APP_DATA_DIR, ASSETS_DIR } })` 拉起后台引擎，无需监听任何本机 TCP 端口。
2. 主进程与 Worker 通过强类型 **RPC 请求/响应 + 事件广播协议**（全部定义在 `src/shared/ipc.ts`）通信；解密后的 API Key 仅经私有进程通道同步至 Worker 内存，永不明文落盘。
3. Worker 意外退出时，主进程记录崩溃日志并执行指数退避重启（最多 3 次）；应用退出时发送 `worker:shutdown` 优雅提交 SQLite 事务后自动销毁，天然杜绝孤儿进程。

### 3.2 核心类型安全 RPC / 事件契约（`src/shared/ipc.ts`）

| 通道 / 事件 | 方向 | 用途 |
| :--- | :--- | :--- |
| `engine:health` | Renderer → Main → Worker | 查询引擎就绪状态、当前性格、已启用连接器数量 |
| `chat:turn` | Renderer → Main → Worker | 发送引导步骤选择或自由文本，返回青蛙回复、下一组快捷胶囊、可选确认卡 |
| `task:list` / `task:create` | Renderer → Main → Worker | 查询或创建探索任务（主题、灵活时间窗、报纸/杂志形态） |
| `edition:pending` | Renderer → Main → Worker | 获取待领取刊物队列 |
| `edition:claim` | Renderer → Main → Worker | 触发原子落盘桌面并更新领取状态，播放青蛙递出动画 |
| `feedback:submit` | Main (`paperboyfrog://`) / Renderer → Worker | 记录条目正负反馈、更新画像权重，返回青蛙短回应与联动动作 |
| `memory:list` / `memory:update` / `memory:delete` | Renderer → Main → Worker | 长期画像与偏好记忆的透明查看、编辑与删除 |
| `event:push` | Worker → Main → Renderer | 实时事件流：`task.progress`、`edition.ready_to_render`、`edition.ready_to_claim`、`pet.react` |

---

## 4. Electron 桌面端核心实现设计

### 4.1 透明窗体与动态鼠标穿透

- **窗体配置**：`transparent: true`、`frame: false`、`alwaysOnTop: true`、`hasShadow: false`、`resizable: false`、`skipTaskbar: true`（macOS 可选 `visibleOnAllWorkspaces`）。
- **精准点击穿透**：
  - 桌宠窗口预留足够画布容纳青蛙本体 + 四向自适应展开的引导聊天气泡；
  - 渲染进程监听 `mousemove`，检测指针是否落在“气泡 DOM 矩形”或“像素 Canvas 当前帧非透明像素（`alpha > 10`）”内；
  - 状态变化时通过 IPC 切换 `win.setIgnoreMouseEvents(ignore, { forward: true })`，保证空白区 100% 穿透不挡工作软件，本体与气泡精准响应点击与拖拽。

### 4.2 精细像素渲染与三段式动画演出状态机（HFSM）

为支撑高观赏度的待机生活小剧场（详细美术与气泡 UI 规范见 [ART_AND_DESIGN_SPEC.md](./ART_AND_DESIGN_SPEC.md)），动画引擎采用**统一扩展画布（96×96 / 128×96，统一脚底锚点）+ 三段式动作演出（`enter` → `loop` + `microEvents` → `exit`）**：

- **Sprite Manifest（`assets/sprites/default-frog/manifest.json`）规范**：
  - `cellWidth` / `cellHeight`、`pivot`（统一脚底锚点）、`defaultScale`（默认整数倍缩放 2×）；
  - `sheets` 映射 `frog_core.png`、`frog_life.png`、`frog_delivery.png`；
  - `clips` 描述每个片段的帧数、帧率、`loop`、`next`、`minDurationMs` 与随机 `microEvents`（如钓鱼钓起小鱼/漂流瓶）。
- **层次化概率状态机（HFSM）**：
  - 维护当前活动、阶段指针、最小驻留时长、各活动冷却表与昼夜权重系数；
  - 切换动作或被点击打断时，若存在 `exit` 收尾片段则平滑收尾再切入目标态；
  - 收到 `edition.ready_to_claim` 事件后平滑过渡至 `hold_paper`（抱报待领），领取时播放 `deliver_gift` 后恢复日常轮转。
- **轻量像素音频引擎（`src/renderer/audio/soundManager.ts`）**：
  - 在渲染进程基于浏览器原生 **Web Audio API** 实现实时复古像素音效合成器（零外部二进制依赖），同时支持在 `assets/audio/` 放入同名 `.ogg`/`.wav` 文件覆写；在 HFSM 动作关键帧、气泡交互与低频随机定时器处触发，支持微幅随机音高偏移（Pitch Jitter）、全局冷却限流、分轨开关（交互 / 活动 / 随机拟声）、夜间免打扰与一键静音。

### 4.3 内置 Chromium PDF 渲染与自动化质检

当 Worker 组装完某期自包含 HTML 后，通过事件交由主进程 `pdfRenderer.ts` 渲染：

1. 创建不可见的离屏沙箱窗口：`new BrowserWindow({ show: false, width: 794, height: 1123, webPreferences: { sandbox: true, javascript: false } })`（纯静态排版关闭脚本执行，彻底防 XSS）。
2. 加载自包含 HTML（内联主题 CSS、本地开源字体、经校验的图片资源或 Data URI），等待 `did-finish-load` 与 `document.fonts.ready`。
3. **渲染前 DOM 质检**：检测横向溢出（`scrollWidth > clientWidth`）、破损图片（`naturalWidth === 0` 时自动隐藏或降级为像素装饰图）、以及所有外部来源链接具备合法 `http(s)://` 或白名单 `paperboyfrog://` 协议。
4. 调用 `webContents.printToPDF({ printBackground: true, preferCSSPageSize: true, margins: { top: 0, bottom: 0, left: 0, right: 0 } })` 生成 PDF Buffer（页边距完全由 CSS `@page` 精细控制）。
5. **渲染后 PDF 校验**：校验非空、页数合理、无异常尾页空白页。
6. **原子落盘**：写入临时文件 `.tmp` 并 `fsync`，随后 `fs.rename` 原子替换至桌面目标目录（如 `Desktop/PaperboyFrog_Issues/`），杜绝半截损坏文件。

### 4.4 自定义本地协议（`paperboyfrog://`）一键反馈闭环

1. **协议注册**：主进程启动调用 `app.setAsDefaultProtocolClient('paperboyfrog')`；macOS 通过 `app.on('open-url')` 捕获，Windows 通过单实例锁 `app.on('second-instance')` 解析深链。
2. **协议格式**：`paperboyfrog://feedback?edition={editionId}&item={itemUid}&vote={up|down}`。
3. **联动闭环**：主进程经 Zod 严格校验协议参数白名单 → 转发给 Worker 写入反馈并微调画像权重 → Worker 按当前 Persona 生成一句简短俏皮回应 → 主进程通知渲染进程，**桌角小青蛙立刻播放对应动作（开心蹦跳 / 掏小本本划掉）并弹出 3 秒迷你像素回应气泡**。

---

## 5. 后台 Node.js 引擎（`src/worker`）核心设计

### 5.1 可配置性格系统（`assets/personas/*.yaml`）

- 启动时通过 `yaml` + Zod Schema 加载内置性格包（`gentle_traveler` 治愈系小旅人、`snarky_editor` 毒舌拾荒老编、`retro_paperboy` 复古日系报童）及用户本地自定义 YAML 性格包；
- 性格配置统一注入**引导对话气泡**、**反馈迷你气泡**与**刊物卷首「青蛙手记」**生成层，确保全链路鲜明一致的角色口吻。

### 5.2 引导式对话状态机与意图解析

- **状态流转**：`IDLE` → `GUIDING_TOPIC` → `GUIDING_FORMAT` → `GUIDING_COUNT` → `CONFIRMING` → `ACTIVE`（3 步直达，去除空洞的时长等待环节）。
- **单轮结构化槽位提取**：
  - `extractedSlots`: `{ topics: string[], issueType?: 'newspaper' | 'magazine' | 'auto', preferredThemeId?: EditorialThemeId, maxItems?: number (1–20), language?: 'zh' | 'en', recurrence?: string }`
  - 自动判断尚缺槽位；老用户一句自然语言若已说全（如“AI Agent 青蛙画报 6 条”），跳过中间步骤直达确认；
  - `quickReplies`: 动态提供 3–4 枚带图标标识的邮票风快捷胶囊。

### 5.3 双引擎公开数据源架构与插件协议

```ts
export type EvidenceLevel = 'full_content' | 'snippet' | 'metadata_only';

export interface ContentItem {
  uid: string;                    // 规范化 URL 哈希
  sourcePlatform: string;         // github / hn / steam / bangumi / rss / web_search ...
  title: string;
  author?: string;
  canonicalUrl: string;
  publishedAt?: string;           // ISO-8601
  fetchedAt: string;
  evidenceLevel: EvidenceLevel;   // 严格证据分级，禁止凭 metadata_only 脑补深度总结
  rawText?: string;               // 经真实抓取的证据正文/摘要
  mediaUrls: string[];
  tags: string[];
  isEvergreen: boolean;           // 时效资讯（报纸）vs 长效精选（杂志）
}

export interface BaseConnector {
  readonly id: string;
  readonly supportedDomains: string[];
  readonly requiresApiKey: boolean;
  explore(query: ExploreQuery, budget: number): Promise<ContentItem[]>;
}
```

- **引擎 1（公开直连连接器）**：基于 Node 原生 `fetch`（带并发信号量、超时、重试与 ETag 缓存），抓取网页后用 `@mozilla/readability` + `linkedom` 提取干净正文，将 `evidenceLevel` 升级为 `full_content`。
- **引擎 2（大模型原生联网搜索 `llmWebSearch.ts`）**：
  - 优先调用用户配置模型自带的 Search Grounding 工具（Gemini Google Search / OpenAI `web_search` / Anthropic Web Search 等），并可选扩展 Tavily / Brave / Serper API；
  - **强核验机制**：对搜索返回的每条 URL 强制执行一次真实 HTTP 探测，剔除死链与幻觉链接并确定真实 `evidenceLevel`。
- **实验性扩展位（`src/worker/connectors/experimental/`）**：遵循同一 `BaseConnector` 接口，默认不启用，预留给后续专项研究 B站 / 抖音 / 快手 / 小红书等封闭平台。

### 5.4 自主探索、持续内容池与预算熔断

```mermaid
flowchart LR
    Plan["1. 探索规划 (画像 + 近期需求 + 动态源预算)"] --> Fetch["2. 并发多源轻探索 (公开 Connector + LLM 联网)"]
    Fetch --> Verify["3. 链接核验 + Readability 正文提取 + 证据分级"]
    Verify --> Dedup["4. URL 规范化 + 语义/实体聚合去重"]
    Dedup --> Pool["5. 写入持续内容池 (SQLite)"]
    Pool --> Judge["6. 规则初筛 + LLM 鉴赏打分 (相关/新颖/质量)"]
    Judge -->|"覆盖不足且预算未尽"| Plan
    Judge -->|"达到出刊阈值或时间窗到期"| Curate["7. 主编策展 -> EditionPlan"]
```

- **预算熔断**：每个任务硬性限制 `maxSearchRounds`、`maxLlmTokens`、`maxHttpRequests`；支持分层模型配置（快模型初筛 + 强模型策展）。
- **休眠补偿**：本地休眠错过任务触发点时，唤醒后由调度器自动执行增量补检索并出刊，不丢任务。

### 5.5 出版编排四层解耦设计

1. **内容层**：从持续内容池筛选已核验的 `ContentItem[]`。
2. **编辑层**：AI 主编输出经 Zod 严格校验的 `EditionPlan`（含期号、主副标题、`frogEditorNote`、`sections[]`），每条内容程序级强绑定原 `itemUid`，杜绝篡改来源或捏造条目。
3. **布局层**：使用 React/TSX 静态渲染（`react-dom/server` `renderToStaticMarkup`）把 `EditionPlan` 渲染为模块化版面组件（封面、报头、多栏网格、图文卡片、来源脚注与 `paperboyfrog://` 反馈微标），自带 XSS 自动转义与编译期类型检查。
4. **主题层**：挂载独立 `theme.css`（纸张肌理底色、排版字号阶梯、随应用打包的开源字体、`@page` 分页与 `break-inside: avoid` 孤行控制）与主题像素青蛙邮戳/插画，组装成自包含 HTML 交给主进程 `printToPDF()`。
   - **内置双标杆主题**：报纸 → `classic_newspaper`（经典晨报 *THE FROG POST*），杂志 → `frog_zine`（青蛙画报 *FROG ZINE*）；
   - **可扩展主题插槽**：通过 `themeRegistry.tsx` 与 `assets/themes/extensions/` 目录支持垂类扩展，已内置 `anime_zine`（连环蛙刊 *FROG! 蛙刊*）。

---

## 6. SQLite 核心数据模型（Drizzle Schema）

数据存储于 OS 标准应用数据目录（如 macOS `~/Library/Application Support/paperboy-frog/data.db`），开启 `PRAGMA journal_mode = WAL;` 与外键约束：

| 表名 | 核心字段 | 说明 |
| :--- | :--- | :--- |
| `user_profile` | `id`, `persona_id`, `delivery_dir`, `auto_open_pdf`, `updated_at` | 全局产品与交互偏好（不含明文 API Key） |
| `memory_items` | `id`, `category` (`long_term`/`goal`/`tracking`/`negative`/`aesthetic`), `content`, `confidence`, `source_ref`, `created_at`, `deleted_at` | 可查看、编辑、删除的结构化长期记忆 |
| `explore_tasks` | `id`, `topic_summary`, `spec_json`, `duration_minutes`, `recurrence`, `status`, `token_budget`, `tokens_used`, `scheduled_due_at`, `created_at` | 引导对话或快捷指令创建的探索任务 |
| `content_items` | `uid` (PK), `source_platform`, `title`, `author`, `canonical_url`, `published_at`, `evidence_level`, `raw_text`, `cluster_key`, `is_evergreen`, `quality_score`, `fetched_at` | 持续内容池，支持跨平台实体聚合与跨期沉淀 |
| `editions` | `id`, `issue_no`, `task_id`, `issue_type` (`newspaper`/`magazine`), `theme_id`, `title`, `plan_json`, `html_path`, `pdf_path`, `qa_report_json`, `status`, `created_at`, `claimed_at` | 刊物全生命周期与待领取队列 |
| `edition_items` | `edition_id`, `item_uid`, `section_name`, `rank` | 已推送历史索引，用于防重复与反馈回溯 |
| `feedback_events` | `id`, `edition_id`, `item_uid`, `vote` (`up`/`down`), `source` (`protocol`/`bubble`), `created_at` | PDF 一键反馈与气泡反馈记录 |
| `source_stats` | `source_platform`, `domain`, `attempts`, `hits`, `avg_quality`, `last_error`, `updated_at` | 数据源健康度与动态探索权重依据 |

---

## 7. 隐私、安全与可靠性设计

- **最小权限**：不申请录屏、辅助功能键盘监听，也不读取浏览器历史；仅依赖用户主动气泡对话与 PDF 反馈微标。
- **密钥隔离**：API Key 由 Electron `safeStorage` 加密存储，仅在运行时通过私有进程通道注入 Worker 内存，严禁写入日志、SQLite 或版本库。
- **沙箱排版**：React 静态渲染默认转义全部第三方文本，隐藏 `BrowserWindow` 禁用 `javascript` 与 `nodeIntegration`，杜绝恶意网页内容执行本地脚本。
- **可观测性**：本地轮转日志记录探索耗时、连接器命中/失败、Token 消耗与 PDF 质检结果，方便排障与成本评估。

---

## 8. 开发工作流、测试与跨平台打包

- **一键开发**：`pnpm dev` 通过 `electron-vite` 一键热重载主进程、预加载脚本、后台 Worker 与 React 渲染进程，单语言零环境切换。
- **开发期排版样张脚本**：`scripts/render-sample.ts` 使用固定高质量 JSON 夹具反复调优固定双标杆报纸/杂志模板与边界排版（仅用于开发调试与视觉回归，不作为面向用户的假数据 Demo 模式）。
- **测试体系（Vitest）**：
  - 单元测试：Connector 解析、URL 规范化去重、证据分级校验、预算熔断、Drizzle SQLite CRUD；
  - 契约测试：引导对话状态机、`EditionPlan` Zod 校验与 TSX 静态渲染合法性、`paperboyfrog://` 协议白名单校验；
  - PDF 视觉回归：固定超长标题、无图、多来源夹具渲染 PDF 并自动断言页数与零溢出。
- **原生单包分发（Stage 5）**：使用 `electron-builder` 直接构建干净的 macOS（`.dmg`）与 Windows（`.exe` NSIS）安装包，零外部 Python/浏览器依赖，下载即运行。
