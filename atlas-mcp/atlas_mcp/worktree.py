"""MCP App graph runs for the Git checkout selected by the desktop host."""

from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from hashlib import sha256
import json
import os
from pathlib import Path, PurePosixPath
import re
import subprocess
from tempfile import NamedTemporaryFile
from threading import Lock
from uuid import uuid4

from atlas_core.boundaries import is_excluded, project_root
from atlas_core.engine import cache_directory

from .antigravity_hook import persist_worktree_binding
from .master_compare import comparison_diff, comparison_rows, master_snapshot
from .service import AtlasService, ServiceError


PAGE_SECTIONS = ("architecture", "symbols", "gitChanges", "source", "diff")
# The section is ASCII JSON. Each nested character occupies at most two wire
# bytes, keeping the content below Codex's 16 MiB JSON-RPC line limit.
_PAGE_CHARS = 4 * 1024 * 1024


def _git(git, cwd, *args):
    try:
        return subprocess.run(
            [git, "--no-optional-locks", "-C", str(cwd), *args],
            capture_output=True, check=False,
        )
    except OSError as error:
        raise ServiceError("无法启动 Git 来读取当前工作树。") from error


def _checkout(git, cwd):
    result = _git(git, cwd, "rev-parse", "--show-toplevel")
    if result.returncode:
        raise ServiceError("请在使用 Git 工作树的聊天中打开 Atlas 图谱。")
    return project_root(result.stdout.decode("utf-8").rstrip("\r\n"))


def _git_changes(git, root):
    result = _git(git, root, "status", "--porcelain=v1", "-z", "--untracked-files=all")
    if result.returncode:
        raise ServiceError("Git 无法读取当前工作树的变更。")
    records = iter(result.stdout.decode("utf-8").split("\0"))
    changes = []
    for record in records:
        if not record:
            continue
        status, path = record[:2], record[3:]
        previous = next(records) if "R" in status or "C" in status else None
        # Git marks an untracked nested checkout with a trailing slash. Keep it in the receipt.
        if not is_excluded(path.removesuffix("/")):
            entry = {"path": path, "status": status}
            if previous and not is_excluded(previous.removesuffix("/")):
                entry["previousPath"] = previous
            changes.append(entry)
    return changes


def _graph_walk_filter(git, root, directory, *, respect_git_ignore, changes):
    prefix = directory.name if directory is not None and directory.parent == root else None
    if not respect_git_ignore and prefix is None:
        return None
    pathspec = ("--", f":(top,literal){prefix}") if not respect_git_ignore else ()
    result = _git(git, root, "ls-files", "--cached", "-z", *pathspec)
    if result.returncode:
        raise ServiceError("Git 无法读取图谱需要保留的已跟踪文件。")

    def normalized(path):
        return os.path.normcase(path).replace(os.sep, "/")

    prefix = normalized(prefix) if prefix is not None else None

    def skips_untracked(path):
        return prefix is not None and (path == prefix or path.startswith(prefix + "/"))

    paths = result.stdout.decode("utf-8").split("\0")
    if respect_git_ignore:
        # Git status already applied the checkout's ignore rules to these paths.
        paths.extend(row["path"].removesuffix("/") for row in changes
                     if row["status"] == "??" and not skips_untracked(normalized(row["path"])))
    kept = {normalized(path) for path in paths if path}
    directories = {parent.as_posix() for path in kept for parent in PurePosixPath(path).parents}
    kept.update(directories)

    def in_scope(path):
        path = normalized(path)
        return path in kept or (not respect_git_ignore and not skips_untracked(path))

    return in_scope


@dataclass
class WorktreePages:
    active_id: str
    frames: dict
    git_changes: list
    revision: str = field(default_factory=lambda: uuid4().hex)
    sections: dict = field(default_factory=dict)


@dataclass
class WorktreeGraph:
    service: AtlasService
    git_changes: list = field(default_factory=list)
    pages: WorktreePages | None = None
    comparison: dict | None = None


def _section_data(document, section):
    graph = document["codeGraph"]
    if section == "architecture":
        return {
            **document, "codeGraph": {"files": graph["files"]},
            "behaviorPlane": {name: [] for name in document["behaviorPlane"]},
            "consistencyAlerts": [],
        }
    return {
        "codeGraph": {key: value for key, value in graph.items() if key != "files"},
        "behaviorPlane": document["behaviorPlane"], "consistencyAlerts": document["consistencyAlerts"],
    }


def _section_json(value):
    return json.dumps(value, ensure_ascii=True, allow_nan=False, separators=(",", ":"))


class WorktreeGraphs:
    def __init__(self, git, make_service, *, bindings=None, skip_untracked_under=None,
                 respect_git_ignore_for=None):
        self.git = git
        self.make_service = make_service
        self.launch_directory = Path.cwd()
        self.bindings = bindings
        self.skip_untracked_under = skip_untracked_under
        self.respect_git_ignore_for = respect_git_ignore_for
        self.graphs = {}
        self._scan_lock = Lock()
        self._worker = ThreadPoolExecutor(max_workers=1, thread_name_prefix="atlas-worktree")
        self._updates = {}

    def close(self):
        self._worker.shutdown(cancel_futures=True)

    def _key(self, root):
        return "atlas-worktree-" + sha256(str(root).encode("utf-8")).hexdigest()

    def _lookup(self, run_id, *, root=None):
        existing = self.graphs.get(run_id)
        if existing is not None:
            return existing
        if self.bindings is not None:
            if not re.fullmatch(r"atlas-worktree-[0-9a-f]{64}", run_id):
                raise ServiceError("请在项目聊天中打开 Atlas，让宿主提供当前工作树。")
            try:
                binding = json.loads((self.bindings / (run_id + ".json")).read_text(encoding="utf-8"))
            except FileNotFoundError as error:
                raise ServiceError("请在项目聊天中打开 Atlas，让宿主提供当前工作树。") from error
            directory = Path(binding["directory"])
        else:
            directory = self.launch_directory
        if root is None:
            root = _checkout(self.git, directory)
        if self.bindings is None and run_id != self._key(root):
            raise ServiceError("此图谱属于另一棵工作树，请从原聊天打开。")
        graph = WorktreeGraph(self.make_service(root))
        self.graphs[run_id] = graph
        return graph

    def opened_worktrees(self):
        """List only the saved views that belong to a recorded host binding."""
        roots = {}
        for binding in sorted(self.bindings.glob("atlas-worktree-*.json")):
            if not re.fullmatch(r"atlas-worktree-[0-9a-f]{64}", binding.stem):
                continue
            try:
                directory = Path(json.loads(binding.read_text(encoding="utf-8"))["directory"])
                if not directory.is_absolute():
                    continue
                root = _checkout(self.git, directory)
            except (OSError, KeyError, TypeError, ValueError):
                continue
            roots.setdefault(root, set()).add(binding.stem)

        opened = []
        for root, tickets in roots.items():
            try:
                path = cache_directory(root, self.bindings.parent) / "worktree-view-v1.json"
                timestamp = path.stat().st_mtime_ns
                saved = json.loads(path.read_text(encoding="utf-8"))
                frame = saved["frame"]
                scope = frame["document"]["scope"]
                run_id = scope["runId"]
                if (run_id not in tickets or scope["projectRoot"] != str(root)
                        or saved["sourceScope"] != self._source_scope(root)):
                    continue
                result = _git(self.git, root, "symbolic-ref", "--quiet", "--short", "HEAD")
                branch = result.stdout.decode("utf-8").strip() if result.returncode == 0 else ""
                opened.append((timestamp, {"runId": run_id, "frameId": frame["id"],
                                           "path": str(root), "projectName": root.name, "branch": branch}))
            except (OSError, KeyError, TypeError, ValueError):
                continue
        return [row for _, row in sorted(opened, key=lambda entry: (-entry[0], entry[1]["path"]))]

    def _source_scope(self, root):
        directory = self.skip_untracked_under
        skipped = directory.name if directory is not None and directory.parent == root else None
        return _section_json([root == self.respect_git_ignore_for, skipped])

    def _view_path(self, graph):
        engine = graph.service.engine
        return cache_directory(engine.root, engine.cache_root) / "worktree-view-v1.json"

    def _restore_view(self, run_id, graph):
        service = graph.service
        engine = service.engine
        source_scope = self._source_scope(engine.root)
        try:
            saved = json.loads(self._view_path(graph).read_text(encoding="utf-8"))
            frame = saved["frame"]
            scope = frame["document"]["scope"]
            if (saved["sourceScope"] != source_scope or scope["runId"] != run_id
                    or scope["projectRoot"] != str(engine.root) or not frame["id"].isascii()
                    or not frame["id"].isdigit() or not isinstance(saved["gitChanges"], list)):
                return False
            head = engine.load_snapshot(scope["headRevision"])
            if head is None:
                return False
            git_head = saved["gitHead"]
        except (OSError, KeyError, AttributeError, TypeError, ValueError):
            return False
        service.restore_worktree(run_id, frame, head, git_head)
        graph.git_changes = saved["gitChanges"]
        return True

    def _save_view(self, run, graph, source_scope):
        target = self._view_path(graph)
        data = {"sourceScope": source_scope, "gitHead": run.git_head,
                "frame": run.frames[-1], "gitChanges": graph.git_changes}
        temporary = None
        try:
            with NamedTemporaryFile(mode="w", dir=target.parent, encoding="utf-8", delete=False) as stream:
                temporary = Path(stream.name)
                json.dump(data, stream, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
            temporary.replace(target)
        finally:
            if temporary is not None:
                temporary.unlink(missing_ok=True)

    def _refresh(self, run_id, graph, *, incremental=False):
        # The engine instances share one TypeScript compiler process.
        with self._scan_lock, graph.service.lock:
            return self._refresh_locked(run_id, graph, incremental=incremental)

    def _refresh_locked(self, run_id, graph, *, incremental):
        service = graph.service
        root = service.engine.root
        changes = _git_changes(self.git, root)
        head = _git(self.git, root, "rev-parse", "--verify", "--quiet", "HEAD")
        if head.returncode not in (0, 1):
            raise ServiceError("Git 无法读取当前工作树的 HEAD。")
        revision = head.stdout.decode("ascii").strip() if head.returncode == 0 else None
        walk_filter = _graph_walk_filter(self.git, root, self.skip_untracked_under,
                                         respect_git_ignore=root == self.respect_git_ignore_for, changes=changes)
        scope = self._source_scope(root) if incremental else None
        existing = service.runs.get(run_id)
        old_frame = existing.frames[-1]["id"] if existing and existing.frames else None
        result = service.scan_worktree(run_id, revision, walk_filter=walk_filter, source_scope=scope)
        changed = old_frame != result["frameId"] or graph.git_changes != changes
        if changed:
            graph.pages = None
        graph.git_changes = changes
        if incremental and changed:
            self._save_view(service.runs[run_id], graph, scope)
        return {"runId": run_id, "projectName": root.name, "frameId": result["frameId"],
                "changed": changed, "filesRead": len(service.engine.files_read)}

    def open(self, arguments, *, saved=False):
        if self.bindings is not None:
            run_id = arguments.get("worktreeTicket", "")
            return self._open(run_id, self._lookup(run_id), saved=saved)
        return self.open_checkout(_checkout(self.git, self.launch_directory), saved=saved)

    def open_bound_checkout(self, root, conversation):
        run_id = persist_worktree_binding(conversation, root, self.bindings)
        return self._open(run_id, self._lookup(run_id, root=root), saved=True)

    def open_checkout(self, root, *, saved=False):
        """Open a checkout resolved from a host-provided directory or selected worktree."""
        run_id = self._key(root)
        return self._open(run_id, self._lookup(run_id, root=root), saved=saved)

    def _open(self, run_id, graph, *, saved):
        if saved:
            with graph.service.lock:
                run = graph.service.runs.get(run_id)
                if (run and run.frames) or self._restore_view(run_id, graph):
                    view = graph.service.view_data(run_id)
                    return {"runId": run_id, "projectName": view["projectName"],
                            "frameId": view["activeId"], "cached": True}
        return self._refresh(run_id, graph, incremental=saved)

    def refresh(self, run_id, *, incremental=False):
        graph = self._lookup(run_id)
        if graph.comparison is not None:
            raise ServiceError("请返回工作树后再刷新。")
        return self._refresh(run_id, graph, incremental=incremental)

    def update_worktree(self, run_id, update_id=None):
        graph = self.graphs.get(run_id)
        if graph is None or graph.comparison is not None:
            raise ServiceError("请先打开要更新的工作树图谱。")
        current = self._updates.get(run_id)
        if update_id is not None:
            if current is None or current[0] != update_id:
                raise ServiceError("此工作树更新已失效，请重新打开图谱。")
        elif current is None or current[1].done():
            current = uuid4().hex, self._worker.submit(self._refresh, run_id, graph, incremental=True)
            self._updates[run_id] = current
        token, task = current
        if not task.done():
            return {"runId": run_id, "updateId": token, "state": "pending"}
        return {**task.result(), "updateId": token, "state": "done"}

    def read_graph(self, run_id, *, paginated=False):
        graph = self._lookup(run_id)
        service = graph.service
        if run_id not in service.runs:
            self._open(run_id, graph, saved=paginated)
        with service.lock:
            view = {**service.view_data(run_id), "worktreePath": str(service.engine.root)}
            if not paginated:
                return {**view, "gitChanges": graph.git_changes}
            if graph.pages is None:
                frames = {frame["id"]: frame for frame in view["timeline"]}
                graph.pages = WorktreePages(view["activeId"], frames, graph.git_changes)
            if graph.comparison is not None:
                view["comparison"] = graph.comparison
            return {
                **view, "timeline": [{"id": frame["id"], "label": frame["label"]} for frame in view["timeline"]],
                "revision": graph.pages.revision, "gitChangeCount": len(graph.pages.git_changes),
            }

    def compare_master(self, run_id, revision, frame_id):
        graph = self.graphs.get(run_id)
        if graph is None or graph.comparison is not None:
            raise ServiceError("请先打开要比较的工作树图谱。")
        service = graph.service
        with self._scan_lock, service.lock:
            pages = graph.pages
            if pages is None or pages.revision != revision or pages.active_id != frame_id:
                raise ServiceError("工作树图谱已更新，请重新比较。")
            after = service.runs[run_id].head
            master, before = master_snapshot(self.git, service.engine)
            comparison_id = "atlas-master-" + sha256(run_id.encode("utf-8")).hexdigest()
            frame = service.compare_worktree(comparison_id, before, after)
            self.graphs[comparison_id] = WorktreeGraph(
                service, comparison_rows(before, after),
                comparison={"baseRef": "master", "baseRevision": master, "originalRunId": run_id},
            )
            return {"runId": comparison_id, "frameId": frame["frameId"],
                    "projectName": service.engine.root.name, "comparison": True}

    def read_graph_page(self, run_id, revision, frame_id, section, offset, *, symbol_id=None, path=None):
        graph = self.graphs.get(run_id)
        pages = graph.pages if graph is not None else None
        if pages is None or pages.revision != revision:
            raise ServiceError("续读期间图谱已更新，请重新读取图谱。")
        frame = pages.frames.get(frame_id)
        if frame is None:
            raise ServiceError("当前图谱没有这个版本。")
        if (section == "source") != (symbol_id is not None):
            raise ServiceError("只有源码分页需要指定符号。")
        if (section == "diff") != (path is not None) or (section == "diff" and graph.comparison is None):
            raise ServiceError("请在 master 对照图谱中选择要查看的文件差异。")

        key = (section, None if section == "gitChanges" else frame_id, symbol_id or path)
        if section in ("source", "diff"):
            if offset == 0:
                pages.sections.pop(key, None)
                service = graph.service
                if section == "source":
                    data = service.source_data(run_id, frame_id, symbol_id)
                else:
                    run = service.runs[run_id]
                    data = comparison_diff(self.git, service.engine.root, graph.comparison["baseRevision"],
                                           run.base, run.head, path, service.engine.limits.max_file_bytes)
                pages.sections[key] = _section_json(data)
            elif key not in pages.sections:
                raise ServiceError("文件续读已失效，请从第一页重新读取。")
        elif key not in pages.sections:
            data = pages.git_changes if section == "gitChanges" else _section_data(frame["document"], section)
            pages.sections[key] = _section_json(data)

        serialized = pages.sections[key]
        if offset >= len(serialized):
            raise ServiceError("续读位置已超出当前图谱分页。")
        end = offset + _PAGE_CHARS
        result = {"runId": run_id, "revision": revision, "frameId": frame_id, "section": section,
                  "offset": offset, "nextOffset": end if end < len(serialized) else None,
                  "chunk": serialized[offset:end]}
        if symbol_id is not None:
            result["symbolId"] = symbol_id
        if path is not None:
            result["path"] = path
        return result

    def read_source(self, run_id, frame_id, symbol_id):
        return self._lookup(run_id).service.source_data(run_id, frame_id, symbol_id)
