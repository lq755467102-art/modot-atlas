# Atlas 图谱（Antigravity 插件）

在 Antigravity 打开项目会话后，可以请 Agent 打开当前会话的 Atlas 图谱。使用项目原目录或独立工作树时，Atlas 会按宿主给出的检出目录读取代码；打开后可浏览模块与文件调用关系、源码、Git 变更与 `master` 差异，也可以请 Agent 调用 `atlas_annotate` 为模块或文件补充简短说明（源码变动时会自动标为待更新）。

在 Atlas 点「共享项目」可直接预览其他本机宿主已保存的图谱和白话，点「复制路径」取到实际检出目录。平时省略 `--cache` 即与其他宿主共用默认目录。Windows 默认值是 `%LOCALAPPDATA%/Modot-Atlas/shared-cache`。

## 生成本地插件包

在 Atlas 源码根目录运行，把示例里的 Python、Git 和安装目录换成本机实际路径。输出目录需要是一个新目录，缓存放在项目检出目录之外。

```powershell
& 'C:/tools/python/python.exe' atlas-mcp/plugins/antigravity/stage.py `
  --source . `
  --python 'C:/tools/python/python.exe' `
  --git 'C:/tools/git/cmd/git.exe' `
  --out 'C:/atlas-local/modot-atlas-graph' `
  --max-files 500 --max-file-bytes 1048576
```

Git 已在 `PATH` 上时可省略 `--git`。需要 TypeScript 解析时同时传入 `--node` 与 `--typescript`。

```powershell
agy plugin validate --strict 'C:/atlas-local/modot-atlas-graph'
agy plugin install 'C:/atlas-local/modot-atlas-graph'
```

在 Antigravity 的 Customizations → Installed 中确认 Atlas 和随包 Hook 已启用。

## 在聊天与侧栏中使用

- 在项目会话里发送「打开当前检出的 Atlas 图谱」，由随包 Hook 将当前工作树传给 Atlas。
- 配置 `--agy <Antigravity CLI 路径>` 后，左侧「Atlas 图谱」可列出本机未归档会话与工作树并直接切换；若宿主仅提供非 Git 的文件夹工作区，可在打包时通过 `--workspace-repository <项目目录> <代码检出目录>` 指定候选检出。
- 移动本机 Python、Git 或缓存目录后，按新路径重新运行 `stage.py` 并重新安装插件。
