# Atlas 图谱

在 Antigravity 打开项目会话后，可以请 Agent 打开当前会话的 Atlas 图谱。使用项目原目录或独立工作树时，Atlas 会按宿主给出的检出目录读取代码。图谱打开后可以查看符号、对应版本的源码和调用关系，也可以刷新当前图谱。

## 生成本地插件包

在 Atlas 源码根目录运行。把示例里的 Python、Git 和安装用目录换成本机实际路径。输出目录需要是一个新目录，缓存放在各项目检出目录之外。

```powershell
& 'C:/tools/python/python.exe' atlas-mcp/plugins/antigravity/stage.py `
  --source . `
  --python 'C:/tools/python/python.exe' `
  --git 'C:/tools/git/cmd/git.exe' `
  --cache 'C:/atlas-local/cache' `
  --out 'C:/atlas-local/modot-atlas-graph' `
  --max-files 500 --max-file-bytes 1048576
```

Git 已在 Antigravity 的 `PATH` 上时可以省略 `--git`。需要 TypeScript 解析时同时传入 `--node <Node.js 可执行文件>` 和 `--typescript <typescript.js 路径>`。

```powershell
agy plugin validate --strict 'C:/atlas-local/modot-atlas-graph'
agy plugin install 'C:/atlas-local/modot-atlas-graph'
```

在 Antigravity 的 Customizations → Installed 中确认 Atlas 和随包 Hook 已启用。已经打开的客户端如果没有加载新版，可以重开后再检查。

## 在聊天里打开图谱

选定项目原目录或工作树，发送「打开这条会话当前检出的 Atlas 图谱」。插件需要宿主提供这个会话的目录。

配置 `--agy <Antigravity CLI 路径>` 后，左侧「Atlas 图谱」会列出本机未归档会话的名称、更新时间和工作目录。选择会话后，Atlas 自动打开宿主明确提供的检出目录。若宿主只返回非 Git 的项目目录，可以在生成插件时用 `--workspace-repository <项目目录> <代码检出目录>` 提供候选。首次需要选择，之后可恢复这条会话上次打开且仍可用的检出。旧版配置仍可以从左侧重开已保存的图。

源码目录和缓存路径属于本机配置。移动本机 Python、Git 或缓存目录后，按新路径重新生成插件包并安装。
