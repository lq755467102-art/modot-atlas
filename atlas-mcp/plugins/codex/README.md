# 在本机 Codex 安装 Modot Atlas

这个目录提供 Codex 本地 MCP App 插件清单与生成脚本，支持跟随各条聊天的工作树（`--session-project`），也可以固定读取指定项目（`--project`）。

## 跟随工作树使用

生成插件时传入 `--session-project --git $Git`（省略 `--project`）。打开项目聊天后，在内容区新建标签选择「Atlas 图谱」，或在左侧常驻入口从本机 Codex 聊天中选择会话与工作树。

在 Atlas 点「共享项目」可预览其他本机宿主已经保存的图谱和白话，也能复制实际检出目录。各宿主默认使用同一缓存目录。Windows 默认值是 `%LOCALAPPDATA%/Modot-Atlas/shared-cache`，通过 `--cache` 可明确指向另一个共用位置。

- 界面提供统一搜索（同时定位板块、文件与符号）、L1→L2→L3 调用与源码追踪、统一「改动 / 对比 master」侧栏与 unified diff 查看。
- 模型可调用 `atlas_show_graph` 打开图谱，也可调用 `atlas_annotate` 为真实模块或文件记录简短说明（随源码指纹自动标脏）。
- 生成插件时可选 `--codex` / `--codex-home` 启用侧栏会话列表；可选 `--skip-untracked-under <目录>` 跳过特定顶层目录中的未跟踪临时文件；可选 `--respect-git-ignore-for <工作树>` 沿用 Git 忽略规则。

## 生成示例本地市场

```powershell
& $AtlasPython .\atlas-mcp\plugins\codex\stage.py --source $AtlasSource --python $AtlasPython `
  --project (Join-Path $AtlasSource 'atlas-mcp/example') --cache $AtlasCache `
  --out $LocalMarketplace --max-files 100 --max-file-bytes 1048576 `
  --node $Node --typescript $TypeScriptCompiler
codex plugin marketplace add $LocalMarketplace
codex plugin add modot-atlas@modot-atlas-local
```

`$LocalMarketplace` 需指向新目录，`$AtlasCache` 与插件清单都应放在被扫描项目之外。更新插件后，重启 Codex 以加载新进程。
