<div align="center">

# 🗺️ Modot Atlas

**Local-First Interactive Code Architecture & Vibe-Coding Change Reviewer (MCP App)**

*Turn thousand-line AI coding turns and sprawling codebases into a calm, human-sized Change Flow and 4-layer spatial graph.*

[简体中文](README.md) · **English**

[![MCP App](https://img.shields.io/badge/Protocol-MCP%20App-0284c7?style=flat-square)](#mcp-tools--bundled-components)
[![Hosts](https://img.shields.io/badge/Hosts-Antigravity%20%7C%20Codex-7c3aed?style=flat-square)](#quick-start)
[![UI](https://img.shields.io/badge/UI-ZH%20%2F%20EN%20%C2%B7%20Dark%20%2F%20Light-0ea5e9?style=flat-square)](#key-features)
[![Modot](https://img.shields.io/badge/Built%20for-Modot%20Agent-e11d48?style=flat-square)](https://github.com/lq755467102-art/my-agent)
[![License: MIT](https://img.shields.io/badge/License-MIT-d97706?style=flat-square)](LICENSE)

[Why Atlas?](#-why-modot-atlas) · [Key Features](#-key-features) · [4-Layer Model & Loop](#-4-layer-model--vibe-coding-loop) · [Quick Start](#-quick-start) · [Usage Prompts](#-how-to-use-it-just-say) · [MCP Tools](#-mcp-tools--bundled-components) · [Shared Library](#-cross-host-shared-project-library--annotation-cache) · [About Modot](#-about-modot-parent-project)

</div>

---

## 💡 Why Modot Atlas?

In Vibe Coding, an AI agent can modify dozens of files and thousands of lines in a single turn. Traditional Git diffs and static call graphs break down fast under that pace — **too noisy to review, hard to trace causality, and instant spiderwebs the moment you zoom in**.

| The Problem Today | How Modot Atlas Solves It |
|---|---|
| **Git diffs are flat file trees** — you scroll line by line without seeing the actual business flow | **Change-Flow-First Review**: Groups edits by **Agent Turn & Task Batch**, rendering causal change chains, Before/After behavior summaries, untouched bypass-caller risks, and symbol-level diffs |
| **Whole-repo call graphs turn into unreadable spiderwebs** once expanded to files or functions | **4-Layer Spatial Canvas** (Functional → Structural → Code → Function) + **1D Traceback Ladder**: Strict visual budgets per screen so you can trace any function up to its cross-module callers without drawing a single spiderweb |
| **Pure static analysis lacks business meaning; pure LLM summaries hallucinate and go stale** | **Measured AST Skeleton + Fingerprint-Verified AI Notes**: Real AST facts (Python / TypeScript / JS) lock every edge; the Agent adds plain-language *"A relies on B to ..."* notes in your chat language that auto-flag stale the instant code shifts |
| **Dirty Vibe-Coding working trees** make you hesitate to `git commit` just to get a clean diff | **Non-Invasive Clean Baseline (`atlas_pin_baseline`)**: Pin the current working state as a fresh diff checkpoint without touching Git history |
| **Switching agents burns tokens all over again** re-explaining the same codebase | **Default Cross-Host Shared Project Library & Cache**: Out-of-the-box shared cache (`Modot-Atlas/shared-cache`) lets Antigravity and Codex reuse relative-path + fingerprint annotations automatically and preview each other's published graphs via the **Shared Projects** bar |

---

## ✨ Key Features

### 1. Change-Flow & Layered Change Maps + Cross-Worktree Repository Timeline
Whenever changes exist, Atlas opens directly on **Change Flow & Layered Change Maps** and separates *what kind of change* from *how big the blast radius is*:
- **Change Kind**: `behavior` (UX / business logic) · `fix` (bug fix) · `architecture` (structural refactor)
- **Impact Scale**: `local` (single module) · `cross_module` (multi-module) · `architectural` (high-impact / structural)

Small local changes focus cleanly on the Before → After behavior story without throwing a heavy skeleton in your face; larger edits unlock **4-layer Change Maps (drill changed modules → submodules → files → functions with added/removed edges only), prior-snapshot source viewing for removed symbols, and separate Turn Risk vs. Architecture Risk views** — plus a **Repository Timeline** that browses recorded turns across sibling Git worktrees (`repo:` scopes) with one-click return to your workspace.

### 2. Four-Layer Progressive Canvas (Functional → Structural → Code → Function)
Reads naturally **left (Entrypoints & UI) → right (Core Backbone → Engine & Infra)** with smooth **wheel zoom, drag-to-pan, and double-click drill-down**:
- **Functional Layer (4D)**: Top-level modules, capability pills, and plain-language *"A relies on B to ..."* edges. Test & verification folders fold cleanly into a bottom drawer.
- **Structural Layer (3D)**: Nested module container frame; high-fan-in shared utilities collapse into a dedicated **Shared Hub Bus**, while cross-module traffic routes cleanly to left/right **Exterior Portal Cards**.
- **Code Layer (2D)**: Log-scaled stroke weights and trunk wire budgets keep dense directories calm by default, lighting up full dependencies on hover/select.
- **Function Layer (1D)**: Draws **only intra-file calls** on canvas (zero spiderwebs). Selecting any symbol opens the **Traceback Ladder** in the Inspector (`Symbol → Functional Module → Peer Functional Module → Remote Caller`) with one-click cross-file jumps.

### 3. Battle-Tested on Dense Real-World Repositories
Hardened on real **1,100+ source-file / 9,300+ symbol** mixed Python + TypeScript monorepos:
- **Staged Progress Bar & Warm Cache**: Real-time phase progress during scans and refreshes, sub-second warm reopens, and automatic Windows CRLF → LF normalization to eliminate false diffs.
- **Dense-Repo Calm Controls**: Automatic 1D class method folding, 18-symbol core shelf with expandable overflow, on-demand per-file symbol loading (`fileSymbols`), and server-side whole-repo search (`/`).
- **Floating Canvas Dock, Resizable Inspector & Bilingual Dual-Theme UI**: Streamlined header + floating canvas controls maximize graph area, while the Inspector docks **right / bottom / floating** with drag-to-resize. Built on 100% semantic CSS tokens (automated zero-hardcoded-color gate, immune to dark host variable leakage), one-click Dark/Light (`☀ / ☾`) and Chinese/English (`中 / EN`, auto-syncing host locale), full keyboard navigation, and narrow-pane (`~520px`) overlay avoidance.

### 4. Built-In Agent Automation Loop (Rules + Skills + Hooks)
Atlas ships with everything your coding agent needs to stay in sync automatically:
- **Automatic Language Matching**: Chat in English and get English annotations, edge labels, and turn logs; chat in Chinese (or any other language) and it matches you automatically.
- **Resumable Full-Repo `/atlas-annotate-all`**: Plans missing/stale coverage from 4D down to 1D via `atlas_annotation_plan` and executes cleanly in resumable batches.
- **Automatic Turn Recording**: Bundled rules prompt agents to record substantive edits with `atlas_record_turn` (and the Antigravity lifecycle hook automatically injects the active worktree and nudges once if a code edit wasn't logged).

---

## 🔄 4-Layer Model & Vibe-Coding Loop

```mermaid
flowchart LR
  subgraph Layers["4-Layer Progressive Canvas (Left Entry → Right Dependencies)"]
    direction LR
    L4["Functional Layer (4D)<br/>Top Modules + 'A relies on B to ...'"]
    L3["Structural Layer (3D)<br/>Submodules + Hub Bus + Exterior Portals"]
    L2["Code Layer (2D)<br/>File Graph + Log-Scaled Wire Budget"]
    L1["Function Layer (1D)<br/>Intra-File Calls + Traceback Ladder"]
    L4 -->|"Drill Down"| L3 -->|"Drill Down"| L2 -->|"Drill Down"| L1
    L1 -.->|"Trace Up & Across: 1D → 4D → Peer 4D → 1D"| L4
  end
```

```mermaid
flowchart LR
  A["1. Pin Clean Baseline<br/>atlas_pin_baseline<br/>(Zero Git Commits)"] --> B["2. Agent Edits Code<br/>Multi-file Changes"]
  B --> C["3. Record Turn & Causality<br/>atlas_record_turn<br/>(Grouped by Topic)"]
  C --> D["4. Review in Atlas<br/>Change Flow + Bypass Risks + Symbol Diff"]
  D -->|"Fill semantic gaps"| E["5. Annotate 4D→1D<br/>atlas_annotate<br/>(Fingerprint-Verified)"]
  E -.->|"Auto refresh cue on completion"| D
```

---

## 🚀 Quick Start

### Prerequisites
- **Python 3.10+** (verified on Python 3.13)
- **Git** (for worktree discovery and `HEAD` / local `master` diffs; plain non-Git folders also work via `atlas_pin_baseline`)
- **Node.js + TypeScript (optional)**: Pass `--node` and `--typescript` to enable `.ts` / `.tsx` / `.js` / `.jsx` / `.mjs` / `.cjs` extraction

> [!TIP]
> **Zero-Config Cross-Host Sharing (Save Tokens)**: Staging scripts default automatically to a unified local shared cache (`$env:LOCALAPPDATA\Modot-Atlas\shared-cache` on Windows, `~/Library/Application Support/Modot-Atlas/shared-cache` on macOS, `~/.cache/Modot-Atlas/shared-cache` on Linux) so Antigravity and Codex share graphs and 4D→1D annotations out of the box. Override anytime with `--cache` or `MODOT_ATLAS_SHARED_CACHE`.

---

### Option 1: Install in Antigravity (Recommended)

See [atlas-mcp/plugins/antigravity/README.md](atlas-mcp/plugins/antigravity/README.md) for full details.

```powershell
# 1. Stage the plugin bundle (cache & output must live outside any scanned repo)
python atlas-mcp/plugins/antigravity/stage.py `
  --source . `
  --python 'C:\path\to\python.exe' `
  --git 'C:\path\to\git.exe' `
  --node 'C:\path\to\node.exe' `
  --typescript 'C:\path\to\typescript\lib\typescript.js' `
  --cache "$env:LOCALAPPDATA\Modot-Atlas\shared-cache" `
  --out "$env:LOCALAPPDATA\Modot-Atlas\plugins\antigravity" `
  --max-files 50000 --max-file-bytes 4194304

# 2. Validate strictly and install
agy plugin validate --strict "$env:LOCALAPPDATA\Modot-Atlas\plugins\antigravity"
agy plugin install "$env:LOCALAPPDATA\Modot-Atlas\plugins\antigravity"
```

<details>
<summary>Advanced flags: sidebar session switcher & parent-to-child repo mapping</summary>

- `--agy <path-to-agy.exe>`: Enables the sidebar picker to browse and switch across all active local Antigravity chats and worktrees.
- `--workspace-repository <parent-dir> <nested-git-repo>`: Maps a non-Git parent workspace directly to a nested Git checkout so annotations and turn logs bind cleanly.

</details>

---

### Option 2: Install in Codex Desktop

See [atlas-mcp/plugins/codex/README.md](atlas-mcp/plugins/codex/README.md) for full details.

```powershell
# 1. Stage a local marketplace (--session-project follows each chat's active worktree)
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

# 2. Register the marketplace and install (restart Codex to load)
codex plugin marketplace add "$env:LOCALAPPDATA\Modot-Atlas\plugins\codex-marketplace"
codex plugin add modot-atlas@modot-atlas-local
```

---

### Option 3: Try the Bundled Example Project

```powershell
$atlasCache = Join-Path $env:TEMP ('modot-atlas-demo-' + [guid]::NewGuid().ToString('N'))
python atlas-mcp/run_atlas.py `
  --project atlas-mcp/example `
  --cache $atlasCache `
  --max-files 100 --max-file-bytes 1048576 `
  --mcp-app codex
```

---

## 💬 How to Use It — Just Say…

Once installed, interact naturally inside any project chat:

| Goal | What to Say / Click | What Atlas Does |
|---|---|---|
| Open the interactive graph | *"Open the Atlas graph for this repo"* or click **Atlas** in the sidebar | Calls `atlas_show_graph`, opening Change Flow (if modified) or 4D Overview |
| Reset a noisy working tree | *"Pin the current state as a clean baseline"* or click **Pin Baseline** | Calls `atlas_pin_baseline` without touching Git commits |
| Explain the whole repository | Run `/atlas-annotate-all` or click **Annotate All 4 Layers** | Uses `atlas_annotation_plan` to annotate 4D → 1D in resumable batches |
| Explain a single module/file/function | Click **Annotate this node** on any card or Inspector | Sends a focused, low-token annotation task for just that target |
| Preview graphs published by another host | Click **Shared Projects** in the top sub-bar and pick a repo | Previews graphs and full semantic notes published by Antigravity or Codex, with live polling and one-click checkout path copy |
| Inspect a turn, batch, or `master` diff | Switch scopes in the top timeline dropdown | Updates Change Flow, module badges, blast radius, and symbol diffs in lockstep |

---

## 🧰 MCP Tools & Bundled Components

### Model-Facing MCP Tools (5 Lean Tools)

| Tool | Purpose |
|---|---|
| `atlas_show_graph` | Scan or incrementally open the interactive 4D→1D graph for the active worktree (or child repo) and report annotation coverage |
| `atlas_annotate` | Store or clear verified 1D–4D semantic notes (`module`, `relation`, `submodule`, `file`, `symbol`) bound to structural/symbol fingerprints |
| `atlas_annotation_plan` | Inventory missing and stale items from 4D down to 1D and return resumable annotation batches |
| `atlas_pin_baseline` | Snapshot the current working tree as a clean diff checkpoint without creating a Git commit |
| `atlas_record_turn` | Archive the current coding turn into the turn ledger (kind, before/after summary, causal change flows, and risks) |

> Pagination, on-demand `fileSymbols`, full-repo search, diffs, async scan progress, and cross-host shared-project browsing (`atlas_list_shared_projects` / `atlas_open_shared_project` / `atlas_read_shared_project_page` / `atlas_search_shared_project`) all run through `app`-only tools so they never bloat model context.

### Bundled Rules & Skills
- **Rules**: [`AGENTS.md`](atlas-mcp/plugins/shared/AGENTS.md) — language alignment, baseline pinning, post-edit turn logging, and incremental 4-layer annotation conventions.
- **Skills**: [`atlas-annotate`](atlas-mcp/plugins/shared/skills/atlas-annotate/SKILL.md) (incremental architecture & relation annotation) and [`atlas-annotate-all`](atlas-mcp/plugins/shared/skills/atlas-annotate-all/SKILL.md) (resumable full-repo 4D→1D pass).

---

## ♻️ Cross-Host Shared Project Library & Annotation Cache

Full-repo 4D→1D annotations are valuable — Atlas ships with a built-in cross-host project library ([`shared_projects.py`](atlas-core/atlas_core/shared_projects.py)) so graphs and semantic notes are **generated once, reused everywhere, and previewable across hosts**:

```text
<shared_cache_root>/
└── sha256(normcase(repo_root_path))/
    ├── annotations.json        # Portable relative-path + struct:/sym: 4-layer annotations
    └── shared-graph-v1.jsonl   # Published cross-host graph package (process-locked)
```

- **Shared by Default**: `shared_cache_root()` automatically resolves to a unified local directory (`%LOCALAPPDATA%\Modot-Atlas\shared-cache` on Windows; overridable via `MODOT_ATLAS_SHARED_CACHE` or `--cache`), so Antigravity and Codex share data out of the box with zero manual setup.
- **Cross-Host Preview & Warm Start**: Every repository opened in one host publishes to the shared library. From another host, click **Shared Projects** in the sub-bar to inspect its graph and semantic notes immediately, watch live updates, and copy the checkout path; opening the same repo in its live worktree also renders the shared preview immediately while verifying live changes in the background.
- **Cross-Worktree Annotation Inheritance & Anti-Jitter Fingerprints**: Sibling worktrees and branches of the same repository inherit shared base annotations automatically while keeping local overrides; drift-tolerant structural and call-baseline verification prevents false staleness on comment/formatting edits while catching genuine call switches accurately, backed by overview fast-path caching and batched streaming UTF-8 symbol serialization.

---

## 🛡️ Architecture & Security

### Repository Layout

```text
modot-atlas/
├── atlas-core/        # Headless static analysis & graph engine (zero UI / host coupling)
│   └── atlas_core/
│       ├── engine.py            # Incremental scanning, warm cache, CRLF→LF normalization, progress hooks
│       ├── python_extractor.py  # Python AST symbols, calls, entrypoints, side effects & docstrings
│       ├── ts_extractor.py      # Persistent TypeScript/JS compiler worker (Node & Electron)
│       ├── clustering.py        # L→R hierarchical clustering, hub detection & exterior portals
│       ├── graph.py             # 4-layer projection, change-flow inference, impact scale & bypass risks
│       ├── annotations.py       # Fingerprint-verified 4-layer AnnotationStore
│       ├── shared_projects.py   # Cross-host shared cache root, process locks & shared graph library
│       ├── turns.py             # Agent TurnLedger & non-invasive baseline checkpoints
│       ├── boundaries.py        # Module rules, secret-file filtering & symlink/traversal guards
│       └── git_compare.py       # Local Git HEAD / master snapshots & unified diffs
├── atlas-mcp/         # Pure MCP App server, Antigravity & Codex adapters, plugin staging scripts
├── atlas-ui/          # Zero-dependency spatial canvas (viewer.js / viewer.css / mcp-app.js)
└── tools/             # 135 automated tests (112 Python + 23 Node viewer, change-map, bilingual & CSS gates)
```

### Local-First Security Guarantees
- **100% Local Analysis**: Source scanning, AST extraction, Git comparison, and caching run strictly on your machine — Atlas makes zero outbound network calls.
- **Boundary & Secret Protection**: Rejects common credential files, symlink escapes, and path traversal; enforces that all cache directories live outside the scanned repository.
- **Zero `.innerHTML`**: The entire UI is built with safe DOM APIs and enforced continuously by automated tests.

---

## 🧪 Development & Testing

Run the full test suite from the repository root (Python core, MCP protocol, chat catalogs, interactive viewer, and zero-hardcoded-color CSS gate):

```powershell
# Optional: point to real Node & TypeScript compiler to run all TS/JS tests with zero skips
$env:MODOT_ATLAS_NODE = 'C:\Program Files\nodejs\node.exe'
$env:MODOT_ATLAS_COMPILER = 'C:\path\to\typescript\lib\typescript.js'

# 1. Viewer UI, MCP App bridge, layered change maps, bilingual zero-CJK & dual-theme gate (23/23)
node --test tools/test_atlas_viewer.mjs

# 2. Core engine, 4-layer graph, change maps, shared library, turn ledger & MCP server tests (112 tests)
python -X utf8 -B -m unittest discover -s tools -p "test_atlas_*.py" -v
```

---

## 🔗 About Modot (Parent Project)

**Modot Atlas was built as part of [Modot (`lq755467102-art/my-agent`)](https://github.com/lq755467102-art/my-agent) — a lightweight, customizable, local-first desktop coding agent.**

If you enjoy Atlas's transparent review workflow and local-first architecture, check out **Modot**:
- **Bring Your Own Model & Folder**: Connect any OpenAI-compatible model, pick any local project folder (Git optional), and let Modot read code, edit files, and run verification checks.
- **Built-In Code Workroom**: Inspect the exact files, line-level diffs, and command outputs your agent is working on — and keep editing side by side.
- **Hackable by Design**: Customize behavior starting from simple Markdown skill files, custom tools, selective memory, and delegated subagents.
- **Native Atlas Integration**: Modot embeds Atlas directly as a first-class built-in app with a dedicated background annotation sidecar and one-click jumps from graph symbols straight into the Workroom editor.

👉 **Explore Modot**: [https://github.com/lq755467102-art/my-agent](https://github.com/lq755467102-art/my-agent)

---

## 📄 License

Released under the [MIT License](LICENSE).
