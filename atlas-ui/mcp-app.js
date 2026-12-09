function mountAtlasMcpApp(root) {
  const host = window.parent;
  const sidebar = root.dataset.atlasEntry === "workspaces";
  const openedSidebar = root.dataset.atlasEntry === "opened-worktrees";
  const paged = root.dataset.atlasPaged === "true";
  const displayModes = ["inline", "fullscreen"];
  const pending = new Map();
  let requestId = 0;
  let graphRequest = 0;
  let runId = null;
  let pagedView = null;
  let context = {};
  let connected = false;
  let closed = false;
  let changingMode = false;
  let reportedSize = "";

  function send(message) {
    host.postMessage({ jsonrpc: "2.0", ...message }, "*");
  }

  function request(method, params, signal) {
    if (closed || signal?.aborted) {
      return Promise.reject(new DOMException("图谱请求已取消", "AbortError"));
    }
    const id = `atlas-${++requestId}`;
    return new Promise((resolve, reject) => {
      const finish = (message) => {
        pending.delete(id);
        signal?.removeEventListener("abort", cancel);
        if (message?.error) {
          const detail = message.error.message;
          reject(new Error(typeof detail === "string" && detail.trim() ? detail : "图谱宿主未完成请求"));
        } else if (message) resolve(message.result);
        else reject(new DOMException("图谱请求已取消", "AbortError"));
      };
      const cancel = () => finish();
      signal?.addEventListener("abort", cancel, { once: true });
      pending.set(id, finish);
      send({ id, method, params });
    });
  }

  async function readTool(name, args, signal) {
    const result = await request("tools/call", { name, arguments: args }, signal);
    if (result?.isError) throw new Error(toolErrorText(result) || "图谱操作失败。");
    if (!result?.structuredContent) throw new Error("图谱数据不可用");
    return result.structuredContent;
  }

  async function readSection(view, frameId, section, { signal, symbolId, path, generation = graphRequest } = {}) {
    if (!view || closed || signal?.aborted) throw new DOMException("图谱请求已取消", "AbortError");
    const scope = { runId: view.runId, revision: view.revision, frameId, section };
    if (symbolId !== undefined) scope.symbolId = symbolId;
    if (path !== undefined) scope.path = path;
    const chunks = [];
    let offset = 0;
    while (offset !== null) {
      const page = await readTool("atlas_read_graph_page", { ...scope, offset }, signal);
      if (generation !== graphRequest || closed || signal?.aborted) {
        throw new DOMException("图谱请求已取消", "AbortError");
      }
      if (Object.entries(scope).some(([key, value]) => page[key] !== value)
          || page.offset !== offset || typeof page.chunk !== "string"
          || (page.nextOffset !== null && (!Number.isSafeInteger(page.nextOffset) || page.nextOffset <= offset))) {
        throw new Error("图谱分页与当前工作树或版本不一致，请刷新后重试。");
      }
      chunks.push(page.chunk);
      offset = page.nextOffset;
    }
    return JSON.parse(chunks.join(""));
  }

  root.classList.add("lv-standalone-root");
  const viewer = mountLivingAtlasViewer({
    root,
    loadFrame: paged ? ({ frameId, section, signal }) => readSection(pagedView, frameId, section, { signal }) : undefined,
    async loadSource({ frameId, symbolId, signal }) {
      const sourceRun = runId;
      const sourceView = pagedView;
      try {
        const source = paged
          ? await readSection(sourceView, frameId, "source", { signal, symbolId })
          : await readTool("atlas_read_source", { runId: sourceRun, frameId, symbolId }, signal);
        if (sourceRun === runId && sourceView === pagedView && typeof source?.text === "string") return source;
      } catch (error) {
        if (paged || error.name === "AbortError") throw error;
      }
      throw new Error("源码读取失败，请重新打开图谱中的文件。");
    },
  });

  const modeButton = document.createElement("button");
  modeButton.className = "lv-seg-btn";
  modeButton.type = "button";
  modeButton.dataset.atlasDisplayMode = "";
  modeButton.hidden = true;
  const refreshButton = document.createElement("button");
  refreshButton.className = "lv-seg-btn";
  refreshButton.type = "button";
  refreshButton.textContent = "刷新图谱";
  refreshButton.hidden = true;
  const compareButton = document.createElement("button");
  compareButton.className = "lv-seg-btn";
  compareButton.type = "button";
  compareButton.textContent = "与 master 比较";
  compareButton.hidden = true;
  const updateStatus = document.createElement("span");
  updateStatus.className = "lv-mcp-picker-status";
  updateStatus.setAttribute("role", "status");
  updateStatus.hidden = true;
  const gitDetails = document.createElement("details");
  gitDetails.className = "lv-mcp-git";
  gitDetails.hidden = true;
  const gitSummary = document.createElement("summary");
  gitSummary.className = "lv-seg-btn";
  const gitPanel = document.createElement("div");
  gitPanel.className = "lv-mcp-git-panel";
  gitDetails.append(gitSummary, gitPanel);
  root.querySelector(".lv-bar-right").append(updateStatus, gitDetails, compareButton, refreshButton, modeButton);
  const graphBar = root.querySelector(".lv-bar");
  let gitChanges = [];
  let loadingGitView = null;
  let worktreePath = "";
  let diffRequest = null;

  async function showFileDiff(path, output) {
    diffRequest?.abort();
    const controller = new AbortController();
    diffRequest = controller;
    const view = pagedView;
    output.hidden = false;
    output.setAttribute("aria-label", `${path} 的差异`);
    output.textContent = "正在读取文件差异…";
    try {
      const diff = await readSection(view, view.activeId, "diff", { path, signal: controller.signal });
      if (view !== pagedView || controller.signal.aborted) return;
      if (diff.path !== path || typeof diff.text !== "string") throw new Error("文件差异与当前选择不一致。");
      const text = document.createElement("pre");
      text.tabIndex = 0;
      text.textContent = diff.text || "这个文件没有可显示的文本差异。";
      output.replaceChildren(text);
    } catch (error) {
      if (view === pagedView && error.name !== "AbortError") output.textContent = error.message;
    }
  }

  async function renderGitChanges() {
    if (!gitDetails.open) return;
    if (gitChanges === null) {
      const view = pagedView;
      if (loadingGitView === view) return;
      loadingGitView = view;
      gitPanel.textContent = "正在读取 Git 变更…";
      try {
        const changes = await readSection(view, view.activeId, "gitChanges");
        if (pagedView !== view || closed) return;
        if (!Array.isArray(changes) || changes.length !== view.gitChangeCount) throw new Error("Git 变更数据不完整。");
        gitChanges = changes;
      } catch (error) {
        if (pagedView === view && !closed && error.name !== "AbortError") gitPanel.textContent = error.message;
        return;
      } finally {
        if (loadingGitView === view) loadingGitView = null;
      }
      if (!gitDetails.open) return;
    }
    const rows = document.createDocumentFragment();
    const comparison = pagedView?.comparison;
    const heading = document.createElement("div");
    heading.className = "lv-mcp-git-path";
    heading.textContent = [worktreePath, comparison && `${comparison.baseRef} · ${comparison.baseRevision.slice(0, 12)}`]
      .filter(Boolean).join(" · ");
    rows.append(heading);
    if (!gitChanges.length) rows.append(document.createTextNode(comparison ? "工作树与 master 没有文件差异" : "工作树没有 Git 变更"));
    const diff = document.createElement("div");
    diff.className = "lv-mcp-git-diff";
    diff.setAttribute("role", "region");
    diff.hidden = true;
    for (const change of gitChanges) {
      const row = document.createElement("div");
      const status = document.createElement("code");
      status.textContent = change.status;
      status.title = comparison ? ({ A: "新增", M: "修改", D: "删除" })[change.status] || "差异"
        : change.status === "??" ? "未跟踪" : "左列为暂存状态，右列为工作区状态";
      const path = change.previousPath ? `${change.previousPath} → ${change.path}` : change.path;
      row.append(status);
      if (comparison) {
        const file = document.createElement("button");
        file.type = "button";
        file.className = "lv-mcp-git-diff-file";
        file.textContent = path;
        file.addEventListener("click", () => {
          row.after(diff);
          void showFileDiff(change.path, diff);
        });
        row.append(file);
      } else row.append(document.createTextNode(path));
      rows.append(row);
    }
    gitPanel.replaceChildren(rows);
  }
  gitDetails.addEventListener("toggle", renderGitChanges);

  function requestedMode() {
    return context.displayMode === "fullscreen" ? "inline" : "fullscreen";
  }

  function notifySize() {
    if (!connected) return;
    const rect = root.getBoundingClientRect();
    const width = Math.ceil(rect.width);
    const height = Math.ceil(rect.height);
    const size = `${width}x${height}`;
    if (!width || !height || size === reportedSize) return;
    reportedSize = size;
    send({ method: "ui/notifications/size-changed", params: { width, height } });
  }

  function applyContext(update) {
    context = { ...context, ...update };
    const dimensions = context.containerDimensions || {};
    const flexibleInline = context.displayMode !== "fullscreen" && dimensions.height === undefined;
    root.style.minHeight = flexibleInline ? `${Math.min(520, dimensions.maxHeight ?? 520)}px` : "";
    modeButton.hidden = !context.availableDisplayModes?.includes(requestedMode());
    modeButton.textContent = requestedMode() === "inline" ? "返回对话" : "全屏查看";
    modeButton.disabled = changingMode;
  }

  modeButton.addEventListener("click", async () => {
    if (changingMode || modeButton.hidden) return;
    changingMode = true;
    applyContext();
    try {
      const result = await request("ui/request-display-mode", { mode: requestedMode() });
      if (displayModes.includes(result?.mode)) applyContext({ displayMode: result.mode });
    } catch {
      if (!closed) viewer.setNotice("宿主暂未切换图谱显示模式。", true);
    } finally {
      changingMode = false;
      if (!closed) applyContext();
    }
  });

  function setUpdateStatus(message) {
    updateStatus.hidden = !message;
    updateStatus.textContent = message;
  }

  async function checkForWorktreeChanges(checkingRun, request) {
    const current = () => !closed && request === graphRequest && checkingRun === runId;
    let updateId;
    try {
      if (!current()) return;
      setUpdateStatus("正在核对文件变化…");
      refreshButton.disabled = true;
      compareButton.disabled = true;
      while (current()) {
        const update = await readTool("atlas_update_worktree", updateId ? { runId: checkingRun, updateId } : { runId: checkingRun });
        if (!current()) return;
        if (update.runId !== checkingRun || typeof update.updateId !== "string" || !update.updateId
            || (updateId && update.updateId !== updateId)) throw new Error("图谱更新回执与当前工作树不一致。");
        updateId = update.updateId;
        if (update.state === "done") {
          if (update.changed === true) await showGraph({ structuredContent: update }, true, request, true);
          if (current()) setUpdateStatus("");
          return;
        }
        if (update.state !== "pending") throw new Error("图谱更新状态不可用。");
        await new Promise(resolve => setTimeout(resolve, 500));
      }
    } catch (error) {
      if (current()) setUpdateStatus(`核对文件变化失败 · ${error.message}`);
    } finally {
      if (current()) {
        refreshButton.disabled = false;
        compareButton.disabled = false;
      }
    }
  }

  async function showGraph(result, showLatest = false, request = ++graphRequest, quiet = false) {
    const initial = result?.structuredContent;
    if (result?.isError || typeof initial?.runId !== "string" || !initial.runId) {
      viewer.setNotice(toolErrorText(result) || "没有可显示的图谱，请先扫描项目。", true);
      return;
    }
    if (!quiet) {
      setUpdateStatus("");
      viewer.setNotice("正在读取项目图谱…");
    }
    try {
      let view = await readTool("atlas_read_graph", { runId: initial.runId, ...(paged && { paged: true }) });
      if (request !== graphRequest || closed) return;
      if (view.runId !== initial.runId || !Array.isArray(view.timeline)) throw new Error("图谱数据不可用");
      const selected = !showLatest && view.timeline.some(frame => frame.id === initial.frameId);
      const activeId = selected ? initial.frameId : view.activeId;
      const comparison = paged && view.comparison;
      const wasComparison = Boolean(pagedView?.comparison);
      if (paged) {
        if (typeof view.revision !== "string" || !view.revision
            || !Number.isSafeInteger(view.gitChangeCount) || view.gitChangeCount < 0
            || !view.timeline.some(frame => frame.id === activeId)) throw new Error("图谱版本不可用");
        if (comparison && (comparison.baseRef !== "master" || typeof comparison.baseRevision !== "string"
            || typeof comparison.originalRunId !== "string" || !comparison.originalRunId)) throw new Error("图谱比较基线不可用。");
        const document = await readSection(view, activeId, "architecture", { generation: request });
        if (request !== graphRequest || closed) return;
        view = { ...view, activeId, timeline: view.timeline.map(frame => frame.id === activeId
          ? { ...frame, document, detailsLoaded: false } : frame) };
        diffRequest?.abort();
        pagedView = view;
      }
      runId = view.runId;
      worktreePath = view.worktreePath || "";
      graphBar.title = worktreePath;
      refreshButton.hidden = !view.worktreePath || Boolean(comparison);
      refreshButton.disabled = false;
      compareButton.hidden = !paged || (!view.worktreePath && !comparison);
      compareButton.disabled = false;
      compareButton.textContent = comparison ? "返回工作树" : "与 master 比较";
      gitDetails.hidden = paged ? false : !Array.isArray(view.gitChanges);
      gitChanges = paged && view.gitChangeCount ? null : view.gitChanges || [];
      const gitCount = paged ? view.gitChangeCount : gitChanges.length;
      gitSummary.textContent = `${comparison ? "与 master 的差异" : "Git 变更"} (${gitCount})`;
      if (comparison || wasComparison) gitDetails.open = Boolean(comparison);
      void renderGitChanges();
      viewer.setView({ ...view, ...(selected && { activeId: initial.frameId }),
        ...(Boolean(comparison) !== wasComparison && { resetNavigation: true }) });
      if (paged && initial.cached === true) void checkForWorktreeChanges(view.runId, request);
      return true;
    } catch (error) {
      if (request === graphRequest && !closed) {
        if (quiet) throw error;
        viewer.setNotice(error.message, true);
      }
    }
  }

  function resetWorkspaceGraph(notice) {
    const request = ++graphRequest;
    runId = null;
    pagedView = null;
    diffRequest?.abort();
    worktreePath = "";
    gitChanges = [];
    loadingGitView = null;
    graphBar.removeAttribute("title");
    gitDetails.hidden = true;
    gitDetails.open = false;
    gitPanel.replaceChildren();
    refreshButton.hidden = true;
    refreshButton.disabled = false;
    compareButton.hidden = true;
    compareButton.disabled = false;
    setUpdateStatus("");
    viewer.setView({ notice, resetNavigation: paged });
    return request;
  }

  let openedPicker;
  let openedSelection = "";
  let openedRowsKey = "";

  function showOpenedWorktrees(rows) {
    if (!Array.isArray(rows)) return;
    const key = JSON.stringify(rows);
    if (key === openedRowsKey) return;
    openedRowsKey = key;
    openedPicker?.remove();
    openedPicker = undefined;
    if (!rows.length) {
      openedSelection = "";
      resetWorkspaceGraph("还没有打开过的图谱。先在项目会话里打开一次 Atlas。");
      return;
    }

    const picker = openedPicker = document.createElement("div");
    picker.className = "lv-mcp-picker";
    const select = createPickerSelect(picker, "已打开的工作树", "选择工作树");
    select.dataset.atlasOpenedWorktree = "true";
    for (const row of rows) {
      const label = row.branch ? row.branch + " · " + row.path : row.path;
      select.add(new Option(label, row.runId));
    }
    select.disabled = false;
    graphBar.after(picker);

    function selectGraph() {
      const row = rows.find(item => item.runId === select.value);
      openedSelection = row?.runId || "";
      select.title = row?.path || "";
      const request = resetWorkspaceGraph(row ? "正在打开已保存的图谱…" : "请选择已经打开过的工作树。");
      if (row) void showGraph({ structuredContent: { ...row, cached: true } }, false, request);
    }
    select.addEventListener("change", selectGraph);
    const selected = rows.find(row => row.runId === openedSelection);
    if (selected) {
      select.value = selected.runId;
      select.title = selected.path;
      return;
    }
    select.value = rows.length === 1 ? rows[0].runId : "";
    selectGraph();
  }

  function showWorkspacePicker() {
    resetWorkspaceGraph("请选择会话和工作树。");
    const picker = document.createElement("div");
    picker.className = "lv-mcp-picker";
    const chat = createPickerSelect(picker, "会话", "选择会话");
    const worktreeGroup = document.createElement("div");
    worktreeGroup.className = "lv-mcp-worktrees";
    const selectedWorktree = document.createElement("span");
    selectedWorktree.className = "lv-mcp-worktree-selected";
    const chooseWorktree = document.createElement("button");
    chooseWorktree.type = "button";
    chooseWorktree.className = "lv-ghost-btn";
    chooseWorktree.textContent = "其他工作树";
    chooseWorktree.setAttribute("aria-expanded", "false");
    chooseWorktree.setAttribute("aria-controls", "atlas-worktree-choice");
    worktreeGroup.append(selectedWorktree, chooseWorktree);
    if (paged) picker.append(worktreeGroup);
    const worktree = createPickerSelect(paged ? worktreeGroup : picker, "工作树", "选择工作树");
    const worktreeField = worktree.parentElement;
    worktreeField.id = "atlas-worktree-choice";
    const worktrees = new Map();
    let choosingWorktree = false;

    const worktreeStatus = tree => tree.current ? "会话正在用" : tree.remembered ? "上次打开" : "";

    function renderWorktreeChoice() {
      if (!paged) return;
      const selected = worktrees.get(worktree.value);
      selectedWorktree.hidden = !selected;
      selectedWorktree.textContent = selected
        ? `${worktreeStatus(selected) || "正在查看"} · ${selected.branch || selected.path}` : "";
      selectedWorktree.title = selected?.path || "";
      chooseWorktree.hidden = !selected || worktrees.size < 2;
      chooseWorktree.setAttribute("aria-expanded", String(choosingWorktree));
      worktreeField.hidden = Boolean(selected) && !choosingWorktree;
    }
    chooseWorktree.addEventListener("click", () => {
      choosingWorktree = !choosingWorktree;
      renderWorktreeChoice();
      if (choosingWorktree) worktree.focus();
    });
    renderWorktreeChoice();
    const more = document.createElement("button");
    more.type = "button";
    more.className = "lv-ghost-btn";
    more.hidden = true;
    const status = document.createElement("span");
    status.className = "lv-mcp-picker-status";
    status.setAttribute("role", "status");
    picker.append(more, status);
    graphBar.after(picker);
    let cursor;
    const current = request => !closed && request === graphRequest;

    async function loadChats() {
      more.disabled = true;
      status.textContent = "正在加载会话…";
      try {
        const page = await readTool("atlas_list_chats", cursor ? { cursor } : {});
        if (closed) return;
        const existing = new Set(Array.from(chat.options, option => option.value));
        for (const thread of page.threads) {
          if (!existing.has(thread.id)) {
            const date = thread.updatedAt ? new Date(thread.updatedAt) : null;
            const updated = date && Number.isFinite(date.getTime()) ? date.toLocaleString() : "";
            const label = [thread.title || "未命名会话", updated, thread.cwd].filter(Boolean).join(" · ");
            chat.add(new Option(label, thread.id));
            existing.add(thread.id);
          }
        }
        cursor = page.nextCursor;
        chat.disabled = chat.options.length === 1;
        status.textContent = chat.disabled && !cursor ? "没有可用的本机会话。" : "";
        more.textContent = "更多会话";
        more.hidden = !cursor;
      } catch (error) {
        if (closed) return;
        status.textContent = error.message;
        more.textContent = "重试";
        more.hidden = false;
      } finally {
        more.disabled = false;
      }
    }

    chat.addEventListener("change", async () => {
      const threadId = chat.value;
      worktree.options.length = 1;
      worktree.value = "";
      worktree.disabled = true;
      worktrees.clear();
      choosingWorktree = false;
      renderWorktreeChoice();
      const request = resetWorkspaceGraph(threadId ? "正在读取工作树…" : "请选择会话和工作树。");
      if (!threadId) return;
      try {
        const result = await readTool("atlas_list_worktrees", { threadId });
        if (!current(request)) return;
        const inUse = result.worktrees.filter(tree => tree.current === true);
        const alternatives = result.worktrees.filter(tree => tree.current !== true);
        for (const tree of [...inUse, ...alternatives]) {
          const committed = Number.isFinite(tree.committedAt)
            ? `提交 ${new Date(tree.committedAt * 1000).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" })}`
            : null;
          const label = [worktreeStatus(tree), tree.branch, committed, tree.path].filter(Boolean).join(" · ");
          worktree.add(new Option(label || tree.id, tree.id));
          worktrees.set(tree.id, tree);
        }
        worktree.disabled = worktree.options.length === 1;
        const remembered = alternatives.find(tree => tree.remembered === true);
        const automatic = inUse.length === 1 ? inUse[0] : remembered;
        if (automatic) {
          worktree.value = automatic.id;
          void openSelectedWorktree();
        } else {
          viewer.setNotice(result.notice || (worktree.disabled
            ? "这个会话没有可用的 Git 工作树。" : "请选择要打开的工作树。"));
        }
      } catch (error) {
        if (!current(request)) return;
        chat.value = "";
        viewer.setNotice(error.message, true);
      }
    });

    async function openSelectedWorktree() {
      const threadId = chat.value;
      const worktreeId = worktree.value;
      const focused = document.activeElement === worktree;
      choosingWorktree = false;
      renderWorktreeChoice();
      if (paged && focused && !chooseWorktree.hidden) chooseWorktree.focus();
      const request = resetWorkspaceGraph(worktreeId ? "正在打开工作树…" : "请选择要打开的工作树。");
      if (!worktreeId) return;
      try {
        const initial = await readTool("atlas_open_worktree", { threadId, worktreeId });
        if (!current(request)) return;
        const opened = await showGraph({ structuredContent: initial }, false, request);
        if (!opened && current(request)) {
          worktree.value = "";
          renderWorktreeChoice();
        }
      } catch (error) {
        if (!current(request)) return;
        worktree.value = "";
        renderWorktreeChoice();
        viewer.setNotice(error.message, true);
      }
    }

    worktree.addEventListener("change", openSelectedWorktree);
    more.addEventListener("click", loadChats);
    void loadChats();
  }

  compareButton.addEventListener("click", async () => {
    if (compareButton.hidden || compareButton.disabled || !pagedView) return;
    const { runId: comparingRun, comparison, revision, activeId: frameId } = pagedView;
    const request = ++graphRequest;
    compareButton.disabled = true;
    refreshButton.disabled = true;
    const current = () => !closed && request === graphRequest;
    try {
      const initial = comparison ? { runId: comparison.originalRunId }
        : await readTool("atlas_compare_master", { runId: comparingRun, revision, frameId });
      if (current()) await showGraph({ structuredContent: initial }, Boolean(comparison), request);
    } catch (error) {
      if (current()) viewer.setNotice(error.message, true);
    } finally {
      if (current()) {
        compareButton.disabled = false;
        refreshButton.disabled = false;
      }
    }
  });

  refreshButton.addEventListener("click", async () => {
    const refreshingRun = runId;
    const request = ++graphRequest;
    refreshButton.disabled = true;
    compareButton.disabled = true;
    setUpdateStatus("");
    viewer.setNotice("正在刷新工作树…");
    try {
      const initial = await readTool("atlas_refresh_graph", { runId: refreshingRun });
      if (!closed && request === graphRequest) {
        await showGraph({ structuredContent: initial }, true, request);
      }
    } catch (error) {
      if (!closed && request === graphRequest) viewer.setNotice(error.message, true);
    } finally {
      if (request === graphRequest && !closed) {
        refreshButton.disabled = false;
        compareButton.disabled = false;
      }
    }
  });

  const observer = new ResizeObserver(notifySize);
  function receive(event) {
    const message = event.data;
    if (event.source !== host || message?.jsonrpc !== "2.0") return;
    if (!message.method) {
      pending.get(message.id)?.(message);
    } else if (message.method === "ui/notifications/tool-result" && connected) {
      if (openedSidebar && !message.params?.isError) {
        showOpenedWorktrees(message.params?.structuredContent?.openedWorktrees);
      } else if (!sidebar) void showGraph(message.params);
    } else if (message.method === "ui/notifications/host-context-changed" && connected) {
      applyContext(message.params);
    } else if (message.method === "ui/notifications/tool-cancelled" && connected && !sidebar) {
      graphRequest++;
      refreshButton.disabled = false;
      compareButton.disabled = false;
      setUpdateStatus("");
      viewer.setNotice("本次图谱已取消。", true);
    } else if (message.method === "ui/resource-teardown") {
      closed = true;
      connected = false;
      observer.disconnect();
      window.removeEventListener("message", receive);
      for (const finish of pending.values()) finish();
      viewer.destroy();
      send({ id: message.id, result: {} });
    } else if (message.method === "ping" && message.id !== undefined) {
      send({ id: message.id, result: {} });
    }
  }

  if (host === window) {
    viewer.setNotice("请从支持 MCP Apps 的应用打开图谱。", true);
    return;
  }
  viewer.setNotice("正在连接图谱宿主…");
  window.addEventListener("message", receive);
  request("ui/initialize", {
    appInfo: { name: "Modot Atlas", version: "1.0.0" },
    appCapabilities: { availableDisplayModes: displayModes },
    protocolVersion: "2026-01-26",
  }).then(result => {
    if (closed) return;
    if (!result?.protocolVersion) throw new Error("图谱宿主初始化失败");
    applyContext(result.hostContext);
    connected = true;
    if (!sidebar) viewer.setNotice(openedSidebar ? "正在查找已打开的工作树…" : "等待项目图谱…");
    send({ method: "ui/notifications/initialized" });
    observer.observe(root);
    if (sidebar) showWorkspacePicker();
    if (openedSidebar) void readTool("atlas_home", {}).then(result => {
      if (!closed && !openedRowsKey) showOpenedWorktrees(result.openedWorktrees);
    }).catch(error => {
      if (!closed && !openedRowsKey) viewer.setNotice(error.message, true);
    });
  }).catch(() => {
    if (!closed) viewer.setNotice("无法连接图谱宿主，请重新打开。", true);
  });
}

function toolErrorText(result) {
  const notice = result?.structuredContent?.notice;
  if (typeof notice === "string" && notice.trim()) return notice;
  const blocks = result?.content;
  if (!Array.isArray(blocks)) return undefined;
  return blocks.find(item => item?.type === "text" && typeof item.text === "string" && item.text.trim())?.text;
}

function createPickerSelect(picker, label, placeholder) {
  const field = document.createElement("label");
  const select = document.createElement("select");
  select.add(new Option(placeholder, ""));
  select.disabled = true;
  field.append(label, select);
  picker.append(field);
  return select;
}

mountAtlasMcpApp(document.getElementById("atlas-app-root"));
