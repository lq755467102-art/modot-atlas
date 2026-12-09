"""Stage the local Antigravity plugin for the checkout of each chat."""

import argparse
import json
import os
from pathlib import Path
import shlex
import shutil


SERVER_KEY = "atlas"
PLUGIN_VERSION = "0.1.6"
RUNNER = "atlas-mcp/run_atlas.py"
HOOK = "atlas-mcp/atlas_mcp/antigravity_hook.py"
TOOLS = (
    "atlas_show_graph", "atlas_read_graph", "atlas_read_source", "atlas_refresh_graph", "atlas_home",
    "atlas_read_graph_page", "atlas_update_worktree", "atlas_compare_master",
)


def existing_file(path):
    resolved = path.resolve(strict=True)
    if not resolved.is_file():
        raise ValueError(f"Expected a file: {path}")
    return resolved


def save_json(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def hook_command(python, server, cache):
    hook = f"source/{HOOK}"
    if os.name == "nt":
        return f'"{python.as_posix()}" -E -B -s "{hook}" --server {server} --cache "{cache.as_posix()}"'
    return shlex.join([str(python), "-E", "-B", "-s", hook, "--server", server, "--cache", str(cache)])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True, help="Atlas source root")
    parser.add_argument("--python", type=Path, required=True, help="Python executable")
    parser.add_argument("--cache", type=Path, required=True, help="Atlas data directory outside project checkouts")
    parser.add_argument("--out", type=Path, required=True, help="New directory for the Antigravity plugin")
    parser.add_argument("--max-files", type=int, required=True)
    parser.add_argument("--max-file-bytes", type=int, required=True)
    parser.add_argument("--git", type=Path, help="Git executable, or use Git from PATH")
    parser.add_argument("--node", type=Path)
    parser.add_argument("--typescript", type=Path, help="TypeScript's typescript.js with its installed dependencies")
    parser.add_argument("--skip-untracked-under", type=Path)
    parser.add_argument("--respect-git-ignore-for", type=Path)
    parser.add_argument("--agy", type=Path, help="Trusted Antigravity CLI for local chat discovery")
    parser.add_argument("--workspace-repository", action="append", nargs=2, type=Path, default=[],
                        metavar=("WORKSPACE", "CHECKOUT"))
    args = parser.parse_args()

    try:
        source = args.source.resolve(strict=True)
        cache = args.cache.resolve()
        package = args.out.resolve()
        python = existing_file(args.python)
        if bool(args.node) != bool(args.typescript):
            raise ValueError("Supply both --node and --typescript for TypeScript scanning.")
        if min(args.max_files, args.max_file_bytes) < 1:
            raise ValueError("Atlas scan limits must be positive.")
        launch = [
            "-E", "-B", "-s", f"${{PLUGIN_ROOT}}/source/{RUNNER}",
            "--session-project", "--mcp-app", "antigravity", "--cache", str(cache),
            "--max-files", str(args.max_files), "--max-file-bytes", str(args.max_file_bytes),
        ]
        if args.git:
            launch.extend(["--git", str(existing_file(args.git))])
        enabled = TOOLS
        if args.agy:
            launch.extend(["--agy", str(existing_file(args.agy))])
            enabled += ("atlas_list_chats", "atlas_list_worktrees", "atlas_open_worktree")
        if args.workspace_repository and not args.agy:
            raise ValueError("--workspace-repository requires --agy.")
        for workspace, checkout in args.workspace_repository:
            launch.extend(["--workspace-repository", str(workspace.resolve(strict=True)),
                           str(checkout.resolve(strict=True))])
        if args.node:
            launch.extend(["--node", str(existing_file(args.node)),
                           "--typescript", str(existing_file(args.typescript))])
        for flag, path in (("--skip-untracked-under", args.skip_untracked_under),
                           ("--respect-git-ignore-for", args.respect_git_ignore_for)):
            if path is not None:
                launch.extend([flag, str(path.resolve())])
        assets = (RUNNER, "atlas-ui/living.js", "atlas-ui/living.css", "atlas-ui/mcp-app.js", "LICENSE")
        for asset in (*assets, HOOK):
            existing_file(source / asset)
        package.mkdir(parents=True)

        bundled_source = package / "source"
        for directory in ("atlas-core/atlas_core", "atlas-mcp/atlas_mcp"):
            shutil.copytree(source / directory, bundled_source / directory,
                            ignore=shutil.ignore_patterns("__pycache__", "*.pyc"))
        for asset in assets:
            destination = bundled_source / asset
            destination.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(source / asset, destination)

        template = Path(__file__).parent
        manifest = json.loads((template / "plugin.json").read_text(encoding="utf-8"))
        manifest["version"] = PLUGIN_VERSION
        server = f"{manifest['name']}_{SERVER_KEY}"
        save_json(package / "plugin.json", manifest)
        save_json(package / "mcp_config.json", {"mcpServers": {SERVER_KEY: {
            "command": str(python), "args": launch, "enabledTools": enabled,
        }}})
        save_json(package / "hooks.json", {"atlas-worktree": {"PreToolUse": [{
            "matcher": f"^(call_mcp_tool|mcp_{server}_atlas_show_graph)$",
            "hooks": [{"type": "command", "command": hook_command(python, server, cache)}],
        }]}})
        shutil.copyfile(template / "README.md", package / "README.md")
    except (OSError, ValueError) as error:
        parser.error(str(error))

    print(package)


if __name__ == "__main__":
    main()
