---
name: dual-plane-atlas
description: Update a Dual-Plane Project Atlas after investigating unfamiliar application behavior, changing module boundaries, or completing a real verification run.
---

# Dual-Plane Project Atlas

Use one Atlas run ID for the current task. Use tool discovery to confirm the Atlas tools are connected to the intended project.

1. Get the structure with `atlas_scan_delta`. Give `baseRevision` when comparing against a specific Git tree. After editing, supply the complete list of changed project-relative files since your last scan. Request a full scan if the list is uncertain.
2. When explaining an unfamiliar codebase or updating architectural boundaries, you may optionally call `atlas_record_architecture` with a neutral layer template (`mode`, `summary`, `layers[]`, `domains[]`, `submodules[]`, `relations[]`, `fileRoles[]`). Choose only the number of layers and names that genuinely fit the project (1 layer or `flat` mode for small projects; never invent empty layers). Every path and relation is verified by the host against the live static snapshot. To incrementally break up an oversized domain or demote a noisy shared utility hub to the bottom base tray without rewriting the whole architecture, call `atlas_refine_domain` with `action: "split" | "merge" | "demote" | "restore"`.
3. To explain how key user scenarios execute end-to-end with conditions and fallbacks, call `atlas_record_flow` with numbered steps (`title`, `path`, optional `symbolId`, `input`, `action`, `output`, `branches[]`). Every path and symbol is verified against the live snapshot and automatically marked stale if its source changes.
4. After exploring an unfamiliar object, use `atlas_record_binding` to record its observed name or endpoint, its meaning, the proposed linkage, and the references you consulted. For a verifiable business step, use `atlas_record_behavior` with the symbol IDs, project-relative paths, line ranges and SHA-256 values from the current Atlas scan. Treat measured structure and AI reports as distinct evidence.
5. Run the actual check. If the configured host exports the result, use `atlas_attach_receipt` with its evidence reference and the step ID. A step without a host receipt is planned. Use the result returned by the tool when reporting verified, failed, or stale status.
6. After a boundary change or a check, call `atlas_check_consistency`. Review the returned alert anchors, stale evidence and unresolved calls. Use `atlas_open_view` when the user wants to inspect the run in the browser (append `/living` for the layered architecture and logic-flow explorer).
