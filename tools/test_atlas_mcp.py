"""Offline MCP checks including a real Atlas stdio subprocess."""

import json
import os
from pathlib import Path
from queue import Empty, Queue
import re
import subprocess
import sys
import tempfile
from threading import Thread
from time import monotonic, sleep
import unittest
from unittest.mock import Mock
from urllib.parse import parse_qs, urlencode, urlsplit
from urllib.request import ProxyHandler, Request, build_opener


ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "atlas-core"), str(ROOT / "atlas-mcp")]

from atlas_mcp.antigravity_hook import bind
from atlas_mcp.app import AtlasApp
from atlas_mcp.codex_catalog import CodexCatalog
from atlas_mcp.protocol import Protocol
from atlas_core.contracts import validate_atlas


_TOOL_NAMES = {
    "atlas_scan_delta", "atlas_record_binding", "atlas_record_behavior",
    "atlas_record_architecture", "atlas_record_flow", "atlas_refine_domain",
    "atlas_attach_receipt", "atlas_check_consistency", "atlas_open_view",
}


class _Peer:
    def __init__(self, project, cache, receipts, stderr, app_mode=None, *, cwd=ROOT, git=None,
                 skip_untracked_under=None, respect_git_ignore_for=None, max_file_bytes=2048):
        self._replies = Queue()
        self._id = 0
        self._stderr = stderr
        self._process = subprocess.Popen(
            [
                sys.executable, "-X", "utf8", "-B", str(ROOT / "atlas-mcp" / "run_atlas.py"),
                *(["--project", str(project)] if project else ["--session-project"]),
                "--cache", str(cache),
                "--max-files", "24", "--max-file-bytes", str(max_file_bytes),
                *(["--receipts", str(receipts)] if receipts else []),
                *(["--mcp-app", app_mode] if app_mode else []),
                *(["--git", git] if git else []),
                *(["--skip-untracked-under", str(skip_untracked_under)] if skip_untracked_under else []),
                *(["--respect-git-ignore-for", str(respect_git_ignore_for)] if respect_git_ignore_for else []),
            ],
            cwd=cwd,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=stderr,
        )
        self._reader = Thread(target=self._read, daemon=True)
        self._reader.start()

    def _read(self):
        with self._process.stdout as pipe:
            for line in pipe:
                self._replies.put(line)
        self._replies.put(None)

    def close(self):
        self._process.stdin.close()
        try:
            self._process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            self._process.kill()
            self._process.wait(timeout=10)
        self._reader.join(timeout=2)

    def notify(self, method, params):
        self._send(json.dumps({"jsonrpc": "2.0", "method": method, "params": params}).encode("utf-8"))

    def _send(self, raw):
        self._process.stdin.write(raw + b"\n")
        self._process.stdin.flush()

    def raw(self, raw):
        try:
            self._send(raw)
            reply = self._replies.get(timeout=15)
        except (BrokenPipeError, Empty):
            reply = None
        if reply is None:
            self._stderr.seek(0)
            detail = self._stderr.read().decode("utf-8", errors="replace")
            raise AssertionError(f"Atlas did not reply on stdio: {detail}")
        try:
            return json.loads(reply)
        except ValueError as error:
            raise AssertionError("Atlas wrote a non-JSON MCP frame to stdout.") from error

    def request(self, method, params=None):
        self._id += 1
        return self.raw(json.dumps({
            "jsonrpc": "2.0", "id": self._id, "method": method, "params": params or {},
        }).encode("utf-8"))


class ProtocolDispatchTests(unittest.TestCase):
    def test_portable_tool_paths_preserve_the_server_contract(self):
        class Service:
            def call(self, name, arguments):
                return {"called": name}

        protocol = Protocol(Service())
        tools = protocol.dispatch({"jsonrpc": "2.0", "id": 1, "method": "tools/list"})["result"]["tools"]
        schemas = {tool["name"]: tool["inputSchema"] for tool in tools}
        paths = [
            ("backend/check.py", True), ("前端/.draft.ts", True),
            ("folder/..cache/.../space name.py", True),
            ("", False), (".", False), ("..", False),
            ("app/./helper.py", False), ("app/../helper.py", False),
            ("/outside.py", False), ("C:/outside.py", False),
            (r"\\server\outside.py", False), (r"app\helper.py", False),
            ("app//helper.py", False), ("app/", False),
            ("app/helper.py\n", False), ("app/\x00helper.py", False),
        ]
        for name in ("atlas_scan_delta", "atlas_record_behavior"):
            pattern = schemas[name]["$defs"]["projectPath"]["pattern"]
            self.assertNotIn("(?!", pattern)
            self.assertNotIn(r"\u", pattern)
            for path, valid in paths:
                with self.subTest(tool=name, path=path):
                    self.assertEqual(valid, re.fullmatch(pattern, path) is not None)
                    if name == "atlas_scan_delta":
                        fields = {"changedPaths": [path]}
                    else:
                        fields = {"step": {
                            "id": "check", "title": "Check", "location": "/check",
                            "riskTags": [],
                            "codeAnchors": [{
                                "path": path, "symbolId": "check", "startLine": 1, "endLine": 1, "sha256": "a" * 64,
                            }],
                        }}
                    request = {"jsonrpc": "2.0", "id": 2, "method": "tools/call",
                               "params": {"name": name, "arguments": {"runId": "test", **fields}}}
                    reply = protocol.dispatch(request)
                    if valid:
                        self.assertEqual({"called": name}, reply["result"]["structuredContent"])
                    else:
                        self.assertEqual(-32602, reply["error"]["code"])

    def test_invalid_inputs_and_notifications_cannot_dispatch_tools(self):
        class Service:
            calls = []

            def call(self, name, arguments):
                self.calls.append((name, arguments))
                return {"called": name}

        service = Service()
        protocol = Protocol(service)
        for parameters in (
            {"name": "unregistered", "arguments": {"runId": "run"}},
            {"name": "atlas_scan_delta", "arguments": {"runId": "run", "changedPaths": "main.py"}},
            {"name": "atlas_scan_delta", "arguments": {"runId": "run", "changedPaths": ["../outside.py"]}},
            {"name": "atlas_attach_receipt", "arguments": {
                "runId": "run", "evidenceRef": "actual", "stepId": "step", "outcome": "passed",
            }},
        ):
            with self.subTest(parameters=parameters):
                reply = protocol.dispatch({
                    "jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": parameters,
                })
                self.assertEqual(-32602, reply["error"]["code"])
        self.assertIsNone(protocol.dispatch({
            "jsonrpc": "2.0", "method": "tools/call",
            "params": {"name": "atlas_scan_delta", "arguments": {"runId": "run"}},
        }))
        self.assertEqual([], service.calls)
        ok = protocol.dispatch({
            "jsonrpc": "2.0", "id": "scan", "method": "tools/call",
            "params": {"name": "atlas_scan_delta", "arguments": {"runId": "run"}},
        })
        self.assertEqual("scan", ok["id"])
        self.assertEqual([("atlas_scan_delta", {"runId": "run"})], service.calls)
        self.assertEqual(ok["result"]["structuredContent"], json.loads(ok["result"]["content"][0]["text"]))


class AtlasStdioTests(unittest.TestCase):
    def setUp(self):
        temp = Path(self.enterContext(tempfile.TemporaryDirectory(prefix="atlas-stdio-")))
        self.root = temp / "project"
        self.root.mkdir()
        self.receipts = temp / "host-receipts"
        self.receipts.mkdir()
        (self.root / "app.py").write_text(
            "from helper import read_order\nLABEL = 'left\u2028right'\n"
            "def review():\n    return read_order()\n", encoding="utf-8",
        )
        self.helper = self.root / "helper.py"
        self.helper.write_text("def read_order():\n    return 7\n", encoding="utf-8")
        (self.root / ".env").write_text("UNSCANNED_FIXTURE=1\n", encoding="utf-8")
        stderr = self.enterContext(tempfile.TemporaryFile())
        self.peer = _Peer(self.root, temp / "cache", self.receipts, stderr)
        self.addCleanup(self.peer.close)

    def initialize(self, version):
        reply = self.peer.request("initialize", {
            "protocolVersion": version, "capabilities": {},
            "clientInfo": {"name": "atlas-stdio-probe", "version": "1"},
        })
        self.assertEqual(version, reply["result"]["protocolVersion"])
        self.assertIn("tools", reply["result"]["capabilities"])
        self.peer.notify("notifications/initialized", {})

    def call(self, name, **fields):
        reply = self.peer.request("tools/call", {
            "name": name, "arguments": {"runId": "offline-probe", **fields},
        })
        self.assertNotIn("error", reply)
        result = reply["result"]
        self.assertFalse(result.get("isError"), result["content"][0]["text"])
        payload = result["structuredContent"]
        self.assertEqual(payload, json.loads(result["content"][0]["text"]))
        return payload

    def record_step(self, snapshot, step_id="review-order", title="Read order"):
        graph = snapshot["document"]["codeGraph"]
        entry = next(node for node in graph["nodes"] if node["id"] == "app.py#review")
        fingerprint = next(row["fingerprint"] for row in graph["files"] if row["path"] == entry["path"])
        anchor = {
            "path": entry["path"], "symbolId": entry["id"], "startLine": entry["startLine"],
            "endLine": entry["endLine"], "sha256": fingerprint,
        }
        step = {
            "id": step_id, "title": title, "location": "/orders",
            "codeAnchors": [anchor], "riskTags": ["read_only"],
        }
        output = self.call("atlas_record_behavior", step=step)
        recorded = next(step for step in output["document"]["behaviorPlane"]["steps"] if step["id"] == step_id)
        self.assertEqual(("planned", "ai_report"), (recorded["status"], recorded["provenance"]))
        return anchor, output["revision"]

    def export_receipt(self, snapshot, anchor, step_revision, **overrides):
        evidence = {
            "id": "host-receipt", "evidenceRef": "trusted-check", "runId": "offline-probe",
            "headRevision": snapshot["headRevision"], "verifiedAnchors": [anchor],
            "outcome": "passed", "provenance": "run_receipt",
            "stepId": "review-order", "stepRevision": step_revision,
            "projectRoot": snapshot["document"]["scope"]["projectRoot"],
            **overrides,
        }
        (self.receipts / "trusted-check.json").write_text(json.dumps(evidence), encoding="utf-8")

    def test_mcp_app_opens_the_project_and_reads_selected_frame_source(self):
        for host in ("antigravity", "codex"):
            with self.subTest(host=host), tempfile.TemporaryFile() as diagnostics:
                peer = _Peer(self.root, self.root.parent / host, self.receipts, diagnostics, host)
                try:
                    hello = peer.request("initialize", {
                        "protocolVersion": "2025-06-18", "capabilities": {},
                        "clientInfo": {"name": "atlas-app-check", "version": "1"},
                    })["result"]
                    self.assertIn("resources", hello["capabilities"])
                    tools = {entry["name"]: entry for entry in peer.request("tools/list")["result"]["tools"]}
                    self.assertNotIn("atlas_read_graph_page", tools)
                    opening = "atlas_show_graph" if host == "antigravity" else "atlas_home"
                    extension = "com.google.antigravity/ui" if host == "antigravity" else "openai/ui"
                    meta = tools[opening]["_meta"]
                    self.assertEqual("global", meta[extension]["entrypoints"][0]["type"])
                    self.assertEqual(["app"], tools["atlas_read_source"]["_meta"]["ui"]["visibility"])
                    self.assertEqual([], tools[opening]["inputSchema"]["required"])
                    self.assertEqual("Atlas 图谱", tools[opening]["title"])
                    if host == "codex":
                        inline_meta = tools["atlas_show_graph"]["_meta"][extension]
                        self.assertEqual("inline", inline_meta["preferredModelDisplayMode"])
                        self.assertNotIn("entrypoints", inline_meta)

                    uri = meta["ui"]["resourceUri"]
                    self.assertEqual("ui://modot-atlas/living.html", uri)
                    self.assertEqual(uri, peer.request("resources/list")["result"]["resources"][0]["uri"])
                    content = peer.request("resources/read", {"uri": uri})["result"]["contents"][0]
                    self.assertEqual("text/html;profile=mcp-app", content["mimeType"])
                    self.assertIn('id="atlas-app-root"', content["text"])
                    self.assertIn("mountLivingAtlasViewer", content["text"])
                    self.assertNotIn('src="./living.js"', content["text"])
                    if host == "codex":
                        self.assertEqual("inline", content["_meta"]["openai/ui"]["preferredDisplayMode"])
                    denied = peer.request("resources/read", {"uri": "ui://modot-atlas/other.html"})
                    self.assertEqual(-32602, denied["error"]["code"])

                    def call(name, arguments):
                        reply = peer.request("tools/call", {"name": name, "arguments": arguments})
                        self.assertIn("result", reply, reply)
                        return reply["result"]

                    opening_result = call(opening, {})
                    self.assertFalse(opening_result["isError"], opening_result)
                    run = opening_result["structuredContent"]
                    if host == "codex":
                        inline = call("atlas_show_graph", {"runId": run["runId"]})
                        self.assertEqual(run, inline["structuredContent"])
                    view = call("atlas_read_graph", {"runId": run["runId"]})["structuredContent"]
                    self.assertEqual(run["frameId"], view["activeId"])
                    source_args = {"runId": run["runId"], "frameId": run["frameId"], "symbolId": "helper.py#read_order"}
                    source = call("atlas_read_source", source_args)["structuredContent"]
                    self.assertEqual("helper.py", source["path"])
                    self.assertEqual(1, source["startLine"])
                    self.assertIn("return 7", json.dumps(source))
                    self.assertTrue(call("atlas_read_source", {**source_args, "symbolId": "../outside"})["isError"])
                finally:
                    peer.close()

    def test_discovers_all_tools_and_verifies_incremental_behavior_over_stdio(self):
        self.initialize("2025-06-18")
        listing = self.peer.request("tools/list")
        self.assertEqual(2, listing["id"])
        tools = listing["result"]["tools"]
        self.assertEqual(_TOOL_NAMES, {tool["name"] for tool in tools})
        self.assertEqual(len(_TOOL_NAMES), len(tools))
        for tool in tools:
            self.assertFalse(tool["inputSchema"]["additionalProperties"])

        malformed = self.peer.raw(b"{invalid json")
        self.assertEqual(-32700, malformed["error"]["code"])
        duplicate = self.peer.raw(b'{"jsonrpc":"2.0","method":"ping","id":40,"id":41}')
        self.assertEqual(-32700, duplicate["error"]["code"])
        invalid = self.peer.request("tools/call", {
            "name": "atlas_scan_delta", "arguments": {"runId": "offline-probe", "changedPaths": "app.py"},
        })
        self.assertEqual(-32602, invalid["error"]["code"])
        baseline = self.call("atlas_scan_delta")
        self.assertEqual(["app.py", "helper.py"], baseline["filesRead"])
        self.assertNotIn(".env", {row["path"] for row in baseline["document"]["codeGraph"]["files"]})

        result = self.call("atlas_record_binding", binding={
            "id": "bind-1", "target": "#review", "meaning": "订单复核",
            "plannedLink": "Review the order", "evidenceRefs": ["fixture-observation"],
        })
        binding = result["document"]["behaviorPlane"]["bindings"][0]
        self.assertEqual(("订单复核", "ai_report"), (binding["meaning"], binding["provenance"]))
        anchor, revision = self.record_step(baseline)
        self.export_receipt(baseline, anchor, revision)
        verified = self.call("atlas_attach_receipt", evidenceRef="trusted-check", stepId="review-order")
        step = verified["document"]["behaviorPlane"]["steps"][0]
        self.assertEqual("verified", step["status"])
        self.assertEqual("run_receipt", step["receipt"]["provenance"])

        self.helper.write_text(
            "def read_order():\n    with open('fixture.txt', 'w') as stream:\n        stream.write('test')\n",
            encoding="utf-8",
        )
        delta = self.call("atlas_scan_delta", changedPaths=["helper.py"])
        self.assertTrue(delta["incremental"])
        self.assertEqual(["helper.py"], delta["filesRead"])
        self.assertIn("app.py#review", delta["impactedSymbols"])
        checked = self.call("atlas_check_consistency")
        alerts = {item["code"] for item in checked["alerts"]}
        self.assertTrue({"readonly_side_effect", "stale_verification"}.issubset(alerts))
        self.assertEqual("stale", checked["document"]["behaviorPlane"]["steps"][0]["status"])
        self.assertFalse((self.root / "fixture.txt").exists())

        view = urlsplit(self.call("atlas_open_view")["url"])
        self.assertEqual("http", view.scheme)
        self.assertIn(view.hostname, {"127.0.0.1", "localhost"})
        self.assertIsNotNone(view.port)
        query = urlencode({"runId": "offline-probe", "frame": checked["frameId"], "symbol": "app.py#review"})
        token = parse_qs(view.fragment)["token"][0]
        request = Request(f"http://{view.netloc}/api/source?{query}", headers={"Authorization": "Bearer " + token})
        with build_opener(ProxyHandler({})).open(request, timeout=5) as response:
            source = json.load(response)
        self.assertEqual("def review():\n    return read_order()", source["text"])

    def test_refuses_an_old_receipt_after_an_unscanned_edit(self):
        self.initialize("2024-11-05")
        baseline = self.call("atlas_scan_delta")
        anchor, revision = self.record_step(baseline)
        self.export_receipt(baseline, anchor, revision)
        self.call("atlas_attach_receipt", evidenceRef="trusted-check", stepId="review-order")
        self.helper.write_text("def read_order():\n    return 9\n", encoding="utf-8")
        old = self.peer.request("tools/call", {
            "name": "atlas_attach_receipt",
            "arguments": {"runId": "offline-probe", "evidenceRef": "trusted-check", "stepId": "review-order"},
        })
        self.assertTrue(old["result"]["isError"])
        reported = self.call("atlas_record_binding", binding={
            "id": "binding-after-edit", "target": "app.py#review", "meaning": "核对订单",
            "plannedLink": "Review the order", "evidenceRefs": [],
        })
        self.assertNotEqual(baseline["headRevision"], reported["headRevision"])
        step = reported["document"]["behaviorPlane"]["steps"][0]
        self.assertEqual("stale", step["status"])
        self.assertEqual("trusted-check", step["receipt"]["evidenceRef"])
        checked = self.call("atlas_check_consistency")
        self.assertEqual(reported["headRevision"], checked["headRevision"])
        step = checked["document"]["behaviorPlane"]["steps"][0]
        self.assertEqual("stale", step["status"])

    def test_receipt_cannot_verify_another_project_step_or_rewritten_plan_with_the_same_anchor(self):
        self.initialize("2025-06-18")
        baseline = self.call("atlas_scan_delta")
        anchor, revision = self.record_step(baseline)
        self.export_receipt(baseline, anchor, revision, projectRoot=str(self.root.parent / "different-project"))
        foreign = self.peer.request("tools/call", {
            "name": "atlas_attach_receipt",
            "arguments": {"runId": "offline-probe", "evidenceRef": "trusted-check", "stepId": "review-order"},
        })
        self.assertTrue(foreign["result"]["isError"])
        self.assertIn("this project", foreign["result"]["content"][0]["text"])
        self.export_receipt(baseline, anchor, revision)
        self.record_step(baseline, "other-step", "Read a different order")
        other = self.peer.request("tools/call", {
            "name": "atlas_attach_receipt",
            "arguments": {"runId": "offline-probe", "evidenceRef": "trusted-check", "stepId": "other-step"},
        })
        self.assertTrue(other["result"]["isError"])
        self.assertIn("step and plan", other["result"]["content"][0]["text"])
        self.record_step(baseline, title="Read only orders from yesterday")
        replaced = self.peer.request("tools/call", {
            "name": "atlas_attach_receipt",
            "arguments": {"runId": "offline-probe", "evidenceRef": "trusted-check", "stepId": "review-order"},
        })
        self.assertTrue(replaced["result"]["isError"])
        self.assertIn("current step plan", replaced["result"]["content"][0]["text"])
        steps = self.call("atlas_check_consistency")["document"]["behaviorPlane"]["steps"]
        self.assertEqual(["planned", "planned"], [step["status"] for step in steps])


class AtlasAppWorktreeTests(unittest.TestCase):
    def page_request(self, client, manifest, frame_id, section, offset=0, **extra):
        return client.request("tools/call", {"name": "atlas_read_graph_page", "arguments": {
            "runId": manifest["runId"], "revision": manifest["revision"], "frameId": frame_id,
            "section": section, "offset": offset, **extra,
        }})

    def read_section(self, client, manifest, frame_id, section, **extra):
        offset, chunks = 0, []
        while offset is not None:
            reply = self.page_request(client, manifest, frame_id, section, offset, **extra)
            self.assertIn("result", reply)
            result = reply["result"]
            self.assertFalse(result["isError"], result.get("content"))
            wire_bytes = len(json.dumps(reply, ensure_ascii=True, separators=(",", ":"))) + 1
            self.assertLess(wire_bytes, 16 * 1024 * 1024)
            page = result["structuredContent"]
            for key, value in {"runId": manifest["runId"], "revision": manifest["revision"],
                               "frameId": frame_id, "section": section, "offset": offset, **extra}.items():
                self.assertEqual(value, page[key])
            chunks.append(page["chunk"])
            if page["nextOffset"] is not None:
                self.assertGreater(page["nextOffset"], offset)
            offset = page["nextOffset"]
        return json.loads("".join(chunks)), len(chunks)

    def test_codex_sidebar_opens_only_the_worktree_selected_from_a_chat(self):
        catalog = Mock()
        checkout = ROOT / "fixture-worktree"
        chat = {"id": "chat-a", "title": "Atlas test chat", "cwd": str(ROOT)}
        worktree = {"id": "tree-b", "path": str(checkout), "branch": "second", "current": False}
        catalog.list_threads.return_value = {"threads": [chat], "nextCursor": "second-page"}
        catalog.list_worktrees.return_value = {"worktrees": [worktree]}
        catalog.resolve_worktree.return_value = checkout
        worktrees = Mock()
        opened = {"runId": "picked-graph", "projectName": checkout.name, "frameId": "1"}
        worktrees.open_checkout.return_value = opened
        app = AtlasApp(None, ROOT / "atlas-ui", "codex", worktrees=worktrees, codex_catalog=catalog)
        protocol = Protocol(None, app)

        def request(method, **params):
            return protocol.dispatch({"jsonrpc": "2.0", "method": method, "id": 1, "params": params})

        def tool(name, **arguments):
            reply = request("tools/call", name=name, arguments=arguments)["result"]
            self.assertFalse(reply["isError"], reply)
            return reply["structuredContent"]

        tools = {row["name"]: row for row in request("tools/list")["result"]["tools"]}
        for name in ("atlas_list_chats", "atlas_list_worktrees", "atlas_open_worktree"):
            self.assertEqual(["app"], tools[name]["_meta"]["ui"]["visibility"])
        sidebar_uri = tools["atlas_home"]["_meta"]["ui"]["resourceUri"]
        graph_uri = tools["atlas_thread"]["_meta"]["ui"]["resourceUri"]
        self.assertEqual("ui://modot-atlas/living-worktree-v3.html", graph_uri)
        self.assertEqual("ui://modot-atlas/workspaces-v4.html", sidebar_uri)
        resources = request("resources/list")["result"]["resources"]
        self.assertEqual({sidebar_uri, graph_uri}, {entry["uri"] for entry in resources})
        sidebar_html = request("resources/read", uri=sidebar_uri)["result"]["contents"][0]["text"]
        graph_html = request("resources/read", uri=graph_uri)["result"]["contents"][0]["text"]
        self.assertIn('data-atlas-entry="workspaces"', sidebar_html)
        self.assertNotIn('data-atlas-entry="workspaces"', graph_html)
        for html in (sidebar_html, graph_html):
            self.assertIn('data-atlas-paged="true"', html)
        self.assertEqual({"workspacePicker": True}, tool("atlas_home"))
        self.assertEqual([], catalog.mock_calls)
        self.assertEqual([chat], tool("atlas_list_chats", cursor="first-page")["threads"])
        catalog.list_threads.assert_called_once_with("first-page")
        self.assertEqual([worktree], tool("atlas_list_worktrees", threadId="chat-a")["worktrees"])
        catalog.list_worktrees.assert_called_once_with("chat-a")
        worktrees.open_checkout.assert_not_called()
        path = request("tools/call", name="atlas_open_worktree",
                       arguments={"threadId": "chat-a", "worktreeId": "tree-b", "path": str(ROOT)})
        self.assertEqual(-32602, path["error"]["code"])
        self.assertEqual(opened, tool("atlas_open_worktree", threadId="chat-a", worktreeId="tree-b"))
        catalog.resolve_worktree.assert_called_once_with("chat-a", "tree-b")
        worktrees.open_checkout.assert_called_once_with(checkout, saved=True)

    def test_open_switch_read_and_refresh_two_linked_worktrees(self):
        temp = Path(self.enterContext(tempfile.TemporaryDirectory(prefix="atlas-app-worktrees-")))
        first, second, cache = (temp / name for name in ("first", "second", "cache"))
        git_executable = os.environ.get("HARNESS_GIT", "git")
        first.mkdir()

        def git(root, *args):
            subprocess.run([git_executable, "-C", str(root), *args], check=True, capture_output=True)

        def edit(root, label):
            (root / "app.py").write_bytes(f"def identify():\n    return {label!r}\n".encode("utf-8"))

        git(first, "init")
        git(first, "config", "core.autocrlf", "false")
        edit(first, "committed")
        (first / "existing-report.json").write_bytes(b" " * 4096)
        ignore = b"generated.py\n.scratch/tracked.py\n"
        (first / ".gitignore").write_bytes(ignore)
        scratch = first / ".scratch"
        scratch.mkdir()
        (scratch / "tracked.py").write_bytes(b"def tracked():\n    pass\n")
        git(first, "add", "app.py", "existing-report.json", ".gitignore")
        git(first, "add", "-f", ".scratch/tracked.py")
        git(first, "-c", "user.name=Atlas Test", "-c", "user.email=atlas@example.invalid",
            "commit", "-m", "Start")
        git(first, "update-ref", "refs/heads/master", "HEAD")
        git(first, "worktree", "add", "-b", "second", str(second))
        catalog = CodexCatalog("unused-in-offline-test", git_executable)
        catalog._checkout = Mock(return_value=second)
        choices = catalog.list_worktrees("chat-b")["worktrees"]
        self.assertEqual([str(second), str(first)], [entry["path"] for entry in choices])
        self.assertTrue(choices[0]["current"])
        self.assertTrue(all(isinstance(entry["committedAt"], int) for entry in choices))
        nested_repo = first / "嵌套仓库"
        nested_repo.mkdir()
        git(nested_repo, "init")
        (nested_repo / "inner.py").write_bytes(b"def inner():\n    pass\n")
        git(nested_repo, "add", "inner.py")
        git(nested_repo, "-c", "user.name=Atlas Test", "-c", "user.email=atlas@example.invalid",
            "commit", "-m", "Separate repository")
        status_rows = subprocess.run(
            [git_executable, "-C", str(first), "status", "--porcelain=v1", "-z", "--untracked-files=all"],
            check=True, capture_output=True,
        ).stdout.decode("utf-8").split("\0")
        self.assertIn("?? 嵌套仓库/", status_rows)
        edit(first, "first checkout")
        (first / "new-report.json").write_bytes(b" " * 4096)
        for checkout in (first, second):
            (checkout / ".scratch" / "untracked.py").write_bytes(b"def untracked():\n    pass\n")
            (checkout / "generated.py").write_bytes(b"def generated():\n    pass\n")
            (checkout / "新文件.py").write_bytes(b"def new_file():\n    pass\n")
        edit(second, "second checkout")
        git(second, "add", "app.py")
        nested = second / "nested"
        nested.mkdir()

        def peer(cwd, host="codex"):
            stderr = self.enterContext(tempfile.TemporaryFile())
            candidate = _Peer(None, cache, None, stderr, host, cwd=cwd, git=git_executable,
                              skip_untracked_under=scratch, respect_git_ignore_for=first)
            self.addCleanup(candidate.close)
            return candidate

        def call(client, name, **arguments):
            reply = client.request("tools/call", {"name": name, "arguments": arguments})
            self.assertIn("result", reply)
            self.assertFalse(reply["result"]["isError"], reply)
            return reply["result"]["structuredContent"]

        def verify(client, opened, checkout, label, status, *, ignore_changed=False):
            args = {"runId": opened["runId"]}
            view = call(client, "atlas_read_graph", **args)
            frame = view["timeline"][-1]
            self.assertEqual(opened["frameId"], frame["id"])
            if "revision" in view:
                self.assertEqual({"runId", "projectName", "worktreePath", "activeId", "timeline",
                                  "revision", "gitChangeCount"}, set(view))
                self.assertTrue(all(set(item) == {"id", "label"} for item in view["timeline"]))
                document, _ = self.read_section(client, view, frame["id"], "architecture")
                self.assertEqual({"files"}, set(document["codeGraph"]))
                self.assertEqual([], document["behaviorPlane"]["entrypoints"])
                symbols, _ = self.read_section(client, view, frame["id"], "symbols")
                self.assertNotIn("files", symbols["codeGraph"])
                self.assertIn("app.py#identify", {row["id"] for row in symbols["behaviorPlane"]["entrypoints"]})
                document = {**document, **symbols, "codeGraph": {**document["codeGraph"], **symbols["codeGraph"]}}
                validate_atlas(document)
                changes, _ = self.read_section(client, view, frame["id"], "gitChanges")
                self.assertEqual(len(changes), view["gitChangeCount"])
                source, _ = self.read_section(client, view, frame["id"], "source", symbolId="app.py#identify")
                self.assertEqual(source, call(client, "atlas_read_source", **args,
                                              frameId=frame["id"], symbolId="app.py#identify"))
            else:
                document = frame["document"]
                changes = view["gitChanges"]
                source = call(client, "atlas_read_source", **args, frameId=frame["id"], symbolId="app.py#identify")
            self.assertEqual(str(checkout), document["scope"]["projectRoot"])
            graph = document["codeGraph"]
            self.assertTrue(any(node["id"] == "app.py#identify" and node["change"] == "modified"
                                for node in graph["nodes"]))
            expected = {"app.py": status, ".scratch/untracked.py": "??"}
            graph_paths = {file["path"] for file in graph["files"]}
            self.assertIn(".scratch/tracked.py", graph_paths)
            self.assertEqual(checkout != first, ".scratch/untracked.py" in graph_paths)
            self.assertEqual(checkout != first, "generated.py" in graph_paths)
            self.assertEqual(not ignore_changed, "新文件.py" in graph_paths)
            if checkout == first:
                expected["嵌套仓库/"] = "??"
                expected["new-report.json"] = "??"
                self.assertFalse(any(node["path"].startswith("嵌套仓库/") for node in graph["nodes"]))
            self.assertNotIn("existing-report.json", graph_paths)
            self.assertNotIn("new-report.json", graph_paths)
            if ignore_changed:
                expected[".gitignore"] = " M"
            else:
                expected["新文件.py"] = "??"
            self.assertEqual(expected, {entry["path"]: entry["status"] for entry in changes})
            self.assertIn(label, source["text"])
            return view

        left, right = peer(first), peer(nested)
        tools = {tool["name"]: tool for tool in left.request("tools/list")["result"]["tools"]}
        tab = tools["atlas_thread"]
        self.assertEqual(["app"], tools["atlas_read_graph_page"]["_meta"]["ui"]["visibility"])
        self.assertEqual("Atlas 图谱", tab["title"])
        self.assertEqual({"entrypoints": [{"type": "thread"}]}, tab["_meta"]["openai/ui"])
        self.assertEqual(["app"], tab["_meta"]["ui"]["visibility"])
        self.assertEqual({}, tab["inputSchema"]["properties"])
        self.assertIn("聊天", call(left, "atlas_home")["notice"])
        self.assertFalse(cache.exists(), "The global entrypoint should not scan a worktree.")
        left_open = call(left, "atlas_thread")
        right_open = call(right, "atlas_thread")
        warm = call(left, "atlas_show_graph")
        self.assertTrue(warm["cached"])
        self.assertEqual(left_open["frameId"], warm["frameId"])
        self.assertEqual(left_open["runId"], warm["runId"])
        self.assertNotEqual(left_open["runId"], right_open["runId"])
        left_payload = left.request("tools/call", {
            "name": "atlas_read_graph", "arguments": {"runId": left_open["runId"]},
        })["result"]
        self.assertIn("timeline", left_payload["structuredContent"])
        self.assertEqual([{"type": "text", "text": "已读取 Atlas 图谱。"}], left_payload["content"])
        left_view = verify(left, left_open, first, "first checkout", " M")
        right_view = verify(right, right_open, second, "second checkout", "M ")
        self.assertEqual(left_view["revision"], left_payload["structuredContent"]["revision"])
        self.assertTrue(self.page_request(left, right_view, right_view["activeId"], "symbols")["result"]["isError"])
        self.assertTrue(self.page_request(right, right_view, "missing", "symbols")["result"]["isError"])
        self.assertTrue(self.page_request(right, right_view, right_view["activeId"], "source")["result"]["isError"])
        self.assertTrue(self.page_request(right, right_view, right_view["activeId"], "architecture",
                                          symbolId="app.py#identify")["result"]["isError"])
        self.assertTrue(self.page_request(right, right_view, right_view["activeId"], "source", 1,
                                          symbolId="新文件.py#new_file")["result"]["isError"])
        foreign = right.request("tools/call", {"name": "atlas_read_graph",
                                "arguments": {"runId": left_open["runId"]}})
        self.assertTrue(foreign["result"]["isError"])
        edit(second, "second edited after opening")
        unreadable = self.page_request(right, right_view, right_view["activeId"], "source", symbolId="app.py#identify")
        self.assertTrue(unreadable["result"]["isError"])
        self.assertIn("working copy has changed", unreadable["result"]["content"][0]["text"])
        refreshed = call(right, "atlas_refresh_graph", runId=right_open["runId"])
        self.assertNotEqual(right_open["frameId"], refreshed["frameId"])
        new_view = verify(right, refreshed, second, "second edited after opening", "MM")
        self.assertNotEqual(right_view["revision"], new_view["revision"])
        self.assertTrue(self.page_request(right, right_view, right_view["activeId"], "symbols")["result"]["isError"])
        history, _ = self.read_section(right, new_view, right_view["activeId"], "architecture")
        current, _ = self.read_section(right, new_view, new_view["activeId"], "architecture")
        self.assertNotEqual(history["scope"]["headRevision"], current["scope"]["headRevision"])
        verify(left, left_open, first, "first checkout", " M")

        reopened = peer(first)
        saved = call(reopened, "atlas_thread")
        self.assertTrue(saved["cached"])
        self.assertEqual(left_open["frameId"], saved["frameId"])
        saved_view = verify(reopened, saved, first, "first checkout", " M")
        run_id = saved["runId"]
        update = call(reopened, "atlas_update_worktree", runId=run_id)
        deadline = monotonic() + 8
        while update["state"] == "pending" and monotonic() < deadline:
            sleep(0.02)
            update = call(reopened, "atlas_update_worktree", runId=run_id, updateId=update["updateId"])
        self.assertEqual("done", update["state"])
        self.assertFalse(update["changed"])
        self.assertEqual(0, update["filesRead"])
        compared = call(reopened, "atlas_compare_master", runId=run_id,
                        revision=saved_view["revision"], frameId=saved_view["activeId"])
        compared_view = call(reopened, "atlas_read_graph", runId=compared["runId"], paged=True)
        self.assertEqual(run_id, compared_view["comparison"]["originalRunId"])
        diff, _ = self.read_section(reopened, compared_view, compared_view["activeId"], "diff", path="app.py")
        self.assertIn("-    return 'committed'", diff["text"])
        self.assertIn("+    return 'first checkout'", diff["text"])
        self.assertEqual(saved_view["revision"], call(reopened, "atlas_read_graph", runId=run_id)["revision"])

        server = "modot-atlas-graph_atlas"

        def host_arguments(checkout, conversation):
            bound = bind({
                "toolCall": {"name": "call_mcp_tool", "args": {
                    "ServerName": server, "ToolName": "atlas_show_graph", "Arguments": {},
                }},
                "cwd": str(checkout), "workspacePaths": [str(first)],
                "conversationId": conversation,
            }, server, cache)
            self.assertEqual("allow", bound["decision"])
            return bound["overwrite"]["Arguments"]

        shared = peer(first, "antigravity")
        tools = {tool["name"]: tool for tool in shared.request("tools/list")["result"]["tools"]}
        self.assertNotIn("atlas_thread", tools)
        self.assertEqual(["app"], tools["atlas_read_graph_page"]["_meta"]["ui"]["visibility"])
        missing = shared.request("tools/call", {"name": "atlas_show_graph"})
        self.assertTrue(missing["result"]["isError"])
        home = tools["atlas_home"]["_meta"]["ui"]["resourceUri"]
        self.assertNotEqual(home, tools["atlas_show_graph"]["_meta"]["ui"]["resourceUri"])
        self.assertIn('data-atlas-entry="opened-worktrees"',
                      shared.request("resources/read", {"uri": home})["result"]["contents"][0]["text"])
        self.assertEqual([], call(shared, "atlas_home")["openedWorktrees"])
        ag_left = call(shared, "atlas_show_graph", **host_arguments(first, "first-chat"))
        unopened = host_arguments(nested, "unopened-chat")
        picked = call(shared, "atlas_home")["openedWorktrees"]
        self.assertEqual([(ag_left["runId"], str(first))],
                         [(row["runId"], row["path"]) for row in picked])
        self.assertNotEqual(unopened["worktreeTicket"], picked[0]["runId"])
        ag_right = call(shared, "atlas_show_graph", **host_arguments(nested, "second-chat"))
        restarted = peer(first, "antigravity")
        picked = call(restarted, "atlas_home")["openedWorktrees"]
        self.assertEqual({(ag_left["runId"], str(first)), (ag_right["runId"], str(second))},
                         {(row["runId"], row["path"]) for row in picked})
        for row in picked:
            manifest = call(restarted, "atlas_read_graph", runId=row["runId"], paged=True)
            self.assertEqual(row["path"], manifest["worktreePath"])
            self.assertEqual(row["frameId"], manifest["activeId"])
        ag_manifest = call(shared, "atlas_read_graph", runId=ag_right["runId"], paged=True)
        self.assertEqual(str(second), ag_manifest["worktreePath"])
        self.assertNotIn("document", ag_manifest["timeline"][-1])
        verify(shared, ag_left, first, "first checkout", " M")
        verify(shared, ag_right, second, "second edited after opening", "MM")
        edit(second, "Antigravity refreshed")
        ag_refreshed = call(shared, "atlas_refresh_graph", runId=ag_right["runId"])
        verify(shared, ag_refreshed, second, "Antigravity refreshed", "MM")
        verify(shared, ag_left, first, "first checkout", " M")

        (first / ".gitignore").write_bytes(ignore + "新文件.py\n".encode("utf-8"))
        refreshed = call(left, "atlas_refresh_graph", runId=left_open["runId"])
        self.assertNotEqual(left_open["frameId"], refreshed["frameId"])
        view = verify(left, refreshed, first, "first checkout", " M", ignore_changed=True)
        (first / "git-only.txt").write_text("Git changes only", encoding="utf-8")
        git_only = call(left, "atlas_refresh_graph", runId=left_open["runId"])
        self.assertEqual(refreshed["frameId"], git_only["frameId"])
        git_view = call(left, "atlas_read_graph", runId=left_open["runId"])
        self.assertNotEqual(view["revision"], git_view["revision"])
        self.assertTrue(self.page_request(left, view, view["activeId"], "gitChanges")["result"]["isError"])
        changes, _ = self.read_section(left, git_view, git_view["activeId"], "gitChanges")
        self.assertIn({"path": "git-only.txt", "status": "??"}, changes)

    def test_worktree_symbol_and_source_pages_split_large_stdin_replies(self):
        temp = Path(self.enterContext(tempfile.TemporaryDirectory(prefix="atlas-app-pages-")))
        project = temp / "project"
        project.mkdir()
        git = os.environ.get("HARNESS_GIT", "git")
        subprocess.run([git, "-C", str(project), "init"], check=True, capture_output=True)
        (project / "调用.py").write_bytes(("未知方法()\n" * 30_000).encode("utf-8"))
        source = "def selected():\n    # " + "\x01" * 800_000 + "\n    return 1"
        (project / "source.py").write_bytes((source + "\n").encode("utf-8"))
        stderr = self.enterContext(tempfile.TemporaryFile())
        client = _Peer(None, temp / "cache", None, stderr, "codex", cwd=project, git=git,
                       max_file_bytes=1024 * 1024)
        self.addCleanup(client.close)

        opened = client.request("tools/call", {"name": "atlas_thread"})["result"]
        self.assertFalse(opened["isError"], opened)
        run_id = opened["structuredContent"]["runId"]
        manifest = client.request("tools/call", {"name": "atlas_read_graph", "arguments": {"runId": run_id}})
        view = manifest["result"]["structuredContent"]
        symbols, parts = self.read_section(client, view, view["activeId"], "symbols")
        self.assertGreater(parts, 1)
        self.assertEqual(30_000, sum(row["path"] == "调用.py" and row["name"] == "未知方法"
                                     for row in symbols["codeGraph"]["unresolved"]))
        actual, parts = self.read_section(client, view, view["activeId"], "source", symbolId="source.py#selected")
        self.assertGreater(parts, 1)
        self.assertTrue(actual["text"].rstrip("\n") == source, "Source changed during pagination.")


if __name__ == "__main__":
    unittest.main()
