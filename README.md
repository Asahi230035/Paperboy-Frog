<div align="center">

<img src="./assets/ui/app_icon_512.png" alt="Paperboy Frog" width="112" height="112" />

# Paperboy Frog · 青蛙送报员

**一只住在桌角的精细像素风小青蛙——平时钓鱼打盹、陪你敲打字机，闲暇时替你巡游互联网，把好内容印成报纸与画报送到桌角。**

*A local-first Hi-bit pixel desktop pet that keeps you company while you type, explores the open web in the background, and delivers bespoke newspaper & pictorial magazine PDFs right to your desktop.*

[![License: MIT](https://img.shields.io/badge/License-MIT-3E6B4F.svg)](./LICENSE)
[![Electron](https://img.shields.io/badge/Electron-35-47848F.svg)](https://www.electronjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6.svg)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-19-20232A.svg)](https://react.dev/)
[![Local-First](https://img.shields.io/badge/Local--First-Privacy%20First-B84233.svg)](#隐私与本地优先承诺)

[为什么做这个项目](#为什么做-paperboy-frog) · [核心体验](#核心体验) · [刊物样刊](#刊物版式与样刊预览) · [快速开始](#快速开始) · [架构概览](#技术架构与目录结构) · [欢迎参与贡献](#欢迎参与贡献)

</div>

---

## 为什么做 Paperboy Frog？

每天打开电脑，信息流总是喧闹、碎片化且不断抢夺注意力；而绝大多数 AI 工具只是一个等待你去敲 Prompt 的白色对话框。

**Paperboy Frog（青蛙送报员）** 想把「桌面陪伴」和「高质量阅读」重新做成一件安静、有仪式感的小事：

- **平时，它是一只真的“活着”的像素桌宠**：没有常驻大窗口，只在屏幕一角呼吸、眨眼、散步、钓鱼、打盹，入夜还会点起一盏暖黄小油灯。
- **工作写代码或码字时，它可以秒变你的复古打字搭档**：从帆布报袋里掏出迷你墨绿打字机、戴上小圆眼镜，跟着你的敲键节奏一起敲，屏幕上方蹦出报社「活字铅块」，脚边还有一个永久保存的复古机械计数器陪你记录每一次敲击。
- **想读点新鲜好内容时，它就是你的私人小报社**：单击小青蛙聊两句想看的领域，后台独立编采引擎会默默上网搜资料、深读原文、配图写稿，按真实版面高度压制成一本值得收藏的 A4 报纸或画报 PDF，系上红丝带抱回桌角等你领取。
- **100% 本地优先（Local-First）**：无需注册账号、无云端锁定；API 密钥经系统原生密钥库加密保存，所有偏好记忆与打字统计全部留在本机。

---

## 核心体验

### 1. 桌角像素小剧场（Hi-bit Pixel Companion）

- **独立游戏级精细像素**：原创 96×96 逻辑像素画布，整数倍锐利渲染（严禁混密像素与纯黑死描边），逐像素 Alpha 精准鼠标穿透，空白区域零遮挡、绝不抢占工作焦点。
- **三段式生活演出**：由分层概率状态机（HFSM）驱动 `进入 → 循环 + 随机微事件 → 退出` 短剧——按早/午/夜时段自然切换散步、蛙跳、桌角钓鱼（随机钓起小鲤鱼 / 漂流瓶 / 旧报卷 / 四叶草）、抱膝打盹、翻看小报、深夜油灯与萤火虫，双击小青蛙还会触发摸头爱心彩蛋。
- **治愈系像素拟音**：内置 Web Audio API 复古像素音效合成器，支持一键静音、分场景开关、夜间免打扰时段，并支持用外部 `.wav / .ogg` 覆写任意音效。

### 2. 桌面打字陪伴模式（Typing Companion）

在气泡头部（**`闲聊 | 编报 | 打字`**）、悬停手账菜单或系统托盘中，随时一键切入打字模式：

- **电影感进出过渡动画**：进入时播放 6 帧连续过渡（冒灵感 → 从报袋掏出折叠打字机箱 → 放地开盖弹起 → 坐下弹出稿纸 → 推上小圆眼镜镜片闪光 `✦` → 双手悬停就位）；退出时伸个大懒腰、摘眼镜装箱、站起挥手回到日常待机。
- **全局键盘同步 & 节奏演示自动降级**：通过 `uiohook-napi` 响应全局敲键（区分左手、右手、空格双手、高速连打 `type_burst` 眯眼、按 Enter 拨动银色回车杆并伴随纸卷上移与「叮！」火花，长时间静默会伏案打盹、敲一下键立刻惊醒）。在 macOS 尚未授予「辅助功能」权限时自动降级为柔和的**节奏演示模式**，授权后 2 秒内自动无缝升级为全局同步。
- **报社「活字铅块」弹出**：每次敲击在打字机上方分散弹出 9×12 逻辑像素的复古活字铅块（自动避让防扎堆、3 阶像素渐隐、Backspace 砖红下落、Enter 伴随金色铃铛火花），支持在设置中切换 **真实键帽 / 随机报社活字 / 关闭** 三档隐私模式。
- **永久保存的长期计数器**：桌宠脚下配有复古像素机械计数器，由主进程原子化持久化至 `<userData>/typing_stats.json`（保留永久累计敲击数、今日敲击、累计回车、历史最高手速与近 365 天按日历史）。左键点击可切换 **累计 / 今日 / 可用点数 / 手速（KPM）**，每达成 100 / 500 / 1,000 / 2,000 / 5,000… 里程碑会自动撒彩纸庆贺。

### 3. 报社百宝箱玩法（双计数隔离 × 盲盒图鉴 × 可穿戴像素配饰）

- **双计数严格隔离**：真实敲键同时推进两条互不干扰的轨道——**永久累计敲击数**（只增不减，绝不因消费减少）每满阶梯阈值（默认 `150` 次，支持 `100 / 150 / 300` 三档）自动触发免费 **「纪念邮票包」**；**可用打字点数**（随真实敲击 1:1 增长，落盘于 `<userData>/treasure_box.json`）专用于主动玩 **「青蛙装扮扭蛋机」**（单抽 `100` 点 / 五连 `450` 点）。
- **透明概率、双保底与火漆印防非酋**：内置 24 件 Hi-bit 像素藏品（16 款可穿戴装扮 + 8 款纪念邮票），装扮池支持 `N / R / SR / SSR` 稀有度、**10 抽 SR+ 保底**、**26~40 抽 SSR 软硬保底**，邮票池支持 **6 包 SR 保底**；同稀有度 75% 优先未解锁，重复品自动转化为「报社火漆印」可自选兑换任意未解锁图鉴。
- **三槽位实时穿戴换装**：开出的 **头饰帽徽（6 款）**、**桌角摆件（6 款）**、**氛围光环（4 款）** 可在手账「百宝箱」实时预览并直接穿戴在桌角小青蛙身上（覆盖全部 26 个动作 Clip 帽顶锚点，且待机/打字均智能避让夜间油灯与打字机）。
- **桌角概率奇遇 & 每日报社运势签筒**：打字时以低概率触发灵感暴击（赠可用点数）、幸运四叶草（赠火漆印）、天降加急邮票包或趣味签文（内置 45 秒冷却、支持一键关闭）；每日免费摇一次复古运势签获取今日宜忌与当天专属 Buff（85 折抽装扮 / 邮票充能 -15% / 奇遇 ×1.6 / 即时赠点数）。

### 4. 你的私人 AI 报社（Editorial Pipeline & Bespoke PDFs）

- **闲聊 & 编报双对话模式**：在 9-Slice 复古信纸气泡中随时闲聊、丢链接让青蛙帮读、查看或修改偏好记忆；说一句“帮我做一期关于 XX 的画报”，它便把采编任务交给后台独立进程，前台继续陪你摸鱼或打字。
- **像真正编辑部一样的采编流水线**：多源直连抓取（Bing/Google News RSS、GitHub、Hacker News、arXiv、Steam、Bangumi、Reddit、通用 RSS + Readability 正文提取）→ 过滤模糊小图并保留原图比例 → 分批深写正文与简讯并进行字数/语言自查 → 离屏 Chromium 实测 DOM 高度自动分页防留白 → 输出可点击原文外链的 A4 PDF。
- **纸页盖章实时联动**：每条内容角落嵌有克制的像素反馈印章（`paperboyfrog://feedback`），在任意系统 PDF 阅读器中点击「喜欢 / 少推」，桌角小青蛙立即蹦跳回应并写入本地 SQLite 长期记忆手账。
- **三套内置性格包 + 自定义 YAML**：内置「治愈系小旅人」「毒舌拾荒老编」「复古日系报童」，可在设置页直接复制微调或导入 `.yaml` 性格包。

---

## 工作流程全景

```mermaid
flowchart LR
    Pet["桌角小青蛙<br/>(日常剧场 / 打字陪伴 / 聊天气泡)"]

    Pet -->|"切到「打字」模式"| Type["全局敲键同步<br/>(活字铅块 + 永久累计统计)"]
    Pet -->|"闲聊 / 下达选题"| Explore["后台独立编采引擎<br/>(多源检索 + 正文深读 + 挑图)"]
    Explore --> Write["策划写稿与质检<br/>(正文/简讯分栏 + 高度实测分页)"]
    Write --> PDF["本地 Chromium 印制 A4 PDF<br/>(经典晨报 / 青蛙画报 / 连环蛙刊)"]
    PDF --> Deliver["抱报待领 → 点击投递桌面<br/>(PDF 印章反馈同步记忆手账)"]
    Deliver -.->|"越读越懂你"| Explore
```

---

## 刊物版式与样刊预览

项目内置三套出版风格，仓库 [`docs/showcase/`](./docs/showcase/) 中保留了本地印刷机生成的真实 A4 样刊 PDF，可直接预览：

| 版式名称 | 刊名标识 | 适用场景与视觉风格 | 真实样刊预览 |
| :--- | :--- | :--- | :--- |
| **经典晨报** | *THE FROG POST* | 科技快讯、开源动态与增量速览；复古新闻纸底色、双线报头与多栏排版 | [THE_FROG_POST_No.012_sample.pdf](./docs/showcase/THE_FROG_POST_No.012_sample.pdf) |
| **青蛙画报** | *FROG ZINE* | 深度长文、独立文化与专题策展；全幅封面、画报图文网格与卷首青蛙手记 | [FROG_ZINE_No.012_sample.pdf](./docs/showcase/FROG_ZINE_No.012_sample.pdf) |
| **连环蛙刊** | *FROG! 蛙刊* | 独立游戏、新番动漫与泛二次元专题；漫画分镜框、撞色角标与 Q 版贴纸 | [FROG_ANIME_ZINE_No.012_sample.pdf](./docs/showcase/FROG_ANIME_ZINE_No.012_sample.pdf) |

> 运行 `pnpm render:sample` 可随时重新渲染并自动质检全部三份样刊。

---

## 快速开始

### 环境要求

- **操作系统**：macOS（Apple Silicon / Intel）或 Windows（x64）
- **Node.js**：推荐 `v22.14+` 或 `v24+`（需支持内置 `node:sqlite`）
- **包管理器**：[pnpm](https://pnpm.io/) `v9+`

### 安装与启动

```bash
# 1. 克隆仓库
git clone https://github.com/Asahi230035/Paperboy-Frog.git
cd Paperboy-Frog

# 2. 安装依赖
pnpm install

# 3. 启动本地开发模式（自动拉起桌宠窗口与后台编采引擎）
pnpm dev
```

> **零配置即可上手**：不填任何 API Key 也能立刻体验像素桌宠待机剧场、**打字陪伴模式与永久计数器**、复古像素音效，并在「报社手账设置 → 往期与试印」一键试印三套真实 A4 PDF 样刊。
>
> **macOS 打字模式全局同步提示**：首次在 macOS 上启用全局键盘同步时，需在「系统设置 → 隐私与安全性 → 辅助功能」中勾选应用（开发模式下勾选 `Electron` 或所用终端），也可直接点击设置页「引擎与桌宠 → 打开辅助功能授权」快捷跳转。未授权时会自动优雅降级为节奏演示模式。

---

## 模型配置与隐私安全

### 模型与联网搜索

打开 **报社手账设置 → 模型与密钥**，内置 11 个主流服务商一键预设：

- **国内常用**：DeepSeek、硅基流动 SiliconFlow、智谱 GLM、Moonshot Kimi、阿里云百炼（通义千问 Qwen）
- **国际主流**：OpenAI、Google Gemini（原生支持 Search Grounding）、Anthropic Claude、OpenRouter
- **本地免费**：Ollama、LM Studio（本地端点免填 API Key）

除 8+ 内置公开直连数据源外，还可按需启用 Gemini 原生搜索或 Tavily / Brave / Serper 补充联网检索。

### 隐私与本地优先承诺

- **API 密钥零明文**：全部通过 Electron `safeStorage`（macOS Keychain / Windows DPAPI）加密保存，仅在运行时通过私有 `MessagePort` 注入后台 Worker 内存。
- **打字监听零文本记录**：全局键盘钩子**仅在打字模式下启用，退出即停止**；按键只映射为单次视觉动作与单枚键帽标签直发桌宠窗口，**绝不拼接文本、不落盘按键内容、不写日志、不发往后台 AI**；macOS 密码输入框受系统 Secure Event Input 保护天然屏蔽；且支持「随机报社活字」与「关闭活字」两档增强隐私显示。

---

## 常用开发与打包脚本

| 命令 | 说明 |
| :--- | :--- |
| `pnpm dev` | 启动 `electron-vite` 开发模式（热重载主进程、预加载、Worker 与渲染层） |
| `pnpm typecheck` | TypeScript 严格类型检查（`tsc --noEmit`） |
| `pnpm test` | 运行 Vitest 单元测试、契约测试与闭环测试（18 个测试文件 / 83 条用例） |
| `pnpm lint` | ESLint 静态代码检查 |
| `pnpm format` | Prettier 格式化 `src/` 与 `tests/` |
| `pnpm build` | 构建生产产物至 `out/` |
| `pnpm render:sample` | 重新渲染并质检 3 份样刊 PDF 至 `docs/showcase/` |
| `pnpm package:mac` / `pnpm package:win` | 打包 macOS（`.dmg`/`.zip`）或 Windows（NSIS / 便携版 `.exe`）安装包至 `release/` |
| `pnpm package:dir` | 快速打包免安装目录用于本地冒烟测试 |
| `python3 scripts/sprites/build_typing_sheet.py` | 重新生成并配合 `scripts/sprites/sheet_tools.py validate` 校验打字精灵表 |
| `python3 scripts/sprites/build_treasure_sprites.py` | 重新生成百宝箱 26 枚 16×16 像素精灵图集与清单 |

---

## 技术架构与目录结构

全栈 TypeScript 三进程隔离架构：**Electron 主进程** + **React / Canvas 渲染进程** + **Node.js `utilityProcess` 后台编采引擎** + **内置 `node:sqlite` / Drizzle ORM** + **离屏 Chromium `printToPDF`**。

```text
Paperboy-Frog/
├── src/
│   ├── shared/                 # 共享 Zod 契约、IPC 协议、模型预设、打字键码与分页脚本
│   ├── main/                   # 主进程（桌宠窗口 / 托盘 / 全局打字监听 / 持久化统计 / 密钥加密 / PDF 印制）
│   ├── preload/                # contextBridge 安全通信桥梁
│   ├── worker/                 # 独立后台进程（agent / connectors / db / dialogue / explorer / llm / media / memory / persona / publisher / scheduler）
│   └── renderer/               # 桌面前端界面
│       ├── audio/              # Web Audio 复古像素音效与打字机拟音合成器
│       ├── pet/                # 96×96 像素渲染、HFSM 状态机、小剧场粒子与活字铅块
│       ├── bubble/             # 9-Slice 信纸气泡、悬停手账菜单、抱报浮标与复古打字计数器
│       └── settings/           # 报社手账设置页（模型 / 往期 / 性格 / 记忆 / 引擎与打字陪伴）
├── assets/
│   ├── audio/                  # 自定义短音效覆写槽位（.wav / .ogg）
│   ├── personas/               # 内置三套性格包 YAML
│   ├── sprites/default-frog/   # 像素动作图集（core / life / delivery / typing）、色板与活字字库
│   ├── themes/                 # _shared/ 通用排版样式 + 3 套报刊/画报主题
│   └── ui/                     # 9-Slice 气泡边框、像素图标、性格立绘与托盘图标
├── scripts/
│   ├── sprites/                # 像素化、图集拼接、校验与打字精灵生成脚本
│   └── render-sample*.{ts,mjs} # 样刊渲染与自动化质检脚本
├── docs/                       # 产品、美术、技术、执行文档及 showcase/ 真实样刊 PDF
└── tests/                      # Vitest 全量测试套件（18 个测试文件 / 83 条用例）
```

---

## 自定义扩展

- **性格包**：在设置页「性格与交付」直接复制、在线编辑或导入 `.yaml`，参考 [`assets/personas/gentle_traveler.yaml`](./assets/personas/gentle_traveler.yaml)。
- **像素音效**：将同名 `.wav` 或 `.ogg` 放入 [`assets/audio/`](./assets/audio/README.md) 即可覆写对应内置合成音效（含 `type_clack`、`type_bell` 等）。
- **报刊主题**：在 `assets/themes/extensions/` 新增样式与贴图，并在 [`src/worker/publisher/themeRegistry.tsx`](./src/worker/publisher/themeRegistry.tsx) 注册。
- **数据源连接器**：实现 [`src/worker/connectors/base.ts`](./src/worker/connectors/base.ts) 的 `BaseConnector` 接口并注册至连接器注册表。
- **桌宠皮肤与动作**：遵循 [`assets/sprites/default-frog/manifest.json`](./assets/sprites/default-frog/manifest.json) 与 96×96 像素网格规范即可扩展新皮肤或动作，可用 `scripts/sprites/sheet_tools.py validate` 一键校验色板、透明通道与基准点。

---

## 欢迎参与贡献

Paperboy Frog 是一个持续成长的开源桌面小玩具，**非常欢迎任何形式的 Idea、Issue、美术创作与 Pull Request！** 无论你是前端/Electron 开发者、像素画师、平面排版爱好者，还是只是有一个脑洞大开的桌宠点子，都欢迎来一起把这只小青蛙养得更鲜活。


### 提交 PR 流程

1. Fork 本仓库，并从 `main` 拉出特性分支（如 `feat/tea-idle-clip` 或 `fix/win-tray-icon`）。
2. 完成修改后，请确保本地全量检查通过：
   ```bash
   pnpm typecheck && pnpm test && pnpm lint && pnpm build
   ```
3. 如果改动涉及像素图集，建议顺手跑一次校验脚本确保无越界色与半透明杂点：
   ```bash
   python3 scripts/sprites/sheet_tools.py validate assets/sprites/default-frog/frog_typing.png --frames 6,4,4,4,4,6,4
   ```
4. 发起 Pull Request，简要说明你的改动动机与效果截图/GIF 即可。


---

## 文档导航

- [项目与产品设计文档（PROJECT_DOC.md）](./docs/PROJECT_DOC.md)
- [视觉美术、待机动画与刊物设计圣经（ART_AND_DESIGN_SPEC.md）](./docs/ART_AND_DESIGN_SPEC.md)
- [技术架构与实现文档（TECH_DOC.md）](./docs/TECH_DOC.md)
- [开发执行计划（EXECUTION_PLAN.md）](./docs/EXECUTION_PLAN.md)
- 部分文档内容并未更新
---

## 开源协议

本项目基于 [MIT License](./LICENSE) 开源。如果这只桌角小青蛙有陪你度过一段愉快的码字时光，欢迎点一颗 ⭐ Star！
