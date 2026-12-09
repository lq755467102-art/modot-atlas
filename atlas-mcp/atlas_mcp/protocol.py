"""JSON-RPC and stdio transport for the Atlas MCP adapter."""

from copy import deepcopy
from importlib.resources import files
import json
import sys

from atlas_core.contracts import ContractError, _validate, validate_behavior_record

from .app import RESOURCE
from .worktree import PAGE_SECTIONS


PROTOCOL_VERSION = "2025-06-18"
COMPATIBLE_VERSIONS = frozenset({PROTOCOL_VERSION, "2024-11-05"})
_TEXT = {"type": "string", "minLength": 1}
_META = {"type": "object"}
# A segment is either up to two dots followed by a non-dot, or at least three dots.
# Describe that rule without lookahead for clients that use RE2.
_PATH_CHAR = r"[^/:\\\x00-\x1f]"
_NON_DOT_PATH_CHAR = r"[^./:\\\x00-\x1f]"
_PATH_SEGMENT = rf"(?:\.{{0,2}}{_NON_DOT_PATH_CHAR}{_PATH_CHAR}*|\.{{3}}{_PATH_CHAR}*)"


def _advertised_schema(schema):
    advertised = deepcopy(schema)
    project_path = advertised.get("$defs", {}).get("projectPath")
    if project_path is not None:
        # The server still checks requests against the shared Atlas contract.
        project_path["pattern"] = rf"^{_PATH_SEGMENT}(?:/{_PATH_SEGMENT})*$"
    return advertised


def _object(required, optional=None, *, definitions=None):
    schema = {
        "type": "object",
        "properties": {**required, **(optional or {})},
        "required": list(required),
        "additionalProperties": False,
    }
    if definitions is not None:
        schema["$defs"] = definitions
    return schema


def _reported_input(schema, *owned_fields):
    schema = deepcopy(schema)
    for field in owned_fields:
        schema["properties"].pop(field)
    schema["required"] = [field for field in schema["required"] if field not in owned_fields]
    schema.pop("oneOf", None)
    return schema


def _tool_definitions():
    resource = files("atlas_core").joinpath("schemas", "atlas.schema.json")
    atlas = json.loads(resource.read_text(encoding="utf-8"))["$defs"]
    binding = _reported_input(atlas["binding"], "provenance")
    planned = _reported_input(atlas["step"], "provenance", "status", "receipt")
    run = {"runId": _TEXT}
    project_path = {"$ref": "#/$defs/projectPath"}
    return {
        "atlas_scan_delta": (
            "Scan a run against its baseline and return measured code structure, changes, and impact.",
            _object(
                run,
                {
                    "baseRevision": _TEXT,
                    "changedPaths": {"type": "array", "items": project_path, "uniqueItems": True},
                },
                definitions={"projectPath": atlas["projectPath"]},
            ),
        ),
        "atlas_record_binding": (
            "Record an AI interpretation of an observed target and its supporting evidence references.",
            _object({**run, "binding": binding}),
        ),
        "atlas_record_behavior": (
            "Record a planned business step and its code positions for later verification.",
            _object({**run, "step": planned},
                    definitions={key: atlas[key] for key in ("anchor", "projectPath", "sha256")}),
        ),
        "atlas_record_architecture": (
            "Record a custom neutral-layer architecture taxonomy verified against measured project paths and static edges.",
            _object({**run, "architecture": _META}),
        ),
        "atlas_record_flow": (
            "Record an AI walkthrough anchored to this run's scanned source. The viewer draws transitions only for measured dependencies.",
            _object({**run, "flow": _META}),
        ),
        "atlas_refine_domain": (
            "Incrementally split a large domain into finer sub-domains, merge it back, or demote/restore a high-fan-in hub to the shared base without mutating code.",
            _object({**run, "refinement": _META}),
        ),
        "atlas_attach_receipt": (
            "Attach a host-verified run receipt by its evidence reference to an existing step.",
            _object({**run, "evidenceRef": _TEXT, "stepId": _TEXT}),
        ),
        "atlas_check_consistency": (
            "Check the current measured graph, architecture rules, and recorded step status.",
            _object(run),
        ),
        "atlas_open_view": (
            "Return the authenticated local read-only Atlas viewer URL for this run.",
            _object(run),
        ),
    }


_TOOLS = _tool_definitions()
_APP_TOOLS = {
    "atlas_show_graph": (
        "Show the interactive Atlas graph in this app. Omit runId to open the configured project.",
        _object({}, {"runId": _TEXT}),
    ),
    "atlas_read_graph": (
        "Load the timeline for an open Atlas graph.",
        _object({"runId": _TEXT}),
    ),
    "atlas_read_source": (
        "Read the source of a selected symbol from its Atlas frame.",
        _object({"runId": _TEXT, "frameId": _TEXT, "symbolId": _TEXT}),
    ),
}
_HOME_TOOL = ("Open Atlas from the app sidebar.", _object({}))
_THREAD_TOOL = ("Open Atlas in the current Codex chat's content tab.", _object({}))
_WORKTREE_OPEN_TOOL = ("Open the interactive Atlas graph of the current chat's Git worktree.", _object({}))
_ANTIGRAVITY_WORKTREE_OPEN_TOOL = (
    _WORKTREE_OPEN_TOOL[0],
    _object({}, {"worktreeTicket": dict(_TEXT, description="Supplied by the host hook. Omit when opening Atlas.")}),
)
_WORKTREE_REFRESH_TOOL = ("Refresh the open graph and Git changes from the working copy.",
                          _object({"runId": _TEXT}))
_WORKTREE_GRAPH_TOOL = (_APP_TOOLS["atlas_read_graph"][0],
                        _object({"runId": _TEXT}, {"paged": {"type": "boolean"}}))
_WORKTREE_PAGE_TOOL = (
    "Read a chunk of the open worktree view at its pinned revision.",
    _object({"runId": _TEXT, "revision": _TEXT, "frameId": _TEXT,
             "section": {"type": "string", "enum": list(PAGE_SECTIONS)},
             "offset": {"type": "integer", "minimum": 0}}, {"symbolId": _TEXT, "path": _TEXT}),
)
_WORKTREE_UPDATE_TOOL = ("Start or check a background worktree graph update.",
                         _object({"runId": _TEXT}, {"updateId": _TEXT}))
_WORKTREE_COMPARE_TOOL = ("Compare the displayed worktree with the current local master commit.",
                          _object({"runId": _TEXT, "revision": _TEXT, "frameId": _TEXT}))
_WORKSPACE_PICKER_TOOLS = {
    "atlas_list_chats": ("List saved local chats for the Atlas sidebar.",
                         _object({}, {"cursor": _TEXT})),
    "atlas_list_worktrees": ("List the Git worktrees of the selected chat.",
                             _object({"threadId": _TEXT})),
    "atlas_open_worktree": ("Open the selected worktree in the Atlas sidebar.",
                            _object({"threadId": _TEXT, "worktreeId": _TEXT})),
}
_INITIALIZE = _object({"protocolVersion": _TEXT, "capabilities": _META, "clientInfo": _META}, {"_meta": _META})
_TOOL_CALL = _object({"name": _TEXT}, {"arguments": {"type": "object"}, "_meta": _META})
_TOOL_LIST = _object({}, {"cursor": _TEXT, "_meta": _META})
_RESOURCE_READ = _object({"uri": _TEXT}, {"_meta": _META})
_PING = _object({}, {"_meta": _META})


def _format_json(value):
    return json.dumps(value, ensure_ascii=True, allow_nan=False, separators=(",", ":"))


def _error(request_id, code, message):
    return {"jsonrpc": "2.0", "id": request_id, "error": {"code": code, "message": message}}


def _reply(request_id, result):
    return {"jsonrpc": "2.0", "id": request_id, "result": result}


def _content(text):
    return [{"type": "text", "text": text}]


class Protocol:
    """Validate MCP requests and forward only admitted tool calls to the host service."""

    def __init__(self, service, app=None):
        self.service = service
        self.app = app
        self.tools = {**_TOOLS, **_APP_TOOLS} if app else _TOOLS
        if app and app.worktrees:
            opening = _ANTIGRAVITY_WORKTREE_OPEN_TOOL if app.host == "antigravity" else _WORKTREE_OPEN_TOOL
            self.tools = {**_APP_TOOLS, "atlas_show_graph": opening,
                          "atlas_refresh_graph": _WORKTREE_REFRESH_TOOL,
                          "atlas_read_graph": _WORKTREE_GRAPH_TOOL,
                          "atlas_read_graph_page": _WORKTREE_PAGE_TOOL,
                          "atlas_update_worktree": _WORKTREE_UPDATE_TOOL,
                          "atlas_compare_master": _WORKTREE_COMPARE_TOOL}
        if app and (app.host == "codex" or app.worktrees):
            self.tools["atlas_home"] = _HOME_TOOL
        if app and app.host == "codex" and app.worktrees:
            self.tools["atlas_thread"] = _THREAD_TOOL
        if app and app.paged_worktrees and app.catalog:
            self.tools.update(_WORKSPACE_PICKER_TOOLS)
        self.app_tools = self.tools.keys() - _TOOLS.keys()

    def _tool_description(self, name, description, schema):
        result = {"name": name, "description": description, "inputSchema": _advertised_schema(schema)}
        if name in self.app_tools:
            result["_meta"] = self.app.tool_metadata(name)
            if name in ("atlas_show_graph", "atlas_home", "atlas_thread"):
                result["title"] = RESOURCE["name"]
        return result

    def dispatch(self, request):
        if (
            not isinstance(request, dict) or request.get("jsonrpc") != "2.0"
            or not isinstance(request.get("method"), str) or not request["method"]
        ):
            return _error(None, -32600, "Invalid JSON-RPC request.")
        if "id" not in request:
            # This adapter sends no requests of its own. Notifications carry no tool authority.
            return None
        request_id = request["id"]
        if type(request_id) not in (int, str):
            return _error(None, -32600, "A request id must be a string or integer.")
        method = request["method"]
        params = request.get("params", {})
        try:
            if method == "initialize":
                _validate(params, _INITIALIZE)
                version = params["protocolVersion"]
                capabilities = {"tools": {"listChanged": False}}
                if self.app:
                    capabilities["resources"] = {"listChanged": False}
                return _reply(request_id, {
                    "protocolVersion": version if version in COMPATIBLE_VERSIONS else PROTOCOL_VERSION,
                    "capabilities": capabilities,
                    "serverInfo": {"name": "modot-project-atlas", "version": "0.1.0"},
                })
            if method == "ping":
                _validate(params, _PING)
                return _reply(request_id, {})
            if method == "tools/list":
                _validate(params, _TOOL_LIST)
                if "cursor" in params:
                    raise ContractError("The Atlas tool list has no additional page.")
                return _reply(request_id, {"tools": [
                    self._tool_description(name, description, schema)
                    for name, (description, schema) in self.tools.items()
                ]})
            if method == "tools/call":
                return self._call(request_id, params)
            if self.app and method == "resources/list":
                _validate(params, _TOOL_LIST)
                if "cursor" in params:
                    raise ContractError("The Atlas resource list has no additional page.")
                return _reply(request_id, {"resources": [dict(resource) for resource in self.app.resources.values()]})
            if self.app and method == "resources/read":
                _validate(params, _RESOURCE_READ)
                if params["uri"] not in self.app.resources:
                    raise ContractError("Unknown Atlas UI resource.")
                return _reply(request_id, self.app.read_resource(params["uri"]))
            return _error(request_id, -32601, "Method not found.")
        except ContractError as error:
            return _error(request_id, -32602, str(error))
        except Exception:
            return _error(request_id, -32603, "Atlas could not complete the request.")

    def _call(self, request_id, params):
        _validate(params, _TOOL_CALL)
        name = params["name"]
        if name not in self.tools:
            raise ContractError("Unknown Atlas tool name.")
        arguments = params.get("arguments", {})
        _validate(arguments, self.tools[name][1], path="$.arguments")
        if "binding" in arguments:
            validate_behavior_record("binding", dict(arguments["binding"], provenance="ai_report"))
        if "step" in arguments:
            validate_behavior_record("step", dict(arguments["step"], provenance="ai_report", status="planned"))
        try:
            call = self.app.call if name in self.app_tools else self.service.call
            result = call(name, arguments)
        except ValueError as error:
            return _reply(request_id, {"content": _content(str(error)), "isError": True})
        if not isinstance(result, dict):
            raise TypeError("An Atlas tool result must be a JSON object.")
        paged_reply = name == "atlas_read_graph_page" or (name == "atlas_read_graph" and "revision" in result)
        codex_source = name == "atlas_read_source" and self.app and self.app.host == "codex"
        if self.app and self.app.paged_worktrees and (paged_reply or codex_source):
            # Worktree widgets read structuredContent without a duplicate text payload.
            content = _content("已读取 Atlas 源码。" if name == "atlas_read_source" else "已读取 Atlas 图谱。")
        else:
            content = _content(_format_json(result))
        return _reply(request_id, {
            "content": content,
            "structuredContent": result,
            "isError": False,
        })


def _unique_fields(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("Duplicate JSON field.")
        result[key] = value
    return result


def _invalid_number(_value):
    raise ValueError("Invalid JSON number.")


def decode_request(message: bytes):
    """Decode one UTF-8 JSON frame with duplicate keys and non-JSON numbers rejected."""
    return json.loads(message.decode("utf-8"), object_pairs_hook=_unique_fields,
                      parse_constant=_invalid_number)


def serve_stdio(protocol, stdin=None, stdout=None):
    """Serve one MCP message per line on binary standard streams."""
    stdin = sys.stdin.buffer if stdin is None else stdin
    stdout = sys.stdout.buffer if stdout is None else stdout
    for line in stdin:
        try:
            result = protocol.dispatch(decode_request(line))
        except (ValueError, RecursionError):
            result = _error(None, -32700, "Invalid UTF-8 JSON message.")
        if result is not None:
            stdout.write((_format_json(result) + "\n").encode("utf-8"))
            stdout.flush()
