# 在本机 Codex 安装 Modot Atlas

这个目录提供 Codex 本地插件的清单和生成脚本。插件可以跟随各条聊天的工作树，也可以固定读取指定的项目。Atlas 源码、Python 和可选的 TypeScript 运行时应放在长期保留的位置，插件会按生成时的路径启动这些组件，并把缓存写到检出目录外。清单使用 Codex 支持的兼容布局 `.codex-plugin/plugin.json` 和 `.mcp.json`。

在项目聊天中使用时，生成插件的参数改用 `--session-project --git $Git`，省略 `--project`。打开项目聊天，在右侧内容区的新建标签菜单中选择「Atlas 图谱」。Codex 直接发起读取，即使从工作树的子目录开始也能定位检出根。MCP 配置保留宿主默认的工作目录。图内「Git 变更」显示实际检出路径及暂存、未暂存和未跟踪的文件。「刷新图谱」会重读工作树和 Git 状态。

左侧常驻入口支持从本机已保存的 Codex 聊天中选择会话。选中会话后，Atlas 自动打开该会话正在使用的工作树。该工作树排在首位，其他工作树按各自检出的提交时间排序，也可以手动切换。工作树图谱扫描 Python、JavaScript、TypeScript 和图谱所需的配置文件。运行日志等文件仍按现有规则出现在「Git 变更」中。生成插件时可以用 `--codex $Codex` 指定本机 Codex 可执行程序，省略时会尝试从 `PATH` 查找。Atlas 通过 Codex App Server 读取聊天名称和检出目录。使用自定义 Codex 数据目录时，可在生成插件时传入 `--codex-home`，也可以沿用生成时的 `CODEX_HOME`。选定后的图谱刷新沿用该检出。已有本地市场更新版本后重装插件可换到新清单。

若某棵工作树的顶层目录存放大量临时源码副本，可以在本机生成插件时用 `--skip-untracked-under` 指定该目录的绝对路径。仅该工作树的图谱会跳过目录中的未跟踪文件，已跟踪文件及 Git 变更仍可查看。

用 `--respect-git-ignore-for` 指定工作树的绝对路径，可让该处图谱沿用 Git 的忽略规则。已跟踪的源码和未忽略的新源码照常进入图谱，刷新时会重新读取现行规则。可与 `--skip-untracked-under` 一起使用。

工作树图谱先分块读取架构，展开符号或 Git 变更时再读取对应数据。重开会话时先显示该工作树上次保存的图谱，随后核对变化并读取需要更新的文件。图谱和更新用的源码索引保存在本机缓存目录。侧栏默认选择会话正在用的工作树，其他检出放在「其他工作树」。点「与 master 比较」可以看当前工作树相对本地 `master` 的文件和关系差异。续读使用所选工作树和图谱版本。更新插件后，已打开的 Atlas 可能仍连接旧进程，可退出并重新打开 Codex 以加载新版。

示例先绑定 Atlas 随附项目。下面的 PowerShell 变量由本机安装位置决定。省略 Node.js 和 TypeScript 两个参数时，Atlas 仍可扫描这份样例中的 Python 文件。

```powershell
& $AtlasPython .\atlas-mcp\plugins\codex\stage.py --source $AtlasSource --python $AtlasPython `
  --project (Join-Path $AtlasSource 'atlas-mcp/example') --cache $AtlasCache `
  --out $LocalMarketplace --max-files 100 --max-file-bytes 1048576 `
  --node $Node --typescript $TypeScriptCompiler
codex plugin marketplace add $LocalMarketplace
codex plugin add modot-atlas@modot-atlas-local
```

`$LocalMarketplace` 应指向已有父目录下的新目录。`$AtlasCache` 和插件清单都放在被扫描项目之外。重新绑定时，用另一个明确指定的项目重新生成包。生成的清单含本机路径，适合保存在本机。

插件提供独立的 `modot_atlas_app` 服务。在支持 MCP Apps 的聊天中，可让模型用该服务的 `atlas_show_graph` 打开图谱，并在组件内请求全屏。插件的 `atlas_home` 工具为支持 OpenAI MCP Extensions 的宿主声明常驻侧栏入口。在仅支持工具调用的客户端，可以用同一 `runId` 调用 `atlas_scan_delta` 和 `atlas_open_view`，在宿主仍运行时打开返回的本机网页。

链接中的本机令牌和图谱运行由同一个 MCP 进程持有。常驻入口和聊天内渲染要分别在目标桌面版本核对。 [本地插件安装](https://developers.openai.com/plugins/build/plugins) · [MCP Apps 界面](https://developers.openai.com/plugins/build/chatgpt-ui) · [侧栏入口](https://developers.openai.com/plugins/build/extensions)
