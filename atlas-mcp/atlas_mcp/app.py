"""Host-rendered MCP App using the same project and source reader as the HTTP view."""

from .service import ServiceError


URI = "ui://modot-atlas/living.html"
# The desktop host can retain the previous picker HTML by resource URI.
WORKTREE_URI = "ui://modot-atlas/living-worktree-v3.html"
WORKSPACES_URI = "ui://modot-atlas/workspaces-v4.html"
OPENED_WORKTREES_URI = "ui://modot-atlas/antigravity-worktrees-v1.html"
ANTIGRAVITY_SESSIONS_URI = "ui://modot-atlas/antigravity-sessions-v2.html"
HTML_MIME = "text/html;profile=mcp-app"
DEFAULT_RUN = "atlas-app"
RESOURCE = {"uri": URI, "name": "Atlas 图谱", "mimeType": HTML_MIME}


class AtlasApp:
    def __init__(self, service, ui_root, host, *, worktrees=None, codex_catalog=None, antigravity_catalog=None):
        self.service = service
        self.ui_root = ui_root
        self.host = host
        self.worktrees = worktrees
        self.catalog = antigravity_catalog if host == "antigravity" else codex_catalog
        self.catalog_uri = ANTIGRAVITY_SESSIONS_URI if host == "antigravity" else WORKSPACES_URI
        self.paged_worktrees = worktrees is not None
        self.graph_uri = WORKTREE_URI if self.paged_worktrees else URI
        self.resources = {self.graph_uri: dict(RESOURCE, uri=self.graph_uri)}
        if self.catalog is not None:
            self.resources[self.catalog_uri] = dict(RESOURCE, uri=self.catalog_uri)
        elif host == "antigravity" and worktrees is not None:
            self.resources[OPENED_WORKTREES_URI] = dict(RESOURCE, uri=OPENED_WORKTREES_URI)

    def read_resource(self, uri):
        css = (self.ui_root / "living.css").read_text(encoding="utf-8")
        viewer = (self.ui_root / "living.js").read_text(encoding="utf-8")
        bridge = (self.ui_root / "mcp-app.js").read_text(encoding="utf-8")
        entry_name = {self.catalog_uri: "workspaces", OPENED_WORKTREES_URI: "opened-worktrees"}.get(uri)
        entry = f' data-atlas-entry="{entry_name}"' if entry_name else ""
        if self.paged_worktrees:
            entry += ' data-atlas-paged="true"'
        html = (
            '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">'
            '<meta name="viewport" content="width=device-width, initial-scale=1">'
            '<title>Atlas 图谱</title><style>' + css + '</style></head>'
            f'<body><div id="atlas-app-root"{entry}></div><script type="module">'
            + (viewer + "\n" + bridge).replace("</script", r"<\/script")
            + '</script></body></html>'
        )
        content = {"uri": uri, "mimeType": HTML_MIME, "text": html}
        if self.host == "codex":
            content["_meta"] = {"openai/ui": {
                "availableDisplayModes": ["inline", "fullscreen"],
                "preferredDisplayMode": "inline",
            }}
        return {"contents": [content]}

    def tool_metadata(self, name):
        if name == "atlas_thread":
            return {
                "ui": {"resourceUri": self.graph_uri, "visibility": ["app"]},
                "openai/ui": {"entrypoints": [{"type": "thread"}]},
            }
        if name == "atlas_home":
            if self.host == "antigravity":
                return {
                    "ui": {"resourceUri": self.catalog_uri if self.catalog else OPENED_WORKTREES_URI,
                           "visibility": ["app"]},
                    "com.google.antigravity/ui": {
                        "entrypoints": [{"type": "global", "title": "Atlas 图谱"}],
                    },
                }
            return {
                "ui": {
                    "resourceUri": self.catalog_uri if self.catalog else self.graph_uri,
                    "visibility": ["app"],
                },
                "openai/ui": {"entrypoints": [{"type": "global"}]},
            }
        if name == "atlas_show_graph":
            metadata = {"ui": {"resourceUri": self.graph_uri}}
            if self.host == "antigravity" and not self.worktrees:
                metadata["com.google.antigravity/ui"] = {
                    "entrypoints": [{"type": "global", "title": "Atlas 图谱"}],
                }
            elif self.host == "codex":
                metadata["openai/ui"] = {"preferredModelDisplayMode": "inline"}
            return metadata
        return {"ui": {"visibility": ["app"]}}

    def call(self, name, arguments):
        try:
            if self.worktrees:
                if name == "atlas_home":
                    if self.catalog:
                        return {"workspacePicker": True}
                    if self.host == "codex":
                        return {"notice": "在项目聊天右侧的新建标签菜单中打开「Atlas 图谱」。"}
                    return {"openedWorktrees": self.worktrees.opened_worktrees()}
                if name == "atlas_list_chats":
                    return self.catalog.list_threads(arguments.get("cursor"))
                if name == "atlas_list_worktrees":
                    return self.catalog.list_worktrees(arguments["threadId"])
                if name == "atlas_open_worktree":
                    root = self.catalog.resolve_worktree(arguments["threadId"], arguments["worktreeId"])
                    if self.host == "antigravity":
                        return self.worktrees.open_bound_checkout(root, arguments["threadId"])
                    return self.worktrees.open_checkout(root, saved=True)
                if name in ("atlas_show_graph", "atlas_thread"):
                    return self.worktrees.open(arguments, saved=True)
                if name == "atlas_refresh_graph":
                    return self.worktrees.refresh(arguments["runId"], incremental=True)
                if name == "atlas_update_worktree":
                    return self.worktrees.update_worktree(arguments["runId"], arguments.get("updateId"))
                if name == "atlas_compare_master":
                    return self.worktrees.compare_master(arguments["runId"], arguments["revision"], arguments["frameId"])
                if name == "atlas_read_graph":
                    # Old callers that omitted the option retain their host's established reply format.
                    return self.worktrees.read_graph(arguments["runId"], paginated=arguments.get("paged", self.host == "codex"))
                if name == "atlas_read_graph_page":
                    return self.worktrees.read_graph_page(
                        arguments["runId"], arguments["revision"], arguments["frameId"],
                        arguments["section"], arguments["offset"],
                        symbol_id=arguments.get("symbolId"), path=arguments.get("path"),
                    )
                return self.worktrees.read_source(arguments["runId"], arguments["frameId"], arguments["symbolId"])
            if name in ("atlas_show_graph", "atlas_home"):
                return self.show_graph(arguments.get("runId", DEFAULT_RUN))
            if name == "atlas_read_graph":
                return self.service.view_data(arguments["runId"])
            return self.service.source_data(arguments["runId"], arguments["frameId"], arguments["symbolId"])
        except LookupError as error:
            raise ServiceError(str(error)) from error

    def show_graph(self, run_id):
        with self.service.lock:
            run = self.service.runs.get(run_id)
            if run is None or run.head is None:
                self.service.call("atlas_scan_delta", {"runId": run_id})
            view = self.service.view_data(run_id)
        return {"runId": run_id, "projectName": view["projectName"], "frameId": view["activeId"]}
