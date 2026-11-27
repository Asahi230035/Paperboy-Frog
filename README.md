<div align="center">

<img src="./assets/ui/app_icon_512.png" alt="Paperboy Frog" width="112" height="112" />

# Paperboy Frog · 青蛙送报员

**一只戴着复古报童帽的精细像素风桌面小青蛙——替你巡游公开互联网，把好内容印成报纸与画报送到桌角。**

*A local-first Hi-bit pixel desktop pet that autonomously explores the open web and delivers bespoke newspaper & pictorial magazine PDFs right to your desktop.*

[![License: MIT](https://img.shields.io/badge/License-MIT-3E6B4F.svg)](./LICENSE)
[![Electron](https://img.shields.io/badge/Electron-35-47848F.svg)](https://www.electronjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6.svg)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-19-20232A.svg)](https://react.dev/)
[![Local-First](https://img.shields.io/badge/Local--First-Zero%20Cloud%20Lock--in-B84233.svg)](#核心特性)

[快速开始](#快速开始) · [刊物样刊预览](#刊物版式与样刊预览) · [功能模块与流程](#功能模块与工作流程) · [模型配置](#模型与联网搜索配置) · [自定义扩展](#自定义扩展)

</div>

---

## 项目简介

**Paperboy Frog（青蛙送报员）** 是一款本地优先（Local-First）的跨平台桌面像素宠与个性化 AI 出版物应用：

- **不是聊天机器人套壳**：前台始终是一只低打扰、会钓鱼打盹的精细像素小青蛙；AI 退居后台担任「策划主编 + 撰稿团队」。
- **不是生硬的 RSS 摘要墙**：把信息获取变成「跟小青蛙约定选题 → 后台自主寻宝编排 → 抱回系红丝带的新刊 → 点击落盘桌面阅读 → 页角盖章反馈」的日常小仪式。
- **完全本地掌控**：支持自带任意主流大模型 API Key（或本地 Ollama / LM Studio），数据、记忆与加密密钥全部留在本机，无需注册账号。

---

## 核心特性

- **精细像素桌宠与生活小剧场（Hi-bit Pixel Art）**
  - 原创 96×96 动作画布、整数倍锐利缩放与逐像素 Alpha 精准鼠标穿透，空白区域零遮挡、不抢工作焦点。
  - 三段式状态机驱动待机演出（呼吸眨眼、沿桌边散步、桌角钓鱼钓彩蛋、抱膝打盹、翻看小报、深夜萤火虫、抱报待领与递出撒花），双击可触发摸头互动彩蛋。
  - 内置 Web Audio API 复古像素音效合成器，支持一键静音、分场景开关、夜间免打扰与外部音频覆写。
- **双模式气泡交互 + 轻量化双 Agent 协作**
  - **前台闲聊 Agent**：在 9-Slice 复古信纸气泡里支持日常闲聊、速读分享链接、读写偏好记忆，并能自然识别编报需求异步派单。
  - **后台两段式编报 Agent**：先由 3 工具 ReAct 蓝图 Agent 自主多轮检索、换词补搜、合并多源同类报道并编排模块化版面，再交由 3 篇/批容错撰稿管线深度润色与反幻觉核验，兼顾自主思考与稳定出刊。
- **三套出版级 A4 PDF 版式 + 页角一键反馈闭环**
  - 内容 / 编辑 / 布局 / 主题四层解耦，支持简体中文与英文排版；按外部配图宽高比（横/竖/方/多图）自动分栏防切头，内置 4 档防溢出压缩与严格页码一致质检。
  - 每条内容附带真实原文外链与极克制的像素反馈印章（`paperboyfrog://feedback`）：在系统 PDF 阅读器里点一下「喜欢 / 少推」，桌角小青蛙实时蹦跳回应并同步更新长期记忆。
- **内置三套性格包 + 自定义 YAML & 长期记忆手账**
  - 内置 **治愈系小旅人**、**毒舌拾荒老编**、**复古日系报童** 三套性格，支持在复古报社手账设置页在线定制或导入 `.yaml` 性格包。
  - 长期兴趣、近期目标、持续追踪与少推过滤全部明晰存储在本地 SQLite 手账中，随时可增删改；API 密钥经系统原生密钥库加密保存，磁盘零明文。

---

## 功能模块与工作流程

```mermaid
flowchart LR
    A["1. 桌面小青蛙交互<br/>(引导编报 / 闲聊派单)"] --> B["2. 蓝图策划 Agent<br/>(多源探索 / 换词补搜 / 多源整合)"]
    B --> C["3. 稳态撰稿与配图<br/>(分批 LLM 润色 / 终审核验 / 防盗链配图)"]
    C --> D["4. 本地印刷与质检<br/>(TSX 排版 / 4 档防溢出 / A4 PDF)"]
    D --> E["5. 抱报领取与反馈<br/>(点击落盘桌面 / PDF 印章回写记忆)"]
    E -.->|"偏好进化"| B
```

---

## 刊物版式与样刊预览

项目内置三套出版风格，仓库 [`docs/showcase/`](./docs/showcase/) 中保留了本地印刷机生成的真实 A4 样刊 PDF，可直接点击预览：

| 版式名称 | 刊名标识 | 适用场景与视觉风格 | 真实样刊预览 |
| :--- | :--- | :--- | :--- |
| **经典晨报** | *THE FROG POST* | 科技快讯、开源动态与增量速览；复古新闻纸底色、双线报头与多栏排版 | [THE_FROG_POST_No.012_sample.pdf](./docs/showcase/THE_FROG_POST_No.012_sample.pdf) |
| **青蛙画报** | *FROG ZINE* | 深度长文、独立文化与专题策展；全幅封面、画报图文网格与卷首青蛙手记 | [FROG_ZINE_No.012_sample.pdf](./docs/showcase/FROG_ZINE_No.012_sample.pdf) |
| **连环蛙刊** | *FROG! 蛙刊* | 独立游戏、新番动漫与泛二次元专题；漫画分镜框、撞色角标与 Q 版贴纸 | [FROG_ANIME_ZINE_No.012_sample.pdf](./docs/showcase/FROG_ANIME_ZINE_No.012_sample.pdf) |

> 运行 `pnpm render:sample` 可随时基于内置测试夹具重新渲染并自动质检全部三份样刊。

---

## 快速开始

### 环境要求

- **操作系统**：macOS 或 Windows（Electron 桌面应用）
- **Node.js**：推荐 `v22.14+` 或 `v24+`（需支持内置 `node:sqlite`）
- **包管理器**：[pnpm](https://pnpm.io/) `v9+`

### 安装与启动

```bash
# 1. 克隆仓库
git clone https://github.com/Asahi230035/paperboy-frog.git
cd paperboy-frog

# 2. 安装依赖
pnpm install

# 3. 启动本地开发模式（自动拉起桌宠窗口与后台编采引擎）
pnpm dev
```

> **零配置即可体验**：无需填写任何 API Key，启动后即可体验桌面像素小青蛙待机剧场、聊天气泡交互、像素音效试听，并在「报社手账设置 → 往期与试印」中一键试印全部三套真实 A4 PDF 样刊。

---

## 模型与联网搜索配置

点击系统托盘图标或悬停小青蛙身侧的手账按钮，打开 **报社手账设置 → 模型与密钥**，即可一键套用 11 个主流服务商预设并测试连通性：

- **国内常用**：DeepSeek（深度求索）、硅基流动 SiliconFlow、智谱 GLM、Moonshot Kimi、阿里云百炼（通义千问 Qwen）
- **国际主流**：OpenAI、Google Gemini（原生支持 Search Grounding）、Anthropic Claude、OpenRouter
- **本地免费**：Ollama、LM Studio（本地端点免填 API Key）

除内置的 8+ 公开直连源（Bing/Google News RSS、GitHub、Hacker News、arXiv、Steam、Bangumi、Reddit、通用 RSS 与 Readability 正文提取）外，还可按需启用 Gemini 原生搜索或 Tavily / Brave / Serper 补充联网检索。

所有 API 密钥均通过 Electron `safeStorage`（macOS Keychain / Windows DPAPI）加密保存，仅在运行时经私有 `MessagePort` 通道注入后台引擎内存。

---

## 常用脚本

| 命令 | 说明 |
| :--- | :--- |
| `pnpm dev` | 启动 `electron-vite` 开发模式（热重载主进程、预加载、Worker 与渲染层） |
| `pnpm build` | 构建生产产物至 `out/` |
| `pnpm preview` | 预览已构建的 Electron 应用 |
| `pnpm typecheck` | 运行 TypeScript 全量严格类型检查（`tsc --noEmit`） |
| `pnpm lint` | 运行 ESLint 代码静态检查 |
| `pnpm format` | 使用 Prettier 格式化 `src/` 与 `tests/` 代码 |
| `pnpm test` | 运行 Vitest 全量单元测试、契约测试与端到端闭环测试 |
| `pnpm test:watch` | 以监听模式运行 Vitest 测试 |
| `pnpm render:sample` | 调用本地 Electron Chromium 重新渲染并质检 3 份样刊 PDF 至 `docs/showcase/` |
| `pnpm package:mac` | 打包 macOS 桌面应用（`.dmg` 与 `.zip`，输出至 `release/`） |
| `pnpm package:win` | 打包 Windows 桌面应用（NSIS 安装包与绿色便携版 `.exe`，输出至 `release/`） |
| `pnpm package:dir` | 仅打包免安装解压目录，用于本地快速启动冒烟测试 |

> **自动构建 Release**：推送形如 `v0.1.0` 的 Git Tag（或在 GitHub Actions 中手动触发 `Build & Release Desktop Apps` 工作流）即可在云端同时构建 macOS（Apple Silicon / Intel）与 Windows（x64）安装包并自动挂载至 GitHub Release。未签名 macOS 包首次打开若提示无法验证开发者，可右键 → 打开或执行 `xattr -cr "/Applications/Paperboy Frog.app"`。

---

## 技术架构与目录结构

采用 **全栈 TypeScript** 本地优先三进程隔离架构（Electron 主进程 + React/Canvas 渲染进程 + Node.js `utilityProcess` 独立后台引擎 + 内置 `node:sqlite` / Drizzle ORM + 离屏 Chromium `printToPDF`）：

```text
paperboy-frog/
├── src/
│   ├── shared/                 # 共享类型、Zod Schema、IPC 契约与 LLM 预设
│   ├── main/                   # Electron 主进程（透明窗体 / 托盘 / 密钥加密 / 协议回调 / PDF 渲染与原子落盘）
│   ├── preload/                # 受控 contextBridge 预加载桥接
│   ├── worker/                 # 独立 Node.js 后台引擎（utilityProcess）
│   │   ├── agent/              # 轻量化 ReAct 闲聊与两段式编报蓝图 Agent
│   │   ├── connectors/         # 插件化公开数据源（新闻聚合 / GitHub / HN / arXiv / Steam / Bangumi / Reddit / RSS）
│   │   ├── db/                 # node:sqlite + Drizzle ORM 本地持久化
│   │   ├── dialogue/           # 引导式对话状态机与自然语言槽位提取
│   │   ├── explorer/           # 统一采编执行管线、预算熔断、去重聚类与分批润色策展
│   │   ├── llm/                # 多协议大模型客户端与协议辅助层（OpenAI 兼容 / Gemini / Anthropic）
│   │   ├── media/              # 外部配图安全抓取、防盗链重试与宽高比路由
│   │   ├── memory/             # 长期兴趣记忆与反馈权重管理
│   │   ├── persona/            # YAML 性格加载与 Prompt 渲染
│   │   ├── publisher/          # React/TSX 静态排版、字重分页与主题注册表
│   │   └── scheduler/          # 探索任务调度与休眠补偿
│   └── renderer/               # 桌面表现层
│       ├── audio/              # Web Audio 复古像素音效合成器
│       ├── pet/                # 整数倍像素 Canvas、HFSM 状态机与生活剧场粒子系统
│       ├── bubble/             # 9-Slice 复古信纸气泡、邮票胶囊与悬停手账菜单
│       └── settings/           # 复古报社手账设置主壳 + tabs/（5 个独立分栏组件）
├── assets/
│   ├── audio/                  # 可选自定义短音效覆写槽位（.wav / .ogg）
│   ├── fonts/                  # 预留本地字体目录
│   ├── personas/               # 内置三套性格包 YAML
│   ├── sprites/default-frog/   # 精细像素 Sprite Sheet、manifest.json 与色板
│   ├── themes/                 # _shared/（共享打印基础与模块化样式）+ 3 套出版主题
│   └── ui/                     # 9-Slice 边框、像素图标、性格立绘与系统托盘图标
├── build/                      # macOS (.icns) / Windows (.ico) 桌面打包应用图标
├── docs/                       # 产品、美术、技术与执行文档及 showcase/ 真实样刊 PDF
├── scripts/                    # 样刊批量渲染与 DOM/PDF 自动化质检脚本
└── tests/                      # Vitest 单元、契约与闭环测试套件（17 个测试文件 / 74 条用例）
```

---

## 自定义扩展

- **自定义性格包**：在设置页「性格与交付」中可直接复制内置性格、在线编辑 YAML 或导入 `.yaml` 文件，字段规范见 [`assets/personas/gentle_traveler.yaml`](./assets/personas/gentle_traveler.yaml)。
- **自定义像素音效**：将同名 `.wav` 或 `.ogg` 文件放入 [`assets/audio/`](./assets/audio/README.md) 即可覆盖对应内置合成音效。
- **扩展刊物主题**：在 `assets/themes/extensions/` 新增样式与资产，并在 [`src/worker/publisher/themeRegistry.tsx`](./src/worker/publisher/themeRegistry.tsx) 注册即可接入排版管线。
- **扩展数据源连接器**：实现 [`src/worker/connectors/base.ts`](./src/worker/connectors/base.ts) 中的 `BaseConnector` 接口并注册到连接器注册表（实验性平台连接器规范见 [`src/worker/connectors/experimental/README.md`](./src/worker/connectors/experimental/README.md)）。

---

## 文档导航

- [项目与产品设计文档（PROJECT_DOC.md）](./docs/PROJECT_DOC.md)
- [视觉美术、待机动画与刊物设计圣经（ART_AND_DESIGN_SPEC.md）](./docs/ART_AND_DESIGN_SPEC.md)
- [技术架构与实现文档（TECH_DOC.md）](./docs/TECH_DOC.md)
- [开发执行计划（EXECUTION_PLAN.md）](./docs/EXECUTION_PLAN.md)

---

## 开源协议

本项目基于 [MIT License](./LICENSE) 开源。
