<div align="center">

# 🗺️ Modot Atlas

**面向 Vibe Coding 时代的本地交互式代码图谱与 Agent 改动审阅插件**

*把 Agent 一轮改出的几千行代码和整仓架构，收敛成人类大脑一眼就能接住的「改动流程 + 四层空间图谱」。*

**简体中文** · [English](README.en.md)

[![MCP App](https://img.shields.io/badge/Protocol-MCP%20App-0284c7?style=flat-square)](#mcp-工具与插件组件)
[![Hosts](https://img.shields.io/badge/Hosts-Antigravity%20%7C%20Codex-7c3aed?style=flat-square)](#快速开始)
[![UI](https://img.shields.io/badge/UI-ZH%20%2F%20EN%20%C2%B7%20Dark%20%2F%20Light-0ea5e9?style=flat-square)](#核心特色)
[![Modot](https://img.shields.io/badge/Built%20for-Modot%20Agent-e11d48?style=flat-square)](https://github.com/lq755467102-art/my-agent)
[![License: MIT](https://img.shields.io/badge/License-MIT-d97706?style=flat-square)](LICENSE)

[为什么做 Atlas](#-为什么需要-modot-atlas) · [核心特色](#-核心特色) · [四层模型与工作流](#-四层降维与-vibe-coding-闭环) · [快速开始](#-快速开始) · [常用对话口令](#-装好后怎么用常用口令) · [MCP 工具](#-mcp-工具与插件组件) · [共享项目库](#-跨-agent-共享项目库与标注缓存省-token) · [关于 Modot](#-关于母项目-modot)

</div>

---

## 💡 为什么需要 Modot Atlas？

在 Vibe Coding 下，Coding Agent 单轮就能修改几十个文件、上千行代码。传统的 Git Diff 和静态调用图在面对这种开发节奏时，往往同时出现三个痛点：**看不完、抓不住因果、一展开就成蜘蛛网**。

| 传统方式的痛点 | Modot Atlas 的解法 |
|---|---|
| **Git Diff 是一堆平铺的文件树**，只能逐行翻改动，看不出业务链路 | **默认落点「改动流程（Change Flow）」**：按 **Agent 轮次 / 任务批次**收揽改动，直接画出因果改动链、业务前后对照、未改动旁路波及与符号级 Diff |
| **整仓调用图一缩放就变成蜘蛛网**，人脑带宽根本接不住 | **四层降维空间画布**（功能层 → 结构层 → 代码层 → 函数层）+ **函数层逐级溯源梯**：同屏严格控制视觉密度，不画蜘蛛网也能从任意函数溯源到跨板块调用方 |
| **纯静态分析看不懂业务，纯 AI 总结容易幻觉且很快过期** | **事实骨架 + AI 语义注释 + 细粒度指纹标脏**：静态 AST 锁死真实拓扑与依赖，Agent 用你的对话语言补全「A 靠 B 干什么」，代码一改自动标脏，永不胡编 |
| **Vibe Coding 下工作区很乱**，不敢为了对照改动就随便 `git commit` | **无侵入封存基线（`atlas_pin_baseline`）**：不触碰 Git 提交历史，随时把当前状态封存成干净起点，后续变更精准比对 |
| **换一个 Agent 又得重新烧 Token 理解整仓** | **默认跨宿主共享项目库与标注缓存**：开箱即用统一共享缓存（`Modot-Atlas/shared-cache`），Antigravity 与 Codex 自动共享纯相对路径 + 内容指纹注释，并可在顶栏「**共享项目**」直接跨端预览彼此已发布的图谱 |

---

## ✨ 核心特色

### 1. 默认「改动流程 / 分层改动地图」审阅 + 跨工作树仓库时间线
有改动时自动进入**改动流程与分层改动地图**视角，把「改了什么性质」和「影响有多大」拆成两条正交轴：
- **变更性质**：`业务变更 (behavior)` · `缺陷修复 (fix)` · `架构演进 (architecture)`
- **影响量级**：`版内变更 (local)` · `多板块变更 (cross_module)` · `架构变更 (architectural)`

小改动（版内变更）直接讲清业务前后变化，不拿沉重的架构骨架打扰你；跨板块或架构级大改自动展开**分层改动地图（4D→1D 仅聚焦本次改动的板块/文件/函数与增删连线）、新增/退役板块、已删除符号历史源码查看、以及相互隔离的「本轮风险」与「整仓架构风险」视图**；同时支持在**仓库级时间线**中跨兄弟工作树按日期/标题回看历史轮次并随时返回当前工作区。

### 2. 四层降维空间画布（功能层 → 结构层 → 代码层 → 函数层）
从左（入口与交互）到右（核心主干 → 底层引擎）自然阅读整仓，支持 **滚轮缩放 + 拖拽平移 + 双击逐层下钻**：
- **功能层（4D）**：顶层业务板块、核心能力胶囊与「`A 靠 B 干什么`」语义连线；测试与验证目录自动折叠至底栏抽屉，不喧宾夺主。
- **结构层（3D）**：容器画框内呈现子模块结构；高频共享底座自动收敛为**共享底座总线**，跨板块进出口收敛到画框左右两侧**外部门户卡片**。
- **代码层（2D）**：文件级主干连线按调用权重采用**对数线宽**与连线预算，默认清爽不糊屏，悬停高亮全量关系。
- **函数层（1D）**：画布仅画本文件内部调用关系，零蜘蛛网；点选任意函数/方法，右侧**逐级溯源梯（Traceback Ladder）**按「本函数 → 所属功能层 → 对端功能层 → 具体调用方」逐层展开并一键直跳。

### 3. 专为真实大仓打磨的性能与交互体验
已在 **1,100+ 源码文件 / 9,300+ 符号** 的真实大型混合仓库持续压测优化：
- **分阶段进度条 + 增量热缓存**：打开与刷新实时显示阶段进度，冷热重开毫秒级响应；Windows 下自动做 LF 归一化，杜绝 CRLF 伪改动。
- **大仓防爆控件**：函数层同类方法自动折叠、首屏聚焦 18 个核心符号 + 展开槽、单文件符号按需加载（`fileSymbols`）、全仓服务端搜索（快捷键 `/`）。
- **悬浮画布工具坞 + 可调详情栏 + 真·双色双语**：精简顶栏与悬浮工具坞留出更大画布空间，详情栏支持**右侧 / 底部 / 悬浮**三种停靠模式及拖拽调宽；100% 语义 CSS Token（单测门禁零硬编码色值，隔离宿主深色变量污染），顶栏一键切换深色/浅色主题（`☀ / ☾`）与中文/英文界面（`中 / EN`，自动跟随宿主语言），宽屏与 `~520px` 窄侧栏自动避让，完整支持键盘导航。

### 4. 开箱即用的 Agent 自动化闭环（Rules + Skills + Hooks）
插件不仅提供视图，更自带一整套教 Agent 配合工作的规则与技能：
- **自动匹配对话语言**：你用中文聊，图谱注释、关系标签与轮次记录全自动生成通俗中文；用英文聊则输出英文。
- **内置 `/atlas-annotate-all` 全仓注释流**：通过 `atlas_annotation_plan` 自动规划四层缺口，支持分批次、可断点续跑地把全仓从功能层补到函数层。
- **改完代码自动归档轮次**：随包规则引导 Agent 在完成代码修改后调用 `atlas_record_turn` 归档本轮改动（Antigravity 还附带生命周期 Hook，自动注入当前工作树并在漏记时轻提醒一次）。

---

## 🔄 四层降维与 Vibe Coding 闭环

```mermaid
flowchart LR
  subgraph Layers["四层降维空间画布（左入口 → 右依赖）"]
    direction LR
    L4["功能层 (4D)<br/>顶层板块 + A靠B干什么"]
    L3["结构层 (3D)<br/>子模块 + 共享底座总线 + 外部门户"]
    L2["代码层 (2D)<br/>文件依赖 + 权重预算"]
    L1["函数层 (1D)<br/>文件内调用 + 侧栏逐级溯源梯"]
    L4 -->|"双击下钻"| L3 -->|"双击下钻"| L2 -->|"双击下钻"| L1
    L1 -.->|"跨层溯源：1D → 4D → 对端 4D → 1D"| L4
  end
```

```mermaid
flowchart LR
  A["1. 封存干净起点<br/>atlas_pin_baseline<br/>(不碰 Git)"] --> B["2. Agent 编码改动<br/>任意多文件编辑"]
  B --> C["3. 记录轮次与因果<br/>atlas_record_turn<br/>(按批次聚合)"]
  C --> D["4. 打开图谱审阅<br/>改动流程 + 旁路风险 + 符号 Diff"]
  D -->|"按需补全语义"| E["5. 四层增量注释<br/>atlas_annotate<br/>(源码指纹自动标脏)"]
  E -.->|"后台写入自动提示刷新"| D
```

---

## 🚀 快速开始

### 环境要求
- **Python 3.10+**（已在 Python 3.13 验证）
- **Git**（用于定位工作树与对比本地 `master` / `HEAD`；普通非 Git 目录也支持配合 `atlas_pin_baseline` 使用）
- **Node.js + TypeScript（可选）**：分析 `.ts` / `.tsx` / `.js` / `.jsx` / `.mjs` / `.cjs` 时传入 `--node` 与 `--typescript`

> [!TIP]
> **开箱默认跨宿主共享（零配置省 Token）**：打包脚本默认指向本机统一共享缓存（Windows 为 `$env:LOCALAPPDATA\Modot-Atlas\shared-cache`，macOS 为 `~/Library/Application Support/Modot-Atlas/shared-cache`，Linux 为 `~/.cache/Modot-Atlas/shared-cache`），Antigravity 与 Codex 装好即自动共享图谱与四层注释；如需自定义位置，可显式传入 `--cache` 或设置环境变量 `MODOT_ATLAS_SHARED_CACHE`。

---

### 方式一：安装到 Antigravity（推荐）

完整参数说明见 [Antigravity 桌面插件文档](atlas-mcp/plugins/antigravity/README.md)。

```powershell
# 1. 在仓库根目录打包插件（缓存与输出目录须放在被扫描项目之外）
python atlas-mcp/plugins/antigravity/stage.py `
  --source . `
  --python 'C:\path\to\python.exe' `
  --git 'C:\path\to\git.exe' `
  --node 'C:\path\to\node.exe' `
  --typescript 'C:\path\to\typescript\lib\typescript.js' `
  --cache "$env:LOCALAPPDATA\Modot-Atlas\shared-cache" `
  --out "$env:LOCALAPPDATA\Modot-Atlas\plugins\antigravity" `
  --max-files 50000 --max-file-bytes 4194304

# 2. 严格校验并安装
agy plugin validate --strict "$env:LOCALAPPDATA\Modot-Atlas\plugins\antigravity"
agy plugin install "$env:LOCALAPPDATA\Modot-Atlas\plugins\antigravity"
```

<details>
<summary>进阶选项：侧栏多会话切换 & 父目录映射子仓库</summary>

- 传入 `--agy <agy.exe 路径>`：可在 Antigravity 左侧「Atlas 图谱」面板列出本机所有活跃会话与工作树一键切换。
- 传入 `--workspace-repository <父目录> <真实子仓库目录>`：当聊天工作区打开在非 Git 父目录而真正仓库在嵌套子目录时，自动映射并支持直接写入注释。

</details>

---

### 方式二：安装到 Codex 桌面端

完整参数说明见 [Codex 桌面插件文档](atlas-mcp/plugins/codex/README.md)。

```powershell
# 1. 生成本地插件市场（--session-project 自动跟随每条聊天的工作树）
python atlas-mcp/plugins/codex/stage.py `
  --source . `
  --python 'C:\path\to\python.exe' `
  --session-project `
  --git 'C:\path\to\git.exe' `
  --node 'C:\path\to\node.exe' `
  --typescript 'C:\path\to\typescript\lib\typescript.js' `
  --cache "$env:LOCALAPPDATA\Modot-Atlas\shared-cache" `
  --out "$env:LOCALAPPDATA\Modot-Atlas\plugins\codex-marketplace" `
  --max-files 50000 --max-file-bytes 4194304

# 2. 添加本地市场并安装插件（安装后重启 Codex 生效）
codex plugin marketplace add "$env:LOCALAPPDATA\Modot-Atlas\plugins\codex-marketplace"
codex plugin add modot-atlas@modot-atlas-local
```

---

### 方式三：本地快速试跑内置示例项目

```powershell
$atlasCache = Join-Path $env:TEMP ('modot-atlas-demo-' + [guid]::NewGuid().ToString('N'))
python atlas-mcp/run_atlas.py `
  --project atlas-mcp/example `
  --cache $atlasCache `
  --max-files 100 --max-file-bytes 1048576 `
  --mcp-app codex
```

---

## 💬 装好后怎么用？常用口令

安装完成后，在任意项目聊天中像平常一样说话即可，Atlas 会与 Agent 自动配合：

| 你想做什么 | 直接对 Agent 说 / 点击哪里 | 背后发生什么 |
|---|---|---|
| 打开交互式图谱 | 「打开当前项目的 Atlas 图谱」或点左侧 **Atlas 图谱** 入口 | 调用 `atlas_show_graph`，默认打开改动流程或四层总览 |
| 工作区太乱，重设干净起点 | 「以当前状态为基线开始跑」或点顶部作用域里的 **封存基线** | 调用 `atlas_pin_baseline`（不动 Git 历史），后续改动干净比对 |
| 一次性把整仓讲明白 | 输入 `/atlas-annotate-all` 或点顶栏 **全仓四层补全** | 按 `atlas_annotation_plan` 从功能层到函数层分批断点续跑注释 |
| 只补全某个板块 / 文件 / 函数 | 在图谱里点对应卡片上的 **补全此节点注释** | 向会话定向派发只补全该节点的精准指令，省时省 Token |
| 跨宿主查看其他客户端已生成的图谱 | 点顶部次栏 **共享项目** 按钮并选择仓库 | 实时预览 Antigravity / Codex 发布的图谱与全量白话标注，支持一键复制检出路径 |
| 审阅本轮或整批任务改动 | 切换顶部时间片（工作区 / 封存基线 / 某轮 / 某批次 / `master`） | 联动更新改动流程链、受影响模块角标与符号级 Diff |

---

## 🧰 MCP 工具与插件组件

### 模型侧 MCP 工具（精简 5 工具）

| 工具名 | 作用 |
|---|---|
| `atlas_show_graph` | 扫描/增量打开当前工作树（或指定子目录）的交互式图谱，并返回四层注释覆盖率 |
| `atlas_annotate` | 写入或清理经过真实快照校验的四层语义注释（`module` / `relation` / `submodule` / `file` / `symbol`），自动绑定指纹 |
| `atlas_annotation_plan` | 盘点四层未标注与已过时项，按 `4D → 3D → 2D → 1D` 生成可断点续跑的批次清单 |
| `atlas_pin_baseline` | 不修改 Git 提交，把当前工作树源码状态封存为干净比对基线 |
| `atlas_record_turn` | 将本轮 Agent 代码改动归档至轮次账本（含变更性质、前后行为对照、改动链路与风险点） |

> 界面交互所需的分页读取、单文件符号懒加载、全仓搜索、Diff 查看、异步进度轮询，以及跨宿主共享项目浏览（`atlas_list_shared_projects` / `atlas_open_shared_project` / `atlas_read_shared_project_page` / `atlas_search_shared_project`）均走 `app`-only 内部工具，不占用模型上下文窗口。

### 随包 Rules & Skills
- **规则**：[`AGENTS.md`](atlas-mcp/plugins/shared/AGENTS.md) —— 约定语言对齐、封存基线、改后记轮次与增量四层注释习惯。
- **技能**：[`atlas-annotate`](atlas-mcp/plugins/shared/skills/atlas-annotate/SKILL.md)（架构与关系增量补全）与 [`atlas-annotate-all`](atlas-mcp/plugins/shared/skills/atlas-annotate-all/SKILL.md)（全仓 4D→1D 分批断点续跑）。

---

## ♻️ 跨 Agent 共享项目库与标注缓存（省 Token）

大型仓库跑完一遍全仓四层注释很宝贵，Atlas 内置跨宿主共享项目库（[`shared_projects.py`](atlas-core/atlas_core/shared_projects.py)），天生支持**一次生成、跨端复用与互看**：

```text
<shared_cache_root>/
└── sha256(normcase(项目仓库根路径))/
    ├── annotations.json        # 纯相对路径 + struct:/sym: 指纹的四层语义标注
    └── shared-graph-v1.jsonl   # 跨宿主发布图谱包（带跨进程文件锁）
```

- **默认自动对齐**：`shared_cache_root()` 自动解析为本机统一路径（Windows 为 `%LOCALAPPDATA%\Modot-Atlas\shared-cache`，支持通过 `MODOT_ATLAS_SHARED_CACHE` 或 `--cache` 覆盖），Antigravity、Codex 等宿主装好即可共享，**无需手动对齐路径**。
- **跨宿主即点即看**：在任一客户端打开过的仓库都会自动发布至共享库；切换到另一个客户端后，点顶栏 **「共享项目 / Shared Projects」** 即可直接预览图谱与全部白话注释、自动轮询同步更新，并一键复制检出目录；在对应工作树内打开时也会先秒出共享首图、后台核对实时工作区。
- **同仓库白话跨版本继承与抗抖动指纹**：同仓库多个工作树/分支自动共享基础白话底座并支持当前工作树局部覆写；关系与结构指纹采用抗抖动基线校验（纯注释/格式改动不误标脏，真实调用切换精准标过期），共享图谱采用概览快读与分块流式字节编码（避免大仓大内存峰值）。

---

## 🛡️ 架构设计与安全边界

### 仓库目录结构

```text
modot-atlas/
├── atlas-core/        # 无界面静态分析与图谱核心（零 UI / 零宿主耦合）
│   └── atlas_core/
│       ├── engine.py            # 增量扫描、热缓存、CRLF→LF 归一化与进度回调
│       ├── python_extractor.py  # Python AST 符号、调用、入口、副作用与 docstring 提取
│       ├── ts_extractor.py      # TypeScript/JS 持久化编译 Worker（支持 Node & Electron）
│       ├── clustering.py        # L→R 层次拓扑聚类、共享底座识别与外部门户计算
│       ├── graph.py             # 四层图谱投影、改动流程推导、影响量级与旁路风险计算
│       ├── annotations.py       # 细粒度指纹标脏的四层标注存储（AnnotationStore）
│       ├── shared_projects.py   # 跨宿主共享缓存路径、跨进程锁与共享图谱发布库
│       ├── turns.py             # Agent 轮次账本与无侵入基线封存（TurnLedger）
│       ├── boundaries.py        # 目录边界、敏感文件过滤与符号链接/穿越防护
│       └── git_compare.py       # 本地 Git HEAD / master 快照与 Unified Diff
├── atlas-mcp/         # 纯 MCP App 服务、宿主适配器（Antigravity / Codex）与插件打包脚本
├── atlas-ui/          # 零依赖前端空间画布（viewer.js / viewer.css / mcp-app.js）
└── tools/             # 135 项自动化测试（112 项 Python + 23 项 Node 视图/改动地图/双语/双色门禁）
```

### 安全与隐私承诺
- **100% 本地分析**：源码扫描、AST 解析、Git 比对与缓存读写全部在本机完成，图谱引擎本身不发起任何外部网络请求。
- **防泄露与越界保护**：默认拦截常见密钥/凭据文件与符号链接逃逸，强制缓存目录位于项目仓库之外。
- **前端零 `.innerHTML`**：UI 全部采用安全 DOM API 渲染，并在测试套件中持续校验。

---

## 🧪 本地开发与测试

在仓库根目录运行全量测试套件（含 Python 核心、MCP 协议、工作树目录、前端视图交互与 CSS 零硬编码色值门禁）：

```powershell
# 可选：配置真实 Node 与 TypeScript 编译器以运行全部 TS/JS 提取用例（零跳过）
$env:MODOT_ATLAS_NODE = 'C:\Program Files\nodejs\node.exe'
$env:MODOT_ATLAS_COMPILER = 'C:\path\to\typescript\lib\typescript.js'

# 1. 前端视图、MCP App 桥接、分层改动地图、双语零中文与双色零硬编码校验（23/23）
node --test tools/test_atlas_viewer.mjs

# 2. 后端分析引擎、四层图谱、改动地图、跨宿主共享库、轮次账本与 MCP 协议全量测试（112 项）
python -X utf8 -B -m unittest discover -s tools -p "test_atlas_*.py" -v
```

---

## 🔗 关于母项目：Modot

**Modot Atlas 源自开源本地桌面 Coding Agent 项目 —— [Modot (`lq755467102-art/my-agent`)](https://github.com/lq755467102-art/my-agent)。**

如果你喜欢 Atlas 的透明审阅与本地可控理念，欢迎体验我们的母项目 **Modot**：
- **中轻量级、可自定义的本地桌面 Agent**：配置任意模型 API、选中任意本地目录即可读代码、改文件、跑测试检查。
- **一体化代码工作间（Workroom）**：直接查看会话处理中的文件、行级差异与命令输出，无需频繁切窗口。
- **开箱即用的扩展体系**：通过简单的 Markdown 技能文件、自定义工具、长期记忆与子 Agent 委托，按你的习惯塑造专属 Agent。
- **原生内置 Atlas 图谱**：Modot 桌面端直接内置 Atlas 引擎与专用图谱副核心模型路由，支持图谱内点击符号一键跳转工作间源码编辑与差异审阅。

👉 **前往 Modot 主仓库**：[https://github.com/lq755467102-art/my-agent](https://github.com/lq755467102-art/my-agent)

---

## 📄 许可证

本项目采用 [MIT License](LICENSE) 开源许可。
