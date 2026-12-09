"""Check metadata-only Antigravity lookup and Codex-compatible worktree choices."""

import os
from pathlib import Path
from shutil import which
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import Mock
from urllib.parse import quote


ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "atlas-core"), str(ROOT / "atlas-mcp")]
from atlas_mcp.antigravity_catalog import AntigravityCatalog
from atlas_mcp.service import ServiceError


class AntigravityCatalogTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.git = os.environ.get("HARNESS_GIT") or which("git")
        if not cls.git:
            raise unittest.SkipTest("Git is required")
        cls.directory = tempfile.TemporaryDirectory(prefix="atlas-catalog-")
        cls.addClassCleanup(cls.directory.cleanup)
        cls.workspace = Path(cls.directory.name).resolve()
        cls.first = cls.workspace / "测试 main"
        cls.second = cls.workspace / "测试 second"
        cls.unlisted = cls.workspace / "another worktree"
        cls.first.mkdir()

        def git(*args):
            subprocess.run([cls.git, "-C", str(cls.first), "-c", "user.name=Atlas",
                            "-c", "user.email=atlas@example.invalid", *args],
                           check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

        git("init", "--initial-branch=master")
        git("commit", "--allow-empty", "-m", "Synthetic master")
        git("worktree", "add", "-b", "second", str(cls.second))
        git("worktree", "add", "-b", "unlisted", str(cls.unlisted))
        cls.unknown_workspace = cls.workspace / "not configured"
        cls.unknown_workspace.mkdir()

    @staticmethod
    def session(session_id, cwd, time):
        path = cwd.as_posix()
        if os.name == "nt":
            path = "/" + quote(path, safe="/")
        return {"sessionId": session_id, "title": "同名聊天", "cwd": path, "updatedAt": time}

    def setUp(self):
        self.catalog = AntigravityCatalog("unused-fixture", self.git, {
            self.workspace: (self.first, self.second),
        })
        self.addCleanup(self.catalog.close)
        initial = [self.session("second", self.second, "2026-12-09T02:00:00Z"),
                   self.session("fork", self.workspace, "2026-12-09T01:00:00Z")]
        following = [self.session("first", self.first, "2026-12-09T00:00:00Z"),
                     self.session("unknown-workspace", self.unknown_workspace, "2026-12-08T23:00:00Z")]

        def request(method, params):
            self.assertEqual("session/list", method)
            return ({"sessions": following} if params == {"cursor": "following"}
                    else {"sessions": initial, "nextCursor": "following"})

        self.catalog._process.request = Mock(side_effect=request)

    def test_duplicate_titles_keep_ids_dates_and_decode_windows_worktree(self):
        page = self.catalog.list_threads()
        self.assertEqual(["同名聊天", "同名聊天"], [row["title"] for row in page["threads"]])
        self.assertEqual(["second", "fork"], [row["id"] for row in page["threads"]])
        self.assertEqual("2026-12-09T02:00:00Z", page["threads"][0]["updatedAt"])
        self.assertEqual(self.second, Path(page["threads"][0]["cwd"]).resolve())
        self.assertEqual("following", page["nextCursor"])

    def test_current_checkout_is_discovered_and_opened_from_visible_chat(self):
        for chat, expected in (("first", self.first), ("second", self.second)):
            options = self.catalog.list_worktrees(chat)["worktrees"]
            self.assertEqual(3, len(options))
            self.assertEqual([True, False, False], [option["current"] for option in options])
            self.assertEqual(expected, self.catalog.resolve_worktree(chat, options[0]["id"]))
            self.assertIsInstance(options[0]["committedAt"], int)
        with self.assertRaises(ServiceError):
            self.catalog.resolve_worktree("first", str(self.second))
        with self.assertRaises(ServiceError):
            self.catalog.list_worktrees("no recorded chat")

    def test_ambiguous_workspace_requires_explicit_selection_of_known_repositories(self):
        choices = self.catalog.list_worktrees("fork")["worktrees"]
        self.assertEqual({self.first, self.second}, {Path(row["path"]) for row in choices})
        self.assertFalse(any(row["current"] for row in choices))
        self.assertEqual(Path(choices[0]["path"]), self.catalog.resolve_worktree("fork", choices[0]["id"]))
        rows = self.catalog.list_worktrees("first")["worktrees"]
        unlisted = next(row for row in rows if Path(row["path"]) == self.unlisted)
        with self.assertRaises(ServiceError):
            self.catalog.resolve_worktree("fork", unlisted["id"])
        unknown = self.catalog.list_worktrees("unknown-workspace")
        self.assertEqual([], unknown["worktrees"])
        self.assertTrue(unknown["notice"])


if __name__ == "__main__":
    unittest.main()
