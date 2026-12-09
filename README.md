# Modot Atlas

Atlas 把代码目录变成可浏览的图谱。你可以从项目架构下钻到符号、调用关系和源码，也可以查看当前 Git 工作树的变更、与本地 master 的差异。

图谱引擎和界面共用一套源码。Codex 和 Antigravity 通过各自的宿主适配器取得会话目录，再由 Atlas 打开对应的工作树。会话选择和工作树切换都在图谱里完成，具体入口取决于宿主支持的能力。Modot 的原生入口和会话回执集成由 Modot 主仓库维护。

## 开始使用

- [Codex 桌面插件](atlas-mcp/plugins/codex/README.md)
- [Antigravity 桌面插件](atlas-mcp/plugins/antigravity/README.md)
- [示例项目](atlas-mcp/example)

独立服务用 Python 运行，已用 Python 3.13 验证。Git 用于定位工作树和比较差异。要分析 JavaScript 和 TypeScript，请另备 Node.js 和 TypeScript 编译器，并给启动命令同时传入 --node 和 --typescript。分析和缓存都在本机进行。

在仓库根目录用 PowerShell 启动示例的 MCP 服务。

    $atlasCache = Join-Path $env:TEMP ('modot-atlas-demo-' + [guid]::NewGuid().ToString('N'))
    python atlas-mcp/run_atlas.py --project atlas-mcp/example --cache $atlasCache --max-files 100 --max-file-bytes 1048576

默认用标准输入输出与 MCP 客户端通信。核心回归可独立运行。

    python -m unittest discover -s tools -p "test_atlas_*.py"

设置 MODOT_ATLAS_NODE 和 MODOT_ATLAS_COMPILER 可运行真实 TypeScript 解析用例。设置 MODOT_ATLAS_ELECTRON 可运行 Electron 图谱界面用例。

## 源码

- atlas-core 提供本地扫描、符号解析和关系计算。
- atlas-ui 提供图谱界面。
- atlas-mcp 提供 MCP 服务、桌面宿主适配和打包脚本。

[MIT 许可证](LICENSE)
