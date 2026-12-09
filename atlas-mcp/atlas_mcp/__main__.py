"""Standalone entry point for a project-scoped Atlas server."""

import argparse
import json
import os
from pathlib import Path
from shutil import which
import sys
from threading import Event


ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "atlas-core"))

from atlas_core.engine import AtlasEngine, ScanLimits
from atlas_core.ts_extractor import TypeScriptExtractor

from .antigravity_catalog import AntigravityCatalog
from .app import AtlasApp
from .codex_catalog import CodexCatalog
from .http_viewer import LocalServer
from .protocol import Protocol, serve_stdio
from .service import AtlasService
from .worktree import WorktreeGraphs


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    scope = parser.add_mutually_exclusive_group(required=True)
    scope.add_argument("--project", type=Path)
    scope.add_argument("--session-project", action="store_true",
                       help="Use the worktree of the host's active chat")
    parser.add_argument("--cache", type=Path, required=True)
    parser.add_argument("--max-files", type=int, required=True)
    parser.add_argument("--max-file-bytes", type=int, required=True)
    parser.add_argument("--node", default=os.environ.get("MODOT_ATLAS_NODE"))
    parser.add_argument("--typescript", default=os.environ.get("MODOT_ATLAS_COMPILER"))
    parser.add_argument("--git", default=os.environ.get("HARNESS_GIT"))
    parser.add_argument("--codex", help="Codex executable for the sidebar's local chat picker")
    parser.add_argument("--agy", help="Antigravity CLI executable for the sidebar's local chat picker")
    parser.add_argument("--workspace-repository", action="append", nargs=2, type=Path, default=[],
                        metavar=("WORKSPACE", "CHECKOUT"),
                        help="An explicit Git checkout choice for an Antigravity folder workspace")
    parser.add_argument("--skip-untracked-under", type=Path,
                        help="Absolute top-level directory to scan only when tracked in its own checkout")
    parser.add_argument("--respect-git-ignore-for", type=Path,
                        help="Apply Git ignore rules to untracked graph inputs for this absolute checkout")
    parser.add_argument("--receipts", type=Path)
    parser.add_argument("--mcp-app", choices=("antigravity", "codex"))
    parser.add_argument("--transport", choices=("stdio", "http"), default="stdio")
    parser.add_argument("--port", type=int, default=0)
    args = parser.parse_args(argv)
    if args.session_project and (not args.mcp_app or args.transport != "stdio" or args.receipts):
        parser.error("--session-project requires a desktop stdio app without a receipt exporter.")
    if args.codex and (not args.session_project or args.mcp_app != "codex"):
        parser.error("--codex requires the Codex session-project app.")
    if args.agy and (not args.session_project or args.mcp_app != "antigravity"):
        parser.error("--agy requires the Antigravity session-project app.")
    if args.workspace_repository and (not args.agy or any(
            not path.is_absolute() for pair in args.workspace_repository for path in pair
    )):
        parser.error("--workspace-repository requires --agy and absolute workspace and Git checkout paths.")
    for flag, directory in (("--skip-untracked-under", args.skip_untracked_under),
                            ("--respect-git-ignore-for", args.respect_git_ignore_for)):
        if directory and (not args.session_project or not directory.is_absolute()):
            parser.error(f"{flag} requires the session-project app and an absolute directory.")
    if bool(args.node) != bool(args.typescript):
        parser.error("Provide both --node and --typescript to enable the TypeScript extractor.")
    try:
        limits = ScanLimits(args.max_file_bytes, args.max_files)
        extractor = TypeScriptExtractor(args.node, args.typescript) if args.node else None
    except (OSError, ValueError) as error:
        parser.error(str(error))
    viewer = None
    catalog = None
    worktrees = None

    def make_service(project):
        return AtlasService(AtlasEngine(project, args.cache, limits, typescript=extractor,
                                        code_only=args.session_project),
                            git=args.git, receipts=args.receipts)

    try:
        ui_root = ROOT / "atlas-ui"
        if args.session_project:
            args.git = args.git or which("git")
            if not args.git:
                parser.error("Provide --git to open a chat worktree.")
            bindings = args.cache / "worktree-bindings" if args.mcp_app == "antigravity" else None
            worktrees = WorktreeGraphs(
                args.git, make_service, bindings=bindings,
                skip_untracked_under=args.skip_untracked_under.resolve() if args.skip_untracked_under else None,
                respect_git_ignore_for=args.respect_git_ignore_for.resolve() if args.respect_git_ignore_for else None,
            )
            catalog_options = {}
            if args.codex:
                catalog = CodexCatalog(args.codex, args.git)
                catalog_options["codex_catalog"] = catalog
            elif args.agy:
                workspace_repositories = {}
                for workspace, checkout in args.workspace_repository:
                    workspace_repositories.setdefault(workspace, []).append(checkout)
                catalog = AntigravityCatalog(
                    args.agy, args.git, workspace_repositories=workspace_repositories,
                    annotations=Path.home() / ".gemini" / "antigravity" / "annotations", bindings=bindings,
                )
                catalog_options["antigravity_catalog"] = catalog
            app = AtlasApp(None, ui_root, args.mcp_app, worktrees=worktrees, **catalog_options)
            serve_stdio(Protocol(None, app))
            return 0
        service = make_service(args.project)
        app = AtlasApp(service, ui_root, args.mcp_app) if args.mcp_app else None
        protocol = Protocol(service, app)
        viewer = LocalServer(service.view_data, service.source_data, ui_root=ui_root,
                             protocol=protocol if args.transport == "http" else None, port=args.port)
        service.viewer = viewer
        if args.transport == "stdio":
            serve_stdio(protocol)
        else:
            viewer.start()
            print(json.dumps({"url": viewer.mcp_url, "token": viewer.mcp_token}), flush=True)
            Event().wait()
    except KeyboardInterrupt:
        return 0
    except (OSError, ValueError) as error:
        parser.error(str(error))
    finally:
        if viewer is not None:
            viewer.close()
        if catalog is not None:
            catalog.close()
        if worktrees is not None:
            worktrees.close()
        if extractor is not None:
            extractor.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
