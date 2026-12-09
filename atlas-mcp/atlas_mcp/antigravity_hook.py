"""Pass the Antigravity conversation's workspace to its Atlas stdio server."""

import argparse
from hashlib import sha256
import json
from pathlib import Path
import sys
from tempfile import NamedTemporaryFile


TOOL = "atlas_show_graph"


def bind(event, server, cache):
    call = event.get("toolCall") or {}
    name = call.get("name")
    args = call.get("args") or {}
    lazy = name == "call_mcp_tool"
    if lazy:
        if args.get("ServerName") != server or args.get("ToolName") != TOOL:
            return {"decision": "allow"}
    elif name != f"mcp_{server}_{TOOL}":
        return {"decision": "allow"}
    conversation = event.get("conversationId")
    directory = Path(event["cwd"]) if event.get("cwd") else None
    # The workspace list can also contain the original project alongside its worktree.
    if not conversation or not event.get("workspacePaths") or directory is None or not directory.is_absolute():
        return {"decision": "deny", "reason": "Atlas 需要当前聊天明确关联一个 Git 工作树。"}
    ticket = persist_worktree_binding(conversation, directory, cache / "worktree-bindings")
    # Atlas has no model-supplied inputs for opening the current checkout.
    bound = {"worktreeTicket": ticket}
    return {"decision": "allow", "overwrite": {"Arguments": bound} if lazy else bound}


def worktree_ticket(conversation, directory):
    return "atlas-worktree-" + sha256(f"{conversation}\0{directory}".encode("utf-8")).hexdigest()


def persist_worktree_binding(conversation, directory, bindings):
    """Save a resolved checkout for a chat; never use model-supplied paths."""
    directory = directory.resolve()
    ticket = worktree_ticket(conversation, directory)
    bindings.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(mode="w", encoding="utf-8", dir=bindings, delete=False) as handle:
        temp = Path(handle.name)
        json.dump({"directory": str(directory)}, handle)
    try:
        temp.replace(bindings / (ticket + ".json"))
    finally:
        temp.unlink(missing_ok=True)
    return ticket


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--server", required=True)
    parser.add_argument("--cache", type=Path, required=True)
    args = parser.parse_args()
    try:
        event = json.load(sys.stdin.buffer)
        result = bind(event, args.server, args.cache)
    except (OSError, ValueError):
        result = {"decision": "deny", "reason": "Atlas 无法取得当前聊天的工作树目录。"}
    print(json.dumps(result, ensure_ascii=True), flush=True)


if __name__ == "__main__":
    main()
