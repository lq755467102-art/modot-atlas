"use strict";

const SVG_NS = "http://www.w3.org/2000/svg";
const CALL_KINDS = new Set(["call", "jsx", "route", "tool"]);
const CHANGE_ZH = { added: "新增", modified: "改动", removed: "移除", unchanged: "未改动" };
const FILE_BATCH_SIZE = 10;
const FILE_GROUP_SIZE = 3 * FILE_BATCH_SIZE;
const MODULE_TERMS = new Map([
  ["accept", "验收"], ["agent", "智能体"], ["api", "接口"], ["application", "应用"],
  ["auth", "身份验证"], ["bridge", "桥接"], ["catalog", "目录"], ["check", "检查"],
  ["client", "客户端"], ["configuration", "配置"], ["context", "上下文"],
  ["conversation", "会话"], ["conversations", "会话"], ["directory", "文件目录"], ["editor", "编辑器"],
  ["electron", "桌面端"], ["evidence", "证据"], ["executor", "执行器"],
  ["git", "Git 版本管理"], ["github", "GitHub"], ["grants", "授权"], ["history", "历史记录"],
  ["integration", "集成"], ["memory", "记忆"], ["network", "网络"], ["package", "软件包"],
  ["plugin", "插件"], ["preview", "预览"], ["previews", "预览"], ["provider", "模型接入"],
  ["receipt", "回执"], ["review", "审查"], ["runtime", "运行时"], ["scheduled", "定时任务"],
  ["session", "会话"], ["settings", "设置"], ["skill", "技能"], ["source", "源码"],
  ["storage", "存储"], ["test", "测试"], ["testing", "测试"], ["tools", "工具"],
  ["ui", "界面"], ["validate", "校验"], ["verify", "验证"], ["workbench", "工作台"], ["workroom", "工作间"],
]);
const PRESET_DASH = {
  drives: "",
  feeds: "",
  extends: "lv-wire-dash",
  verifies: "lv-wire-dot",
  new_drift: "",
};

function shortName(path) {
  const parts = String(path || "").split("/");
  return parts[parts.length - 1] || path;
}

function sourceDirectory(path) {
  const end = path.lastIndexOf("/");
  return end < 0 ? "./" : path.slice(0, end + 1);
}

function moduleScope(paths) {
  const first = sourceDirectory(paths[0] || "");
  const parts = first === "./" ? [] : first.slice(0, -1).split("/");
  while (parts.length && !paths.every(path => path.startsWith(parts.join("/") + "/"))) parts.pop();
  return parts.length ? `${parts.join("/")}/` : "./";
}

function submoduleText(sub) {
  const name = sub.name;
  const scope = moduleScope(sub.paths);
  if (/\p{Script=Han}/u.test(name)) {
    const anchor = sub.paths.map(shortName).find(file => /^[A-Za-z]/.test(file));
    return { title: name, codeName: anchor || "", scope };
  }
  if (name.toLowerCase() === "plugin") {
    if (sub.paths.some(path => /(?:^|\/)desktop\/(?:renderer(?:-v\d+)?|frontend|ui)\//i.test(path))) {
      return { title: "桌面插件管理", codeName: "Desktop Plugin Management · plugin", scope };
    }
    if (sub.paths.some(path => /(?:^|\/)plugin_(?:runtime|hooks|mcp|connections|stdio)\./i.test(path))) {
      return { title: "插件运行与接入", codeName: "Plugin Runtime & Integration · plugin", scope };
    }
  }
  const words = name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z0-9]+/);
  const isTest = /^(?:test|tests|testing)$/.test(words[0]);
  const translated = words.slice(isTest ? 1 : 0).map(word => MODULE_TERMS.get(word) || "").filter(Boolean);
  if (!translated.length && !isTest) {
    const role = (sub.role || "").split(/[（，。]/, 1)[0].trim();
    const title = /\p{Script=Han}/u.test(role) && !/^(?:聚合|共\s*\d+)/.test(role) ? role : "协作源码";
    return { title, codeName: name, scope };
  }
  const title = [...new Set(translated)].join(" · ") + (isTest ? "测试" : "");
  return { title, codeName: name, scope };
}

function groupModuleFiles(orderedPaths, { fileInEdges, fileOutEdges }) {
  const directories = new Map();
  for (const path of orderedPaths) {
    const directory = sourceDirectory(path);
    if (!directories.has(directory)) directories.set(directory, []);
    directories.get(directory).push(path);
  }

  const order = new Map(orderedPaths.map((path, index) => [path, index]));
  const groups = [];
  for (const [directory, files] of directories) {
    if (files.length <= FILE_BATCH_SIZE) {
      groups.push({ id: directory, title: directory, paths: files });
      continue;
    }
    const remaining = new Set(files);
    const other = [];
    for (const path of files) {
      if (!remaining.delete(path)) continue;
      const connected = [path];
      let hasCalls = false;
      let hasImports = false;
      for (const member of connected) {
        if (connected.length >= FILE_GROUP_SIZE) break;
        const nearby = [...(fileOutEdges.get(member) || []), ...(fileInEdges.get(member) || [])]
          .filter(edge => edge.callCount || edge.importCount)
          .sort((a, b) => b.callCount - a.callCount || b.importCount - a.importCount);
        for (const edge of nearby) {
          const neighbor = edge.from === member ? edge.to : edge.from;
          if (!remaining.delete(neighbor)) continue;
          connected.push(neighbor);
          hasCalls ||= edge.callCount > 0;
          hasImports ||= edge.importCount > 0;
          if (connected.length >= FILE_GROUP_SIZE) break;
        }
      }
      if (connected.length === 1) {
        other.push(path);
        continue;
      }
      const anchor = [...connected].sort()[0];
      connected.sort((a, b) => order.get(a) - order.get(b));
      const relation = hasImports ? (hasCalls ? "调用与依赖组" : "导入依赖组") : "调用组";
      groups.push({ id: anchor, title: `${directory} · ${shortName(anchor)} ${relation}`, paths: connected });
    }
    if (other.length <= FILE_GROUP_SIZE) {
      if (other.length) groups.push({ id: directory, title: `${directory} · 其他文件`, paths: other });
    } else {
      other.sort();
      for (let offset = 0; offset < other.length; offset += FILE_GROUP_SIZE) {
        const batch = other.slice(offset, offset + FILE_GROUP_SIZE);
        const first = batch[0];
        const range = batch.length > 1 ? `${shortName(first)} – ${shortName(batch.at(-1))}` : shortName(first);
        batch.sort((a, b) => order.get(a) - order.get(b));
        groups.push({ id: first, title: `${directory} · ${range}`, paths: batch });
      }
    }
  }
  return groups.sort((a, b) => order.get(a.paths[0]) - order.get(b.paths[0]));
}

function wireLabelWidth(text) {
  let units = 0;
  for (const ch of String(text || "")) {
    units += /[\u4e00-\u9fa5⚡①②③④⑤]/.test(ch) ? 12.2 : 7;
  }
  return Math.max(58, Math.min(200, Math.ceil(units + 16)));
}

function placeLabel(lx, ly, w, placed, cardRects = []) {
  const halfW = w / 2 + 3;
  const halfH = 13;
  const hitsRect = (x, y) => {
    if (placed.some(p => Math.abs(p.x - x) < (p.w + w) / 2 + 10 && Math.abs(p.y - y) < 26)) return true;
    for (const r of cardRects) {
      if (x + halfW > r.left - 2 && x - halfW < r.right + 2 && y + halfH > r.top - 2 && y - halfH < r.bottom + 2) {
        return true;
      }
    }
    return false;
  };
  const candidates = [
    [0, 0], [0, -26], [0, 26], [-28, 0], [28, 0],
    [0, -52], [0, 52], [-28, -26], [28, -26], [-28, 26], [28, 26],
    [-56, 0], [56, 0], [0, -78], [0, 78],
  ];
  for (const [dx, dy] of candidates) {
    const cx = lx + dx;
    const cy = ly + dy;
    if (!hitsRect(cx, cy)) {
      placed.push({ x: cx, y: cy, w });
      return { x: cx, y: cy };
    }
  }
  if (cardRects.length) return null;
  placed.push({ x: lx, y: ly, w });
  return { x: lx, y: ly };
}

function rectIn(el, container) {
  const a = el.getBoundingClientRect();
  const b = container.getBoundingClientRect();
  return {
    left: a.left - b.left,
    right: a.right - b.left,
    top: a.top - b.top,
    bottom: a.bottom - b.top,
    cx: (a.left + a.right) / 2 - b.left,
    cy: (a.top + a.bottom) / 2 - b.top,
    w: a.width,
    h: a.height,
  };
}

function buildFallbackArchitecture(doc) {
  const graph = doc.codeGraph || { nodes: [], edges: [], files: [] };
  const fileSet = new Set();
  const fileChange = new Map();
  for (const f of graph.files || []) {
    if (f.change !== "removed") {
      fileSet.add(f.path);
      fileChange.set(f.path, f.change);
    }
  }
  for (const n of graph.nodes || []) {
    if (n.change !== "removed") fileSet.add(n.path);
  }
  const paths = [...fileSet].sort();
  if (!paths.length) {
    return {
      mode: "flat", provenance: "structure", stale: false, summary: "当前范围无可分析源码。",
      driftAlerts: [], layers: [], domains: [], submodules: [], relations: [], fileSummaries: [], flows: [],
    };
  }
  const byMod = new Map();
  for (const m of doc.modules || []) {
    const live = (m.paths || []).filter(p => fileSet.has(p));
    if (live.length) byMod.set(m.id, { id: m.id, name: m.name || m.id.replace(/^directory:/, ""), paths: live, change: m.change });
  }
  if (!byMod.size) {
    byMod.set("domain:core", { id: "domain:core", name: "核心程序", paths, change: "unchanged" });
  }
  const flat = paths.length <= 8 && byMod.size <= 2;
  const layers = flat ? [] : [{ id: "layer:core", title: "项目板块", emphasis: "primary", rank: 0 }];
  const domains = [];
  const submodules = [];
  const fileSummaries = [];
  for (const m of byMod.values()) {
    const sid = "sub:" + m.id;
    domains.push({
      id: m.id, layerId: flat ? "layer:flat" : "layer:core", name: m.name,
      codeScope: m.paths[0], role: `共 ${m.paths.length} 个源码文件`,
      change: m.change || "unchanged", fileCount: m.paths.length, paths: m.paths, submodules: [sid],
    });
    submodules.push({
      id: sid, domainId: m.id, name: m.name, role: `共 ${m.paths.length} 个文件`,
      change: m.change || "unchanged", fileCount: m.paths.length, paths: m.paths,
    });
    for (const p of m.paths) {
      fileSummaries.push({
        path: p, domainId: m.id, submoduleId: sid,
        role: `${shortName(p)} 源码模块`, change: fileChange.get(p) || "unchanged", provenance: "structure", stale: false,
      });
    }
  }
  return {
    mode: flat ? "flat" : "layered", provenance: "structure", stale: false,
    summary: `共 ${domains.length} 个板块、${paths.length} 个文件`, driftAlerts: [],
    layers, domains, submodules, relations: [], fileSummaries, flows: [],
  };
}

function buildModel(frame) {
  const doc = frame.document;
  const arch = doc.architecture || buildFallbackArchitecture(doc);
  const graph = doc.codeGraph || { nodes: [], edges: [], files: [] };

  const domainById = new Map(arch.domains.map(d => [d.id, d]));
  const subById = new Map(arch.submodules.map(s => [s.id, s]));
  const fileSummaryByPath = new Map(arch.fileSummaries.map(f => [f.path, f]));
  const fileFingerprint = new Map((graph.files || []).map(f => [f.path, f.fingerprint]));
  const fileChange = new Map((graph.files || []).map(f => [f.path, f.change]));

  const symById = new Map();
  const symbolsByPath = new Map();
  const symInCount = new Map();
  const symOutCount = new Map();
  for (const sym of graph.nodes || []) {
    symById.set(sym.id, sym);
    if (sym.change === "removed") continue;
    let list = symbolsByPath.get(sym.path);
    if (!list) { list = []; symbolsByPath.set(sym.path, list); }
    list.push(sym);
  }
  for (const list of symbolsByPath.values()) {
    list.sort((a, b) => a.startLine - b.startLine || (a.name < b.name ? -1 : 1));
  }

  // File-to-file aggregated edges (preserving caller symbolId for L3 function wire isolation!)
  const fileOutEdges = new Map();
  const fileInEdges = new Map();
  const seenFilePair = new Map();
  for (const edge of graph.edges || []) {
    if (edge.change === "removed") continue;
    symOutCount.set(edge.source, (symOutCount.get(edge.source) || 0) + 1);
    symInCount.set(edge.target, (symInCount.get(edge.target) || 0) + 1);
    const src = symById.get(edge.source);
    const dst = symById.get(edge.target);
    if (!src || !dst || src.path === dst.path) continue;
    const key = src.path + "\0" + dst.path;
    let rec = seenFilePair.get(key);
    if (!rec) {
      rec = {
        from: src.path, to: dst.path, count: 0, callCount: 0, importCount: 0, addedCount: 0,
        fromSymbols: new Set(), toSymbols: new Set(), isNew: false,
      };
      seenFilePair.set(key, rec);
      if (!fileOutEdges.has(src.path)) fileOutEdges.set(src.path, []);
      fileOutEdges.get(src.path).push(rec);
      if (!fileInEdges.has(dst.path)) fileInEdges.set(dst.path, []);
      fileInEdges.get(dst.path).push(rec);
    }
    rec.count += 1;
    if (edge.kind === "import") rec.importCount += 1;
    if (CALL_KINDS.has(edge.kind)) {
      rec.callCount += 1;
      rec.fromSymbols.add(src.id);
      rec.toSymbols.add(dst.name);
    }
    if (edge.change === "added") {
      rec.isNew = true;
      rec.addedCount += 1;
    }
  }
  for (const rec of seenFilePair.values()) {
    const names = [...rec.toSymbols].filter(n => n !== "<module>").slice(0, 2);
    rec.label = names.length ? "调 " + names.join("、") : (rec.callCount ? `调用 ${rec.callCount} 处` : `依赖 ${rec.count} 处`);
    rec.fromFunc = [...rec.fromSymbols].find(id => !id.endsWith("#<module>")) || [...rec.fromSymbols][0] || "";
  }
  for (const list of fileOutEdges.values()) list.sort((a, b) => b.callCount - a.callCount || b.count - a.count);
  for (const list of fileInEdges.values()) list.sort((a, b) => b.callCount - a.callCount || b.count - a.count);

  // Submodule-to-submodule internal edges inside each domain
  const subEdgesByDomain = new Map();
  const seenSubPair = new Set();
  for (const rec of seenFilePair.values()) {
    const fa = fileSummaryByPath.get(rec.from);
    const fb = fileSummaryByPath.get(rec.to);
    if (!fa || !fb || fa.domainId !== fb.domainId || fa.submoduleId === fb.submoduleId) continue;
    const sk = fa.submoduleId + "\0" + fb.submoduleId;
    if (seenSubPair.has(sk)) continue;
    seenSubPair.add(sk);
    if (!subEdgesByDomain.has(fa.domainId)) subEdgesByDomain.set(fa.domainId, []);
    subEdgesByDomain.get(fa.domainId).push({
      from: fa.submoduleId, to: fb.submoduleId, label: rec.label, isNew: rec.isNew,
    });
  }

  // Flat-mode 3-column layout assignment (entry -> middle -> terminal)
  const flatCols = new Map();
  if (arch.mode === "flat") {
    for (const f of arch.fileSummaries) {
      const inc = (fileInEdges.get(f.path) || []).length;
      const out = (fileOutEdges.get(f.path) || []).length;
      if (inc === 0 && out > 0) flatCols.set(f.path, 0);
      else if (out === 0 && inc > 0) flatCols.set(f.path, 2);
      else flatCols.set(f.path, 1);
    }
    // Balance if everything fell in col 1
    if (arch.fileSummaries.length >= 3 && [...flatCols.values()].every(c => c === 1)) {
      arch.fileSummaries.forEach((f, idx) => flatCols.set(f.path, idx % 3));
    }
  }

  const changedDomains = new Set();
  const changedFiles = new Set();
  const changedCountByDomain = new Map();
  for (const f of arch.fileSummaries) {
    if (f.change !== "unchanged") {
      changedFiles.add(f.path);
      changedDomains.add(f.domainId);
      changedCountByDomain.set(f.domainId, (changedCountByDomain.get(f.domainId) || 0) + 1);
    }
  }
  for (const rel of arch.relations) {
    if (rel.change === "added" || rel.drift) {
      changedDomains.add(rel.from);
      changedDomains.add(rel.to);
    }
  }

  const orphanSet = new Set(graph.orphanSymbols || []);
  const searchableSymbols = (graph.nodes || [])
    .filter(s => s.change !== "removed" && s.kind !== "module" && s.kind !== "file" && s.name !== "<module>")
    .sort((a, b) => {
      const da = (symInCount.get(a.id) || 0) + (symOutCount.get(a.id) || 0);
      const db = (symInCount.get(b.id) || 0) + (symOutCount.get(b.id) || 0);
      return db - da || (a.path < b.path ? -1 : a.path > b.path ? 1 : a.startLine - b.startLine);
    });

  return {
    frame, doc, arch, domainById, subById, fileSummaryByPath,
    fileFingerprint, fileChange, symById, symbolsByPath, symInCount, symOutCount,
    orphanSet, searchableSymbols,
    fileOutEdges, fileInEdges, subEdgesByDomain, flatCols,
    changedDomains, changedFiles, changedCountByDomain,
  };
}

export function mountLivingAtlasViewer({
  root, css, view, initialPath, loadSource, loadFrame, onOpenSource, onOpenDiff,
  canOpenDiff, onOpenReceipt, onSwitchClassic,
}) {
  const isShadow = root.nodeType === Node.DOCUMENT_FRAGMENT_NODE;
  const doc = root.ownerDocument || document;
  let adoptedSheet = null;
  if (isShadow && css) {
    adoptedSheet = new CSSStyleSheet();
    adoptedSheet.replaceSync(css);
    root.adoptedStyleSheets = [...root.adoptedStyleSheets, adoptedSheet];
  }

  function el(tag, className, text) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function svgEl(tag, attrs, text) {
    const node = doc.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) node.setAttribute(k, String(v));
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function btn(className, text, onClick) {
    const b = el("button", className, text);
    b.type = "button";
    if (onClick) b.addEventListener("click", onClick);
    return b;
  }

  const shell = el("div", "lv-shell");
  shell.dataset.livingAtlas = "true";

  // Persistent Header Skeleton
  const header = el("header", "lv-header");
  const topBar = el("div", "lv-bar");
  const barLeft = el("div", "lv-bar-left");
  const barRight = el("div", "lv-bar-right");

  const navGroup = el("div", "lv-nav-group");
  const backBtn = btn("lv-nav-btn", "←", () => goBack());
  backBtn.title = "后退到上一视图 (Alt+←)";
  backBtn.setAttribute("aria-label", "后退");
  backBtn.dataset.livingBack = "true";
  const fwdBtn = btn("lv-nav-btn", "→", () => goForward());
  fwdBtn.title = "前进到下一视图 (Alt+→)";
  fwdBtn.setAttribute("aria-label", "前进");
  fwdBtn.dataset.livingForward = "true";
  navGroup.append(backBtn, el("span", "lv-nav-sep"), fwdBtn);

  const breadcrumb = el("nav", "lv-breadcrumb");
  breadcrumb.setAttribute("aria-label", "当前位置");
  barLeft.append(navGroup, breadcrumb);

  // 3 Mutually Exclusive Lenses
  const lensGroup = el("div", "lv-segmented");
  lensGroup.setAttribute("role", "group");
  lensGroup.setAttribute("aria-label", "观察透镜");
  const lensBtns = {
    structure: btn("lv-seg-btn", "架构", () => commitNav({ lens: "structure" })),
    logic: btn("lv-seg-btn", "逻辑推演", () => commitNav({ lens: "logic", level: "L1", domainId: null, filePath: null })),
    vibe: btn("lv-seg-btn", "Vibe 走向", () => commitNav({ lens: "vibe" })),
  };
  lensBtns.structure.dataset.livingLens = "structure";
  lensBtns.logic.dataset.livingLens = "logic";
  lensBtns.vibe.dataset.livingLens = "vibe";
  lensGroup.append(lensBtns.structure, lensBtns.logic, lensBtns.vibe);

  // Search box
  const searchWrap = el("div", "lv-search-wrap");
  const searchInput = el("input", "lv-search-input");
  searchInput.type = "search";
  searchInput.autocomplete = "off";
  searchInput.placeholder = "定位文件或板块…";
  searchInput.setAttribute("aria-label", "定位文件或板块");
  searchInput.dataset.livingSearch = "true";
  const dropdown = el("div", "lv-dropdown");
  dropdown.hidden = true;
  searchWrap.append(searchInput, dropdown);

  // Plain / Code toggle
  const modeGroup = el("div", "lv-segmented");
  const plainBtn = btn("lv-seg-btn", "白话", () => { if (!state.showOverlay) { state.showOverlay = true; render(); } });
  const codeBtn = btn("lv-seg-btn", "代码", () => { if (state.showOverlay) { state.showOverlay = false; render(); } });
  plainBtn.dataset.livingOverlay = "plain";
  codeBtn.dataset.livingOverlay = "code";
  modeGroup.append(plainBtn, codeBtn);

  const symbolBtn = btn("lv-ghost-btn", "符号精查", () => toggleSymbolDrawer());
  symbolBtn.title = "在当前纯黑视图内精查全局函数、类、接口与孤立符号";
  symbolBtn.dataset.livingSymbolBtn = "true";
  symbolBtn.setAttribute("aria-pressed", "false");
  barRight.append(lensGroup, searchWrap, modeGroup, symbolBtn);

  topBar.append(barLeft, barRight);
  const lensBar = el("div", "lv-lens-bar");
  const alertBar = el("div", "lv-alert-bar");
  alertBar.hidden = true;
  header.append(topBar, lensBar, alertBar);

  const main = el("main", "lv-main");
  const container = el("div", "lv-container");
  container.tabIndex = -1;
  main.append(container);

  // In-place Dark Global Symbol Inspector Drawer (never jumps back to old white Part 1 UI!)
  const symbolBackdrop = el("div", "lv-symbol-backdrop");
  symbolBackdrop.hidden = true;
  symbolBackdrop.addEventListener("click", () => toggleSymbolDrawer(false));

  const symbolDrawer = el("aside", "lv-symbol-drawer");
  symbolDrawer.hidden = true;
  symbolDrawer.dataset.livingSymbolDrawer = "true";
  symbolDrawer.setAttribute("aria-label", "符号精查");
  const symDrawerHead = el("div", "lv-sym-head");
  const symDrawerTitleWrap = el("div", "lv-sym-title-wrap");
  const symDrawerTitle = el("h2", "lv-sym-title", "符号精查");
  const symDrawerMeta = el("span", "lv-sym-meta", "");
  symDrawerTitleWrap.append(symDrawerTitle, symDrawerMeta);
  const symDrawerClose = btn("lv-ghost-btn", "关闭", () => toggleSymbolDrawer(false));
  symDrawerClose.dataset.livingSymbolClose = "true";
  symDrawerHead.append(symDrawerTitleWrap, symDrawerClose);

  const symSearchBox = el("div", "lv-sym-controls");
  const symInput = el("input", "lv-sym-input");
  symInput.type = "search";
  symInput.autocomplete = "off";
  symInput.placeholder = "搜索函数、类、方法名或文件路径…";
  symInput.setAttribute("aria-label", "搜索项目符号");
  symInput.dataset.livingSymbolInput = "true";
  const symFilterRow = el("div", "lv-sym-filters");
  symSearchBox.append(symInput, symFilterRow);
  const symResults = el("div", "lv-sym-results");
  symbolDrawer.append(symDrawerHead, symSearchBox, symResults);

  const toast = el("div", "lv-toast");
  toast.hidden = true;
  toast.setAttribute("role", "status");

  shell.append(header, main, symbolBackdrop, symbolDrawer, toast);
  root.replaceChildren(shell);

  // Viewer State
  let currentView = null;
  let modelsByFrame = new Map();
  let destroyed = false;
  let resizeObs = null;
  let autoPlayTimer = null;
  let toastTimer = null;
  let sourceAbort = null;
  const frameLoads = new Map();
  const sourceCache = new Map();
  const fileGroupCounts = new Map();
  const expandedPeerCols = new Set();

  const state = {
    frameId: "",
    lens: "structure",       // "structure" | "logic" | "vibe"
    layoutDir: "vertical",   // DEFAULT: "vertical" (上下分层) | optional "horizontal" (左右树流)
    level: "L1",             // "L1" | "L2" | "L3"
    domainId: null,
    submoduleId: null,
    filePath: null,
    flowId: null,
    stepIdx: 0,
    vibeFilter: "active",    // "all" | "active"
    showOverlay: true,
    hoveredL1: null,
    hoveredL2File: null,
    hoveredFlatFile: null,
    activeFuncId: null,
    expandedFuncId: null,
    unpackedDomains: [],
    demotedOverrides: {},
    symbolDrawerOpen: false,
    symbolFilter: "all",     // "all" | "fn" | "type" | "changed" | "orphan"
    symbolQuery: "",
    notice: "",
    noticeError: false,
  };

  // Browser-style Back/Forward View Stack
  const navStack = [];
  let navIndex = -1;

  function snapshotNav() {
    return {
      frameId: state.frameId, lens: state.lens, layoutDir: state.layoutDir,
      level: state.level, domainId: state.domainId, submoduleId: state.submoduleId, filePath: state.filePath,
      flowId: state.flowId, stepIdx: state.stepIdx, vibeFilter: state.vibeFilter,
      unpackedDomains: [...state.unpackedDomains],
      demotedOverrides: { ...state.demotedOverrides },
    };
  }

  function sameNav(a, b) {
    return a && b && a.frameId === b.frameId && a.lens === b.lens && a.layoutDir === b.layoutDir &&
      a.level === b.level && a.domainId === b.domainId && a.submoduleId === b.submoduleId && a.filePath === b.filePath &&
      a.flowId === b.flowId && a.stepIdx === b.stepIdx && a.vibeFilter === b.vibeFilter &&
      JSON.stringify(a.unpackedDomains || []) === JSON.stringify(b.unpackedDomains || []) &&
      JSON.stringify(a.demotedOverrides || {}) === JSON.stringify(b.demotedOverrides || {});
  }

  function stopAutoPlay() {
    if (autoPlayTimer) { clearInterval(autoPlayTimer); autoPlayTimer = null; }
  }

  function commitNav(patch, { push = true } = {}) {
    stopAutoPlay();
    Object.assign(state, patch);
    if (patch.level === "L1") state.submoduleId = null;
    state.hoveredL1 = null;
    state.hoveredL2File = null;
    state.hoveredFlatFile = null;
    if (push) {
      const snap = snapshotNav();
      if (!(navIndex >= 0 && sameNav(navStack[navIndex], snap))) {
        navStack.splice(navIndex + 1);
        navStack.push(snap);
        if (navStack.length > 50) navStack.shift();
        navIndex = navStack.length - 1;
      }
    }
    render();
  }

  function goBack() {
    if (navIndex <= 0) return;
    stopAutoPlay();
    navIndex -= 1;
    const snap = navStack[navIndex];
    Object.assign(state, snap, {
      unpackedDomains: [...(snap.unpackedDomains || [])],
      demotedOverrides: { ...(snap.demotedOverrides || {}) },
    });
    state.hoveredL1 = null; state.hoveredL2File = null; state.hoveredFlatFile = null;
    render();
  }

  function goForward() {
    if (navIndex >= navStack.length - 1) return;
    stopAutoPlay();
    navIndex += 1;
    const snap = navStack[navIndex];
    Object.assign(state, snap, {
      unpackedDomains: [...(snap.unpackedDomains || [])],
      demotedOverrides: { ...(snap.demotedOverrides || {}) },
    });
    state.hoveredL1 = null; state.hoveredL2File = null; state.hoveredFlatFile = null;
    render();
  }

  function isNodeDemoted(m, id) {
    if (Object.prototype.hasOwnProperty.call(state.demotedOverrides, id)) {
      return Boolean(state.demotedOverrides[id]);
    }
    return Boolean(m.domainById.get(id)?.demoted);
  }

  function unpackDomain(domainId) {
    if (state.unpackedDomains.includes(domainId)) return;
    commitNav({ unpackedDomains: [...state.unpackedDomains, domainId].sort() });
  }

  function mergeDomain(domainId) {
    if (!state.unpackedDomains.includes(domainId)) return;
    const nextOverrides = { ...state.demotedOverrides };
    const m = activeModel();
    const dom = m?.domainById.get(domainId);
    if (dom) {
      for (const sid of dom.submodules) delete nextOverrides[sid];
    }
    commitNav({
      unpackedDomains: state.unpackedDomains.filter(id => id !== domainId),
      demotedOverrides: nextOverrides,
    });
  }

  function setNodeDemoted(id, flag) {
    commitNav({ demotedOverrides: { ...state.demotedOverrides, [id]: Boolean(flag) } });
  }

  function resetRefinements(m) {
    const nextOverrides = {};
    if (m) {
      for (const d of m.arch.domains) {
        if (d.demoted) nextOverrides[d.id] = false;
      }
    }
    commitNav({ unpackedDomains: [], demotedOverrides: nextOverrides });
  }

  function computeL1Projection(m) {
    const unpackedSet = new Set(
      state.unpackedDomains.filter(id => {
        const d = m.domainById.get(id);
        return d && d.submodules.length >= 2;
      }),
    );
    const nodes = [];
    const nodeById = new Map();
    const pathToNode = new Map();
    const nodeByParent = new Map();

    for (const dom of m.arch.domains) {
      if (unpackedSet.has(dom.id)) {
        const children = [];
        for (const sid of dom.submodules) {
          const sub = m.subById.get(sid);
          if (!sub) continue;
          const changedCount = sub.paths.reduce((acc, p) => acc + (m.fileChange.get(p) !== "unchanged" ? 1 : 0), 0);
          const label = submoduleText(sub);
          const item = {
            id: sub.id,
            kind: "submodule",
            layerId: dom.layerId,
            parentDomainId: dom.id,
            parentDomainName: dom.name,
            name: label.title,
            codeName: label.codeName,
            codeScope: label.scope,
            role: sub.role,
            fileCount: sub.fileCount,
            paths: sub.paths,
            change: sub.change,
            canSplit: false,
            demoted: isNodeDemoted(m, sub.id),
            changedCount,
          };
          nodes.push(item);
          nodeById.set(item.id, item);
          children.push(item);
          for (const p of sub.paths) pathToNode.set(p, item.id);
        }
        nodeByParent.set(dom.id, children);
      } else {
        const item = {
          id: dom.id,
          kind: "domain",
          layerId: dom.layerId,
          parentDomainId: null,
          parentDomainName: null,
          name: dom.name,
          codeScope: dom.codeScope,
          role: dom.role,
          fileCount: dom.fileCount,
          paths: dom.paths,
          change: dom.change,
          canSplit: dom.submodules.length >= 2,
          demoted: isNodeDemoted(m, dom.id),
          changedCount: m.changedCountByDomain.get(dom.id) || 0,
        };
        nodes.push(item);
        nodeById.set(item.id, item);
        for (const p of dom.paths) pathToNode.set(p, item.id);
      }
    }

    let relations = m.arch.relations;
    if (unpackedSet.size > 0) {
      const origRelMap = new Map(m.arch.relations.map(r => [`${r.from}\0${r.to}`, r]));
      const agg = new Map();
      for (const [srcPath, list] of m.fileOutEdges.entries()) {
        const sn = pathToNode.get(srcPath);
        if (!sn) continue;
        for (const edge of list) {
          const dn = pathToNode.get(edge.to);
          if (!dn || sn === dn) continue;
          const key = `${sn}\0${dn}`;
          let rec = agg.get(key);
          if (!rec) { rec = { from: sn, to: dn, weight: 0, calls: 0, addedCalls: 0 }; agg.set(key, rec); }
          rec.weight += edge.count || 1;
          rec.calls += edge.count || 1;
          rec.addedCalls += edge.addedCount || 0;
        }
      }
      const bySrc = new Map();
      for (const rec of agg.values()) {
        let arr = bySrc.get(rec.from);
        if (!arr) { arr = []; bySrc.set(rec.from, arr); }
        arr.push(rec);
      }
      const kept = new Map();
      for (const arr of bySrc.values()) {
        arr.sort((a, b) => b.weight - a.weight || (a.to < b.to ? -1 : 1));
        for (const rec of arr.slice(0, 4)) kept.set(`${rec.from}\0${rec.to}`, rec);
      }
      for (const rec of agg.values()) {
        if (rec.calls > 0 && rec.addedCalls === rec.calls) kept.set(`${rec.from}\0${rec.to}`, rec);
      }
      relations = [];
      for (const [key, rec] of kept.entries()) {
        const orig = origRelMap.get(key);
        if (orig) {
          relations.push(orig);
        } else {
          const a = nodeById.get(rec.from);
          const b = nodeById.get(rec.to);
          const internal = Boolean(a?.parentDomainId && a.parentDomainId === b?.parentDomainId);
          const parentOrig = !internal
            ? origRelMap.get(`${a?.parentDomainId || rec.from}\0${b?.parentDomainId || rec.to}`)
            : null;
          const isDrift = Boolean(parentOrig?.drift);
          const allNew = rec.calls > 0 && rec.addedCalls === rec.calls;
          relations.push({
            from: rec.from,
            to: rec.to,
            label: internal ? `内部协作 (${rec.calls})` : `调用驱动 (${rec.calls})`,
            preset: (isDrift || allNew) ? "new_drift" : (internal ? "feeds" : "drives"),
            weight: rec.weight,
            change: allNew ? "added" : "unchanged",
            provenance: "structure",
            drift: isDrift,
          });
        }
      }
    }

    const demotedIds = new Set(nodes.filter(n => n.demoted).map(n => n.id));
    const changedNodeIds = new Set(nodes.filter(n => n.changedCount > 0 || n.change !== "unchanged").map(n => n.id));
    for (const rel of relations) {
      if (rel.change === "added" || rel.drift) {
        if (nodeById.has(rel.from)) changedNodeIds.add(rel.from);
        if (nodeById.has(rel.to)) changedNodeIds.add(rel.to);
      }
    }
    return { nodes, nodeById, nodeByParent, unpackedSet, relations, demotedIds, changedNodeIds };
  }

  function showToast(msg) {
    toast.textContent = msg;
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast.hidden = true; }, 2800);
  }

  function observeResize(target, fn) {
    if (resizeObs) { resizeObs.disconnect(); resizeObs = null; }
    if (!target || typeof ResizeObserver === "undefined") return;
    resizeObs = new ResizeObserver(() => requestAnimationFrame(fn));
    resizeObs.observe(target);
  }

  function activeFrame() {
    const timeline = currentView?.timeline || [];
    const id = state.frameId || currentView?.activeId;
    return timeline.find(frame => frame.id === id) || timeline[timeline.length - 1];
  }

  function activeModel(frame = activeFrame()) {
    if (!frame?.document) return null;
    let m = modelsByFrame.get(frame.id);
    if (!m) {
      m = buildModel(frame);
      modelsByFrame.set(frame.id, m);
      state.frameId = frame.id;
    }
    return m;
  }

  function cancelFrameLoads() {
    for (const load of frameLoads.values()) load.controller.abort();
    frameLoads.clear();
  }

  async function readFramePart(view, frame, section, key, load) {
    const { signal } = load.controller;
    try {
      const part = await loadFrame({ frameId: frame.id, section, signal });
      if (signal.aborted || view !== currentView) return;
      if (!part || typeof part !== "object" || Array.isArray(part)) {
        throw new Error("图谱数据不可用。");
      }
      if (section === "architecture") {
        frame.document = part;
        frame.detailsLoaded = false;
      } else {
        frame.document = {
          ...frame.document,
          ...part,
          codeGraph: { ...frame.document.codeGraph, ...part.codeGraph },
        };
        frame.detailsLoaded = true;
      }
      modelsByFrame.delete(frame.id);
      frameLoads.delete(key);
    } catch (error) {
      if (signal.aborted || view !== currentView) return;
      load.error = error instanceof Error && error.message ? error.message : "图谱读取失败。";
    }
    if (!destroyed && activeFrame()?.id === frame.id) render();
  }

  function showFrameLoad(target, frame, section) {
    const key = section + "\0" + frame.id;
    let load = frameLoads.get(key);
    if (!load) {
      load = { controller: new AbortController(), error: null };
      frameLoads.set(key, load);
      void readFramePart(currentView, frame, section, key, load);
    }
    const text = section === "architecture" ? "正在读取此版本的图谱…" : "正在读取图谱详情…";
    const status = el("div", "lv-empty", load.error || text);
    status.setAttribute("role", load.error ? "alert" : "status");
    target.replaceChildren(status);
    if (load.error) {
      target.append(btn("lv-ghost-btn", "重试", () => {
        frameLoads.delete(key);
        render();
      }));
    }
  }

  function activeFlow(m) {
    const flows = m.arch.flows || [];
    if (!flows.length) return null;
    return flows.find(f => f.id === state.flowId) || flows[0];
  }

  function openDomain(domainId, submoduleId = null) {
    commitNav({ level: "L2", domainId, submoduleId, filePath: null });
    if (submoduleId) container.focus({ preventScroll: true });
    main.scrollTop = 0;
  }

  function openFile(path, focusSymId = null) {
    const m = activeModel();
    if (!m) return;
    const summary = m.fileSummaryByPath.get(path);
    dropdown.hidden = true;
    searchInput.value = "";
    state.activeFuncId = focusSymId || null;
    state.expandedFuncId = focusSymId || null;
    if (state.symbolDrawerOpen) toggleSymbolDrawer(false);
    commitNav({
      level: "L3",
      domainId: summary?.domainId || state.domainId,
      submoduleId: summary?.submoduleId || null,
      filePath: path,
    });
    main.scrollTop = 0;
  }

  function renderSymbolDrawer() {
    symbolBtn.setAttribute("aria-pressed", String(state.symbolDrawerOpen));
    symbolDrawer.hidden = !state.symbolDrawerOpen;
    symbolBackdrop.hidden = !state.symbolDrawerOpen;
    if (!state.symbolDrawerOpen) return;
    const m = activeModel();
    if (!m) {
      symDrawerMeta.textContent = "等待图谱加载…";
      if (loadFrame) symFilterRow.replaceChildren();
      symResults.replaceChildren(el("div", "lv-empty", "当前暂无符号索引数据。"));
      return;
    }
    if (loadFrame && m.frame.detailsLoaded === false) {
      symDrawerMeta.textContent = "";
      symFilterRow.replaceChildren();
      showFrameLoad(symResults, m.frame, "symbols");
      return;
    }
    const all = m.searchableSymbols || [];
    symDrawerMeta.textContent = `共 ${all.length} 个实测符号 · 点击直达 L3 实体连线`;

    symFilterRow.replaceChildren();
    const filterSpecs = [
      ["all", "全部"],
      ["fn", "函数 / 方法"],
      ["type", "类 / 类型"],
      ["changed", "本轮变动"],
      ["orphan", `孤立 (${m.orphanSet.size})`],
    ];
    for (const [fid, label] of filterSpecs) {
      const fBtn = btn("lv-pill", label, () => {
        state.symbolFilter = fid;
        renderSymbolDrawer();
      });
      fBtn.dataset.livingSymbolFilter = fid;
      fBtn.setAttribute("aria-pressed", String(state.symbolFilter === fid));
      symFilterRow.append(fBtn);
    }

    const q = (state.symbolQuery || "").trim().toLowerCase();
    const FN_KINDS = new Set(["function", "method", "arrow", "constructor", "property"]);
    const TYPE_KINDS = new Set(["class", "interface", "type", "enum", "struct", "trait"]);
    const matched = [];
    for (const sym of all) {
      if (state.symbolFilter === "fn" && !FN_KINDS.has(sym.kind)) continue;
      if (state.symbolFilter === "type" && !TYPE_KINDS.has(sym.kind)) continue;
      if (state.symbolFilter === "changed" && sym.change === "unchanged") continue;
      if (state.symbolFilter === "orphan" && !m.orphanSet.has(sym.id)) continue;
      const fs = m.fileSummaryByPath.get(sym.path);
      const dom = fs ? m.domainById.get(fs.domainId) : null;
      if (q) {
        const hay = `${sym.name} ${sym.path} ${sym.signature || ""} ${dom?.name || ""}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }
      matched.push({ sym, dom });
      if (matched.length >= 120) break;
    }

    symResults.replaceChildren();
    if (!matched.length) {
      symResults.append(el("div", "lv-empty", q ? `未找到匹配「${state.symbolQuery}」的符号。` : "当前筛选条件下没有符号。"));
      return;
    }

    for (const { sym, dom } of matched) {
      const row = btn("lv-sym-item", "", () => openFile(sym.path, sym.id));
      row.dataset.livingSymbolItem = sym.id;
      const top = el("div", "lv-sym-item-top");
      const nameWrap = el("div", "lv-sym-item-name");
      nameWrap.append(
        el("span", "lv-sym-kind", sym.kind || "sym"),
        el("span", "lv-fn-name", sym.name + (FN_KINDS.has(sym.kind) ? "()" : "")),
      );
      const inC = m.symInCount.get(sym.id) || 0;
      const outC = m.symOutCount.get(sym.id) || 0;
      const stats = el("span", "lv-sym-stats", `入 ${inC} · 出 ${outC}`);
      top.append(nameWrap, stats);

      const sub = el("div", "lv-sym-item-sub");
      sub.append(el("span", "lv-sym-path", `${sym.path}:L${sym.startLine}`));
      if (dom) sub.append(el("span", "lv-sym-dom", dom.name));
      row.append(top, sub);
      symResults.append(row);
    }
  }

  function toggleSymbolDrawer(force) {
    state.symbolDrawerOpen = typeof force === "boolean" ? force : !state.symbolDrawerOpen;
    renderSymbolDrawer();
    if (state.symbolDrawerOpen) {
      requestAnimationFrame(() => symInput.focus());
    }
  }

  function makeLocation(m, sym, path) {
    const chosen = sym || (m.symbolsByPath.get(path) || [])[0];
    return {
      frameId: m.frame.id,
      symbolId: chosen?.id || (path + "#<module>"),
      path,
      line: chosen?.startLine || 1,
      endLine: chosen?.endLine || chosen?.startLine || 1,
      sha256: m.fileFingerprint.get(path),
      change: m.fileChange.get(path) || "unchanged",
    };
  }

  // ---------------- Header & Contextual Bar ----------------
  function appendFrameChoices(slot, currentId) {
    const timeline = currentView?.timeline || [];
    if (timeline.length <= 1) return;
    slot.append(el("span", "lv-crumb-sep", "|"));
    timeline.forEach((frame, idx) => {
      const fp = btn("lv-pill", `#${idx + 1} ${frame.label}`, () => {
        if (frame.id !== currentId) commitNav({ frameId: frame.id, submoduleId: null, vibeFilter: "active" });
      });
      fp.setAttribute("aria-pressed", String(frame.id === currentId));
      fp.dataset.livingFrame = frame.id;
      slot.append(fp);
    });
  }

  function renderHeader(m) {
    backBtn.disabled = navIndex <= 0;
    fwdBtn.disabled = navIndex >= navStack.length - 1;

    lensBtns.structure.setAttribute("aria-pressed", String(state.lens === "structure"));
    lensBtns.logic.setAttribute("aria-pressed", String(state.lens === "logic"));
    lensBtns.vibe.setAttribute("aria-pressed", String(state.lens === "vibe"));
    plainBtn.setAttribute("aria-pressed", String(state.showOverlay));
    codeBtn.setAttribute("aria-pressed", String(!state.showOverlay));

    // Breadcrumb
    breadcrumb.replaceChildren();
    const projectLabel = currentView?.projectName || "项目图谱";
    const rootCrumb = btn("lv-crumb-btn lv-crumb-root", "", () => {
      commitNav({ level: "L1", domainId: null, filePath: null });
    });
    rootCrumb.append(el("span", "lv-brand-mark", "图"), doc.createTextNode(projectLabel));
    breadcrumb.append(rootCrumb);

    if (m) {
      if (state.level === "L1") {
        breadcrumb.append(el("span", "lv-crumb-meta", `${m.arch.fileSummaries.length} 文件`));
      } else {
        const dom = m.domainById.get(state.domainId);
        const sub = m.subById.get(state.submoduleId);
        const inFile = state.level === "L3";
        if (m.arch.mode === "layered" && dom) {
          breadcrumb.append(el("span", "lv-crumb-sep", "/"), inFile || sub
            ? btn("lv-crumb-btn", dom.name, () => openDomain(dom.id))
            : el("span", "lv-crumb-cur", dom.name));
          if (sub) {
            const title = submoduleText(sub).title;
            breadcrumb.append(el("span", "lv-crumb-sep", "/"), inFile
              ? btn("lv-crumb-btn", title, () => openDomain(dom.id, sub.id))
              : el("span", "lv-crumb-cur", title));
          }
        }
        if (inFile) breadcrumb.append(el("span", "lv-crumb-sep", "/"), el("span", "lv-crumb-cur", shortName(state.filePath)));
      }
    }

    // Row 2: Contextual Lens Bar
    lensBar.replaceChildren();
    alertBar.hidden = true;
    alertBar.replaceChildren();

    if (!m) {
      lensBar.append(el("span", "lv-label-muted", state.notice || "正在等待图谱数据…"));
      if (loadFrame && state.lens === "vibe") appendFrameChoices(lensBar, activeFrame()?.id);
      return;
    }

    // Show slim drift/stale alert ONLY when relevant
    const driftMessages = [];
    if (m.arch.driftAlerts?.length) driftMessages.push(...m.arch.driftAlerts);
    if (m.arch.stale) driftMessages.push("源码自上次 AI 架构标注后已发生变化，当前架构标注已自动标为「待更新」。");
    if (driftMessages.length) {
      alertBar.hidden = false;
      alertBar.textContent = "⚡ " + driftMessages.join(" · ");
    }

    const leftSlot = el("div", "lv-chip-row");
    const rightSlot = el("div", "lv-chip-row");

    if (state.lens === "structure") {
      // Optional Horizontal Tree toggle ONLY at layered L1! Default stays Vertical!
      if (m.arch.mode === "layered" && state.level === "L1" && m.arch.layers.length > 1) {
        const dirGroup = el("div", "lv-segmented lv-seg-subtle");
        dirGroup.setAttribute("role", "group");
        dirGroup.setAttribute("aria-label", "总览布局");
        const vBtn = btn("lv-seg-btn", "上下分层", () => commitNav({ layoutDir: "vertical" }));
        const hBtn = btn("lv-seg-btn", "左右树流", () => commitNav({ layoutDir: "horizontal" }));
        vBtn.dataset.livingLayout = "vertical";
        hBtn.dataset.livingLayout = "horizontal";
        vBtn.setAttribute("aria-pressed", String(state.layoutDir === "vertical"));
        hBtn.setAttribute("aria-pressed", String(state.layoutDir === "horizontal"));
        dirGroup.append(vBtn, hBtn);
        leftSlot.append(dirGroup);
      }
      leftSlot.append(el("span", "lv-label-muted", m.arch.summary));
      if (m.arch.mode === "layered" && state.level === "L1") {
        const proj = computeL1Projection(m);
        if (proj.unpackedSet.size > 0 || proj.demotedIds.size > 0) {
          const bits = [];
          if (proj.unpackedSet.size) bits.push(`已拆 ${proj.unpackedSet.size} 块`);
          if (proj.demotedIds.size) bits.push(`底座 ${proj.demotedIds.size} 块`);
          const resetBtn = btn("lv-ghost-btn", `${bits.join(" · ")} · 重置`, () => resetRefinements(m));
          resetBtn.dataset.livingResetRefinements = "true";
          leftSlot.append(resetBtn);
        }
      }

      const legend = el("div", "lv-legend-row");
      const inWrap = el("span", "");
      inWrap.append(el("span", "lv-legend-tag-in", "← 调用方"), doc.createTextNode(" 谁依赖它"));
      const bothWrap = el("span", "");
      bothWrap.append(el("span", "lv-legend-tag-both", "⇄ 双向"), doc.createTextNode(" 互相调用"));
      const outWrap = el("span", "");
      outWrap.append(el("span", "lv-legend-tag-out", "去向 →"), doc.createTextNode(" 它调用谁"));
      legend.append(inWrap, bothWrap, outWrap);
      rightSlot.append(legend);
    } else if (state.lens === "logic") {
      const flows = m.arch.flows || [];
      const fl = activeFlow(m);
      if (state.level === "L3" && fl) {
        const backFlow = btn("lv-accent-btn", `← 返回逻辑推演（${fl.name} · 第 ${state.stepIdx + 1} 步）`, () => {
          commitNav({ level: "L1", domainId: null, filePath: null });
        });
        leftSlot.append(backFlow);
        rightSlot.append(el("span", "lv-label-muted", `正在核对：${shortName(state.filePath)}`));
      } else {
        leftSlot.append(el("span", "lv-label-muted", "业务链路"));
        if (!flows.length) {
          leftSlot.append(el("span", "lv-label-muted", "当前项目暂无多步跨文件调用链，可让 Agent 补充记录逻辑推演。"));
        } else {
          for (const f of flows) {
            const pill = btn("lv-pill", f.name, () => commitNav({
              level: "L1", domainId: null, filePath: null, flowId: f.id, stepIdx: 0,
            }));
            pill.dataset.livingFlow = f.id;
            pill.setAttribute("aria-pressed", String(fl?.id === f.id));
            leftSlot.append(pill);
          }
          const prevStep = btn("lv-ghost-btn", "‹ 上一步", () => {
            if (state.stepIdx > 0) commitNav({ level: "L1", stepIdx: state.stepIdx - 1 });
          });
          prevStep.disabled = state.stepIdx <= 0;
          const playBtn = btn("lv-accent-btn", autoPlayTimer ? "⏸ 暂停" : "▶ 演示", () => {
            if (autoPlayTimer) { stopAutoPlay(); renderHeader(m); return; }
            if (state.level !== "L1") commitNav({ level: "L1", domainId: null, filePath: null });
            if (fl && state.stepIdx >= fl.steps.length - 1) state.stepIdx = 0;
            render();
            autoPlayTimer = setInterval(() => {
              const curM = activeModel();
              const curF = curM ? activeFlow(curM) : null;
              if (!curF || state.stepIdx >= curF.steps.length - 1) {
                stopAutoPlay();
                if (curM) renderHeader(curM);
                return;
              }
              state.stepIdx += 1;
              render();
            }, 2200);
            renderHeader(m);
          });
          const nextStep = btn("lv-ghost-btn", "下一步 ›", () => {
            if (fl && state.stepIdx < fl.steps.length - 1) commitNav({ level: "L1", stepIdx: state.stepIdx + 1 });
          });
          nextStep.disabled = !fl || state.stepIdx >= fl.steps.length - 1;
          rightSlot.append(prevStep, playBtn, nextStep);
        }
      }
    } else {
      // Vibe Evolution Lens: Frame selector + Active Changes filter
      leftSlot.append(el("span", "lv-label-muted", "演化视角"));
      const allPill = btn("lv-pill", "全貌", () => commitNav({ vibeFilter: "all" }));
      allPill.setAttribute("aria-pressed", String(state.vibeFilter === "all"));
      allPill.dataset.livingVibe = "all";
      const activePill = btn("lv-pill is-success", `本轮活跃 (${m.changedFiles.size} 文件)`, () => commitNav({ vibeFilter: "active" }));
      activePill.setAttribute("aria-pressed", String(state.vibeFilter === "active"));
      activePill.dataset.livingVibe = "active";
      leftSlot.append(allPill, activePill);

      appendFrameChoices(leftSlot, m.frame.id);

      const isBulkDirty = state.vibeFilter === "active" && (m.changedDomains.size > 4 || m.changedFiles.size > 40);
      const vibeMsg = !m.changedFiles.size
        ? "当前快照相对基线无文件变动（展示完整结构）"
        : isBulkDirty
          ? `工作区相对 HEAD 变动较大（${m.changedFiles.size} 文件 / ${m.changedDomains.size} 板块），已收起常规连线防拥挤 · 悬停板块查看连线，或点上方运行时间轴看单轮`
          : `活跃板块 ${m.changedDomains.size} 个 · 变动文件 ${m.changedFiles.size} 个`;
      rightSlot.append(el("span", "lv-label-muted", vibeMsg));
    }

    lensBar.append(leftSlot, rightSlot);
  }

  // ---------------- SVG Wire Drawing Helpers ----------------
  function createMarkers(svg) {
    const defs = svgEl("defs");
    const specs = [
      ["lv-mk-accent", "var(--lv-accent)"],
      ["lv-mk-ink", "var(--lv-ink)"],
      ["lv-mk-success", "var(--lv-success)"],
      ["lv-mk-muted", "var(--lv-muted)"],
    ];
    for (const [id, fill] of specs) {
      const m = svgEl("marker", { id, markerWidth: 8, markerHeight: 8, refX: 7, refY: 4, orient: "auto-start-reverse" });
      m.append(svgEl("path", { d: "M0,1 L7,4 L0,7 Z", fill }));
      defs.append(m);
    }
    svg.append(defs);
  }

  function markerUrlFor(color) {
    if (color.includes("success")) return "url(#lv-mk-success)";
    if (color.includes("ink")) return "url(#lv-mk-ink)";
    if (color.includes("muted")) return "url(#lv-mk-muted)";
    return "url(#lv-mk-accent)";
  }

  function appendWire(svg, { d, x1, y1, lx, ly, color, dash, animated, bothWays, showLabel, label, opacity, placed, cardRects }) {
    const g = svgEl("g", { opacity: String(opacity ?? 1) });
    if ((opacity ?? 1) > 0.5) {
      g.append(svgEl("path", { d, class: "lv-wire-path", stroke: "var(--lv-bg)", "stroke-width": 5, opacity: 0.88 }));
    }
    const cls = "lv-wire-path" + (animated ? " lv-wire-flow" : (dash ? " " + dash : ""));
    const pathAttrs = {
      d, class: cls, stroke: color, "stroke-width": (opacity ?? 1) > 0.5 ? 2.2 : 1.4,
      "marker-end": markerUrlFor(color),
    };
    if (bothWays) pathAttrs["marker-start"] = markerUrlFor(color);
    const pathEl = svgEl("path", pathAttrs);
    if (label) pathEl.append(svgEl("title", {}, label));
    g.append(pathEl);
    if (!bothWays) {
      g.append(svgEl("circle", {
        cx: x1, cy: y1, r: (opacity ?? 1) > 0.5 ? 3.4 : 2.1,
        fill: color, stroke: "var(--lv-panel)", "stroke-width": 1.4,
      }));
    }
    if (showLabel && label) {
      const lw = wireLabelWidth(label);
      const pos = placeLabel(lx, ly, lw, placed, cardRects || []);
      if (pos) {
        const pillG = svgEl("g", { transform: `translate(${pos.x - lw / 2}, ${pos.y - 11})` });
        pillG.append(svgEl("rect", {
          width: lw, height: 22, rx: 11, fill: "var(--lv-panel)", stroke: color, "stroke-width": 1.2,
        }));
        pillG.append(svgEl("text", {
          x: lw / 2, y: 15, "text-anchor": "middle", fill: "var(--lv-ink)", "font-size": 12, "font-weight": 600,
        }, label));
        g.append(pillG);
      }
    }
    svg.append(g);
  }

  // ---------------- Logic Side Inspector (Master-Detail) ----------------
  function renderLogicInspector(m) {
    const aside = el("aside", "lv-inspector");
    aside.dataset.livingLogicInspector = "true";
    const fl = activeFlow(m);
    if (!fl) {
      aside.append(el("div", "lv-empty", "当前范围暂无可推演的多步链路。点击左侧任意板块或文件即可下钻。"));
      return aside;
    }
    const idx = Math.max(0, Math.min(state.stepIdx, fl.steps.length - 1));
    state.stepIdx = idx;
    const step = fl.steps[idx];

    const trigWrap = el("div", "");
    trigWrap.append(el("div", "lv-label-muted", "触发：" + fl.trigger));
    const rail = el("div", "lv-step-rail");
    rail.style.marginTop = "8px";
    fl.steps.forEach((s, i) => {
      const sp = btn(
        "lv-step-pill" + (i === idx ? " is-cur" : i < idx ? " is-done" : ""),
        String(s.num),
        () => commitNav({ stepIdx: i }),
      );
      sp.title = s.title;
      sp.dataset.livingStepBtn = String(i);
      rail.append(sp);
    });
    trigWrap.append(rail);
    aside.append(trigWrap);

    const head = el("div", "lv-insp-head");
    head.append(
      el("div", "lv-insp-kicker", `第 ${step.num} 步 / 共 ${fl.steps.length} 步` + (fl.stale ? " · 待更新" : "")),
      el("h2", "lv-insp-title", step.title),
    );
    if (fl.provenance === "ai_report") {
      head.append(el("span", "lv-prov-pill" + (fl.stale ? " is-stale" : " is-ai"), "AI 解读"));
    }
    aside.append(head);

    const dl = el("dl", "lv-causal-list");
    for (const [k, v] of [["① 进来什么", step.input], ["② 怎么处理", step.action], ["③ 交出什么", step.output]]) {
      const box = el("div", "");
      box.append(el("dt", "", k), el("dd", "", v));
      dl.append(box);
    }
    aside.append(dl);

    if (step.branches?.length) {
      const brWrap = el("div", "lv-branches");
      brWrap.append(el("div", "lv-l3-col-title", "条件分岔与提醒"));
      for (const b of step.branches) {
        const card = el("div", "lv-branch-card tone-" + (b.tone || "primary"));
        card.append(el("div", "lv-branch-cond", "若：" + b.cond), el("div", "", "→ " + b.outcome));
        brWrap.append(card);
      }
      aside.append(brWrap);
    }

    const sym = step.symbolId ? m.symById.get(step.symbolId) : null;
    const jumpLabel = shortName(step.path) + (sym && sym.name !== "<module>" ? "::" + sym.name + "()" : "");
    const jumpBtn = btn("lv-jump-file-btn", "", () => openFile(step.path));
    jumpBtn.dataset.livingStepJump = step.path;
    jumpBtn.append(el("span", "", jumpLabel), el("span", "", "看代码 →"));
    aside.append(jumpBtn);

    return aside;
  }

  // ---------------- L1 Layered Renderer ----------------
  function drawL1Wires(m, proj, wrap, svg) {
    if (!wrap || !svg) return;
    const W = wrap.scrollWidth;
    const H = wrap.scrollHeight;
    svg.setAttribute("width", String(W));
    svg.setAttribute("height", String(H));
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    svg.replaceChildren();
    createMarkers(svg);

    const hoverId = state.hoveredL1;
    const isHoriz = state.layoutDir === "horizontal";
    const { nodeById, relations: allRelations, demotedIds, changedNodeIds } = proj;
    // Logic stays 100% intact, but demoted shared-base hubs stay quiet until hovered directly!
    const hoveringDemoted = Boolean(hoverId && demotedIds.has(hoverId));
    const visibleRelations = hoveringDemoted
      ? allRelations
      : allRelations.filter(rel => !demotedIds.has(rel.from) && !demotedIds.has(rel.to));

    let edges = [];
    const focusSet = new Set();
    const upSet = new Set();
    const downSet = new Set();
    const bothSet = new Set();
    const newSet = new Set();
    let dimUnlit = false;

    const extractCount = label => {
      const match = String(label || "").match(/\((\d+)\)/);
      return match ? match[1] : "";
    };

    const dedupePairs = list => {
      const byPair = new Map();
      for (const rel of list) {
        const key = rel.from < rel.to ? `${rel.from}\0${rel.to}` : `${rel.to}\0${rel.from}`;
        const prev = byPair.get(key);
        const relPriority = (rel.drift || rel.preset === "new_drift" ? 1e9 : 0) + (rel.weight || 0);
        const prevPriority = prev ? ((prev.drift || prev.preset === "new_drift" ? 1e9 : 0) + (prev.weight || 0)) : -1;
        if (!prev || relPriority > prevPriority) byPair.set(key, rel);
      }
      return [...byPair.values()].sort((a, b) => (b.weight || 0) - (a.weight || 0));
    };

    if (hoverId) {
      dimUnlit = true;
      focusSet.add(hoverId);
      const byPeer = new Map();
      for (const rel of visibleRelations) {
        if (rel.from !== hoverId && rel.to !== hoverId) continue;
        const peer = rel.from === hoverId ? rel.to : rel.from;
        let rec = byPeer.get(peer);
        if (!rec) { rec = { peer, inc: null, out: null }; byPeer.set(peer, rec); }
        if (rel.to === hoverId) rec.inc = rel;
        else rec.out = rel;
      }
      const peers = [...byPeer.values()].sort((a, b) => {
        const wa = (a.inc?.weight || 0) + (a.out?.weight || 0);
        const wb = (b.inc?.weight || 0) + (b.out?.weight || 0);
        return wb - wa;
      });
      peers.forEach((rec, idx) => {
        const hasDrift = Boolean(rec.inc?.drift || rec.out?.drift);
        const hasNew = Boolean(
          rec.inc?.change === "added" || rec.out?.change === "added"
          || rec.inc?.preset === "new_drift" || rec.out?.preset === "new_drift"
        );
        if (rec.inc && rec.out) {
          bothSet.add(rec.peer);
          const outN = extractCount(rec.out.label);
          const inN = extractCount(rec.inc.label);
          const label = hasDrift
            ? `边界双向 (${outN || inN || "!"})`
            : (outN && inN ? `双向 · 出${outN}/入${inN}` : "双向调用");
          edges.push({
            from: hoverId, to: rec.peer, label,
            color: (hasDrift || hasNew) ? "var(--lv-success)" : "var(--lv-accent)",
            dash: "", bothWays: true, showLabel: idx < 6, animated: true, opacity: idx < 6 ? 1 : 0.55,
          });
        } else if (rec.inc) {
          upSet.add(rec.peer);
          edges.push({
            from: rec.inc.from, to: rec.inc.to, label: rec.inc.label,
            color: (hasDrift || hasNew) ? "var(--lv-success)" : "var(--lv-ink)",
            dash: "lv-wire-dash", bothWays: false, showLabel: idx < 6, animated: true, opacity: idx < 6 ? 1 : 0.55,
          });
        } else if (rec.out) {
          downSet.add(rec.peer);
          edges.push({
            from: rec.out.from, to: rec.out.to, label: rec.out.label,
            color: (hasDrift || hasNew) ? "var(--lv-success)" : "var(--lv-accent)",
            dash: PRESET_DASH[rec.out.preset] || "", bothWays: false, showLabel: idx < 6, animated: true, opacity: idx < 6 ? 1 : 0.55,
          });
        }
      });
    } else if (state.lens === "logic") {
      const fl = activeFlow(m);
      if (fl) {
        dimUnlit = true;
        const resolveNodeId = (domId, filePath) => {
          if (domId && nodeById.has(domId)) return domId;
          if (filePath) {
            const fs = m.fileSummaryByPath.get(filePath);
            if (fs && nodeById.has(fs.submoduleId)) return fs.submoduleId;
            if (fs && nodeById.has(fs.domainId)) return fs.domainId;
          }
          return domId;
        };
        fl.steps.forEach((s, idx) => {
          const nid = resolveNodeId(s.domainId, s.path);
          if (idx === state.stepIdx && nid) focusSet.add(nid);
          else if (idx < state.stepIdx && nid) upSet.add(nid);
          const prevNid = idx > 0 ? resolveNodeId(fl.steps[idx - 1].domainId, fl.steps[idx - 1].path) : null;
          const fromNid = s.edgeFrom ? (nodeById.has(s.edgeFrom) ? s.edgeFrom : prevNid) : null;
          if (idx <= state.stepIdx && fromNid && nid && fromNid !== nid) {
            const cur = idx === state.stepIdx;
            edges.push({
              from: fromNid, to: nid, label: s.edgeLabel || `步骤 ${s.num}`,
              color: cur ? "var(--lv-accent)" : "var(--lv-ink)",
              dash: cur ? "" : "lv-wire-dash", showLabel: true, animated: cur, opacity: cur ? 1 : 0.55,
            });
          }
        });
      }
    } else if (state.lens === "vibe" && state.vibeFilter === "active" && changedNodeIds.size) {
      dimUnlit = true;
      for (const nid of changedNodeIds) {
        const node = nodeById.get(nid);
        if (node?.change === "added") newSet.add(nid);
        else downSet.add(nid);
      }
      const isBulkDirty = changedNodeIds.size > 4 || m.changedFiles.size > 40;
      const candidateRels = visibleRelations.filter(rel => {
        const isNew = rel.change === "added" || rel.drift || rel.preset === "new_drift";
        if (isBulkDirty) return isNew;
        return changedNodeIds.has(rel.from) || changedNodeIds.has(rel.to);
      });
      const kept = dedupePairs(candidateRels).slice(0, isBulkDirty ? 4 : 6);
      for (const rel of kept) {
        const isNew = rel.change === "added" || rel.drift || rel.preset === "new_drift";
        edges.push({
          from: rel.from, to: rel.to, label: rel.label,
          color: isNew ? "var(--lv-success)" : "var(--lv-accent)",
          dash: "", showLabel: true, animated: true, opacity: 1,
        });
      }
    } else {
      const deduped = dedupePairs(visibleRelations);
      const compact = deduped.length <= 5;
      const shown = compact ? deduped : deduped.slice(0, 8);
      for (const rel of shown) {
        const isNew = rel.drift || rel.preset === "new_drift";
        edges.push({
          from: rel.from, to: rel.to, label: rel.label,
          color: isNew ? "var(--lv-success)" : "var(--lv-muted)",
          dash: PRESET_DASH[rel.preset] || "",
          showLabel: compact, animated: false,
          opacity: compact ? 0.78 : 0.14,
        });
      }
    }

    // Apply ZERO-JUMP card classes + floating overlay badges!
    wrap.querySelectorAll("[data-domain-card]").forEach(card => {
      const id = card.dataset.domainCard;
      const node = nodeById.get(id);
      const badgeEl = card.querySelector("[data-float-badge]");
      card.classList.remove("lv-card-dim", "lv-card-focus", "lv-card-upstream", "lv-card-downstream", "lv-card-both", "lv-card-new");
      if (badgeEl) { badgeEl.hidden = true; badgeEl.className = "lv-float-badge"; badgeEl.textContent = ""; }
      if (!dimUnlit) return;

      if (newSet.has(id)) {
        card.classList.add("lv-card-new");
        const cnt = node?.changedCount || 0;
        if (badgeEl) { badgeEl.hidden = false; badgeEl.classList.add("is-new"); badgeEl.textContent = cnt ? `+新增 ${cnt}` : "+新增"; }
      } else if (focusSet.has(id)) {
        card.classList.add("lv-card-focus");
        if (badgeEl && hoverId) { badgeEl.hidden = false; badgeEl.classList.add("is-focus"); badgeEl.textContent = "当前"; }
      } else if (bothSet.has(id)) {
        card.classList.add("lv-card-both");
        if (badgeEl && hoverId) { badgeEl.hidden = false; badgeEl.classList.add("is-both"); badgeEl.textContent = "⇄ 双向"; }
      } else if (upSet.has(id)) {
        card.classList.add("lv-card-upstream");
        if (badgeEl && hoverId) { badgeEl.hidden = false; badgeEl.classList.add("is-up"); badgeEl.textContent = "← 调用方"; }
      } else if (downSet.has(id)) {
        card.classList.add("lv-card-downstream");
        if (badgeEl && hoverId) { badgeEl.hidden = false; badgeEl.classList.add("is-down"); badgeEl.textContent = "去向 →"; }
        else if (badgeEl && state.lens === "vibe") {
          const cnt = node?.changedCount || 0;
          badgeEl.hidden = false;
          badgeEl.classList.add("is-down");
          badgeEl.textContent = cnt ? `改 ${cnt}` : "本轮活跃";
        }
      } else {
        card.classList.add("lv-card-dim");
      }
    });

    const cardRects = [
      ...wrap.querySelectorAll("[data-domain-card], .lv-unpacked-head, .lv-layer-head, .lv-base-head"),
    ].map(el => rectIn(el, wrap));
    const placed = [];
    edges.forEach((edge, idx) => {
      const aEl = wrap.querySelector(`[data-domain-card="${CSS.escape(edge.from)}"]`);
      const bEl = wrap.querySelector(`[data-domain-card="${CSS.escape(edge.to)}"]`);
      if (!aEl || !bEl) return;
      const a = rectIn(aEl, wrap);
      const b = rectIn(bEl, wrap);

      let x1, y1, x2, y2, c1x, c1y, c2x, c2y, lx, ly;
      const sameCol = Math.abs(a.cx - b.cx) < 60;
      const sameRow = Math.abs(a.cy - b.cy) < 48;

      if (isHoriz) {
        if (sameCol) {
          const down = b.cy >= a.cy;
          const gapY = down ? (b.top - a.bottom) : (a.top - b.bottom);
          if (gapY >= 24 && gapY <= 72) {
            const spread = ((idx % 3) - 1) * 18;
            x1 = a.cx + spread; y1 = down ? a.bottom : a.top;
            x2 = b.cx + spread; y2 = down ? b.top : b.bottom;
            const my = (y1 + y2) / 2;
            c1x = x1; c1y = my; c2x = x2; c2y = my;
            lx = (x1 + x2) / 2; ly = my;
          } else {
            // Bow non-adjacent same-column skip wire cleanly along the LEFT channel so it NEVER collides with outgoing right-side wires!
            const useLeft = Math.min(a.left, b.left) > 48;
            if (useLeft) {
              const rail = Math.min(a.left, b.left) - 24 - (idx % 2) * 14;
              x1 = a.left; y1 = a.cy; x2 = b.left; y2 = b.cy;
              c1x = rail; c1y = y1; c2x = rail; c2y = y2;
              lx = rail - 6; ly = (y1 + y2) / 2;
            } else {
              const rail = Math.max(a.right, b.right) + 26 + (idx % 2) * 14;
              x1 = a.right; y1 = a.cy; x2 = b.right; y2 = b.cy;
              c1x = rail; c1y = y1; c2x = rail; c2y = y2;
              lx = rail + 6; ly = (y1 + y2) / 2;
            }
          }
        } else {
          const right = b.cx > a.cx;
          const spanX = Math.abs((right ? b.left - a.right : a.left - b.right));
          const spread = ((idx % 3) - 1) * 10;
          x1 = right ? a.right : a.left; y1 = a.cy + spread;
          x2 = right ? b.left : b.right; y2 = b.cy + spread;
          const mx = (x1 + x2) / 2;
          if (spanX > 220) {
            const lift = Math.min(a.top, b.top) - 36 - (idx % 2) * 18;
            c1x = x1 + (right ? 44 : -44); c1y = lift;
            c2x = x2 + (right ? -44 : 44); c2y = lift;
            lx = mx; ly = lift + 4;
          } else {
            c1x = mx; c1y = y1; c2x = mx; c2y = y2;
            lx = mx; ly = (y1 + y2) / 2;
          }
        }
      } else {
        if (sameRow) {
          const right = b.cx > a.cx;
          const offset = Math.min(36, a.w * 0.16);
          x1 = a.cx + (right ? offset : -offset);
          y1 = a.bottom;
          x2 = b.cx + (right ? -offset : offset);
          y2 = b.bottom;
          const drop = 20 + (idx % 2) * 12;
          const cy = Math.max(a.bottom, b.bottom) + drop;
          c1x = x1; c1y = cy; c2x = x2; c2y = cy;
          lx = (x1 + x2) / 2;
          ly = cy - 4;
        } else {
          const down = b.cy > a.cy;
          const spanY = Math.abs(down ? (b.top - a.bottom) : (a.top - b.bottom));
          const spread = ((idx % 3) - 1) * 18;
          x1 = a.cx + spread; y1 = down ? a.bottom : a.top;
          x2 = b.cx + spread; y2 = down ? b.top : b.bottom;
          const my = (y1 + y2) / 2;
          if (spanY > 180) {
            const bowX = Math.max(a.right, b.right) - 48 + (idx % 2) * 26;
            c1x = bowX; c1y = y1 + (down ? 36 : -36);
            c2x = bowX; c2y = y2 + (down ? -36 : 36);
            lx = bowX; ly = my;
          } else {
            c1x = x1; c1y = my; c2x = x2; c2y = my;
            lx = (x1 + x2) / 2; ly = my;
          }
        }
      }

      const d = `M ${x1} ${y1} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${x2} ${y2}`;
      appendWire(svg, { ...edge, d, x1, y1, lx, ly, placed, cardRects });
    });
  }

  function renderL1Layered(m) {
    const isSplit = state.lens === "logic";
    const isHoriz = state.layoutDir === "horizontal" && !isSplit;
    const fl = isSplit ? activeFlow(m) : null;
    const proj = computeL1Projection(m);

    const stepBadges = new Map();
    if (fl) {
      fl.steps.forEach((s, idx) => {
        const fs = s.path ? m.fileSummaryByPath.get(s.path) : null;
        const nid = (s.domainId && proj.nodeById.has(s.domainId))
          ? s.domainId
          : (fs && proj.nodeById.has(fs.submoduleId) ? fs.submoduleId : s.domainId);
        if (!nid) return;
        let arr = stepBadges.get(nid);
        if (!arr) { arr = []; stepBadges.set(nid, arr); }
        arr.push({ num: s.num, active: idx === state.stepIdx, done: idx < state.stepIdx });
      });
    }

    const wrap = el("div", "lv-canvas-wrap lv-fade-in");
    const svg = svgEl("svg", { class: "lv-wire-svg", "aria-hidden": "true" });
    wrap.append(svg);

    const buildCard = (node, { compactBase = false } = {}) => {
      const card = el("div", "lv-domain-card" + (compactBase ? " lv-base-card" : "") + (node.kind === "submodule" ? " lv-sub-domain-card" : ""));
      card.setAttribute("role", "button");
      card.tabIndex = 0;
      card.dataset.domainCard = node.id;
      if (node.parentDomainId) card.dataset.parentDomain = node.parentDomainId;

      const onActivate = () => {
        if (node.kind === "submodule") {
          openDomain(node.parentDomainId, node.id);
        } else {
          openDomain(node.id);
        }
      };
      card.addEventListener("click", onActivate);
      card.addEventListener("keydown", ev => {
        if (ev.target !== card) return;
        if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); onActivate(); }
      });

      const floatBadge = el("span", "lv-float-badge");
      floatBadge.dataset.floatBadge = "true";
      floatBadge.hidden = true;
      card.append(floatBadge);

      const top = el("div", "lv-domain-top");
      const titleWrap = el("div", "lv-domain-title-wrap");
      for (const b of stepBadges.get(node.id) || []) {
        titleWrap.append(el("span", "lv-step-dot" + (b.active ? " is-active" : b.done ? " is-done" : ""), String(b.num)));
      }
      const preferTitle = state.showOverlay || node.kind === "submodule";
      titleWrap.append(el("h3", "lv-domain-name", preferTitle ? node.name : node.codeScope));
      top.append(titleWrap, el("span", "lv-domain-count", `${node.fileCount}`));

      const subline = el("p", "lv-domain-role", node.kind === "submodule"
        ? [node.codeName, node.codeScope].filter(Boolean).join(" · ")
        : state.showOverlay ? node.role : node.codeScope);
      if (node.kind === "submodule") subline.title = subline.textContent;
      card.append(top, subline);

      // Hover-revealed zero-shift micro-actions (Split large domain / Demote noisy hub to Shared Base)
      if (!isSplit) {
        const actions = el("div", "lv-card-actions");
        if (node.canSplit && !compactBase) {
          const splitBtn = btn("lv-card-act-btn", "⊞ 拆开", ev => {
            ev.stopPropagation();
            unpackDomain(node.id);
          });
          splitBtn.title = "原地拆成内部子板块参与连线";
          splitBtn.dataset.livingSplit = node.id;
          actions.append(splitBtn);
        }
        if (compactBase) {
          const restBtn = btn("lv-card-act-btn is-accent", "↑ 恢复", ev => {
            ev.stopPropagation();
            setNodeDemoted(node.id, false);
          });
          restBtn.title = "恢复回原本架构层";
          restBtn.dataset.livingRestore = node.id;
          actions.append(restBtn);
        } else {
          const demBtn = btn("lv-card-act-btn", "↓ 降级", ev => {
            ev.stopPropagation();
            setNodeDemoted(node.id, true);
          });
          demBtn.title = "降级为共享底座（不参与主干连线轰炸，悬停/点击仍查全部依赖）";
          demBtn.dataset.livingDemote = node.id;
          actions.append(demBtn);
        }
        card.append(actions);
      }

      card.addEventListener("mouseenter", () => { state.hoveredL1 = node.id; drawL1Wires(m, proj, wrap, svg); });
      card.addEventListener("mouseleave", () => { if (state.hoveredL1 === node.id) { state.hoveredL1 = null; drawL1Wires(m, proj, wrap, svg); } });
      return card;
    };

    const layerContainer = el("div", isHoriz ? "lv-layers-horizontal" : "lv-layers-vertical");
    const sortedLayers = [...m.arch.layers].sort((a, b) => a.rank - b.rank);
    for (const layer of sortedLayers) {
      const layerDomains = m.arch.domains.filter(d => d.layerId === layer.id);
      const regularNodes = [];
      const unpackedGroups = [];
      for (const dom of layerDomains) {
        if (proj.unpackedSet.has(dom.id)) {
          const activeKids = (proj.nodeByParent.get(dom.id) || []).filter(n => !n.demoted);
          if (activeKids.length) unpackedGroups.push({ dom, kids: activeKids });
        } else {
          const n = proj.nodeById.get(dom.id);
          if (n && !n.demoted) regularNodes.push(n);
        }
      }
      if (!regularNodes.length && !unpackedGroups.length) continue;

      const toneClass = layer.emphasis === "primary" ? " is-primary" : layer.emphasis === "peripheral" ? " is-peripheral" : "";
      const band = el("section", "lv-layer-band" + toneClass);
      band.dataset.livingLayer = layer.id;

      const head = el("div", "lv-layer-head");
      const titleEl = el("h2", "lv-layer-title", layer.title);
      if (layer.caption) titleEl.title = layer.caption;
      head.append(titleEl);
      band.append(head);

      if (regularNodes.length) {
        const grid = el("div", "lv-domain-grid");
        grid.dataset.cols = String(Math.min(5, regularNodes.length));
        for (const node of regularNodes) grid.append(buildCard(node));
        band.append(grid);
      }

      for (const { dom, kids } of unpackedGroups) {
        const groupBox = el("div", "lv-unpacked-group");
        groupBox.dataset.livingUnpackedGroup = dom.id;
        const gHead = el("div", "lv-unpacked-head");
        gHead.append(el("span", "lv-unpacked-title", `${dom.name}（已拆为 ${kids.length} 个子板块 · 实时重算连线）`));
        const mergeBtn = btn("lv-card-act-btn is-accent", "⊟ 合并收回", () => mergeDomain(dom.id));
        mergeBtn.dataset.livingMerge = dom.id;
        gHead.append(mergeBtn);
        groupBox.append(gHead);
        const subGrid = el("div", "lv-domain-grid");
        subGrid.dataset.cols = String(Math.min(4, kids.length));
        for (const kid of kids) subGrid.append(buildCard(kid));
        groupBox.append(subGrid);
        band.append(groupBox);
      }

      layerContainer.append(band);
    }
    wrap.append(layerContainer);

    // Dedicated Shared-Base Tray for demoted high-fan-in hubs (keeps main canvas clean; hover still reveals ALL callers!)
    const demotedNodes = proj.nodes.filter(n => n.demoted);
    if (demotedNodes.length) {
      const tray = el("section", "lv-base-tray");
      tray.dataset.livingBaseTray = "true";
      const tHead = el("div", "lv-layer-head");
      const tLeft = el("div", "lv-chip-row");
      tLeft.append(
        el("h2", "lv-layer-title", `共享底座 · 已降级 (${demotedNodes.length})`),
        el("span", "lv-label-muted", "逻辑不变，平时收起底座连线防干扰 · 悬停可看全部调用方"),
      );
      const restoreAllBtn = btn("lv-card-act-btn is-accent", "↑ 恢复全部", () => {
        const next = { ...state.demotedOverrides };
        for (const n of demotedNodes) next[n.id] = false;
        commitNav({ demotedOverrides: next });
      });
      restoreAllBtn.dataset.livingRestoreAll = "true";
      tHead.append(tLeft, restoreAllBtn);
      tray.append(tHead);

      const baseGrid = el("div", "lv-base-grid");
      for (const node of demotedNodes) baseGrid.append(buildCard(node, { compactBase: true }));
      tray.append(baseGrid);
      wrap.append(tray);
    }

    if (isSplit) {
      const split = el("div", "lv-split");
      split.append(wrap, renderLogicInspector(m));
      container.replaceChildren(split);
    } else {
      container.replaceChildren(wrap);
    }

    const redraw = () => drawL1Wires(m, proj, wrap, svg);
    requestAnimationFrame(redraw);
    observeResize(wrap, redraw);
  }

  // ---------------- L1 Auto-Flattened View (Small Repos) ----------------
  function drawFlatWires(m, wrap, svg) {
    if (!wrap || !svg) return;
    const W = wrap.scrollWidth;
    const H = wrap.scrollHeight;
    svg.setAttribute("width", String(W));
    svg.setAttribute("height", String(H));
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    svg.replaceChildren();
    createMarkers(svg);

    const focus = state.hoveredFlatFile;
    const fl = state.lens === "logic" ? activeFlow(m) : null;
    const doneSet = new Set();
    let activeFile = null;
    if (fl && !focus) {
      fl.steps.forEach((s, i) => { if (i < state.stepIdx) doneSet.add(s.path); });
      activeFile = fl.steps[state.stepIdx]?.path || null;
    }

    const allEdges = [];
    for (const list of m.fileOutEdges.values()) allEdges.push(...list);

    wrap.querySelectorAll("[data-flat-file]").forEach(card => {
      const p = card.dataset.flatFile;
      const badgeEl = card.querySelector("[data-float-badge]");
      card.classList.remove("lv-card-dim", "lv-card-focus", "lv-card-upstream", "lv-card-downstream", "lv-card-new");
      if (badgeEl) { badgeEl.hidden = true; badgeEl.className = "lv-float-badge"; badgeEl.textContent = ""; }

      if (focus) {
        const isIn = allEdges.some(e => e.from === p && e.to === focus);
        const isOut = allEdges.some(e => e.from === focus && e.to === p);
        if (p === focus) {
          card.classList.add("lv-card-focus");
          if (badgeEl) { badgeEl.hidden = false; badgeEl.classList.add("is-focus"); badgeEl.textContent = "当前"; }
        } else if (isIn) {
          card.classList.add("lv-card-upstream");
          if (badgeEl) { badgeEl.hidden = false; badgeEl.classList.add("is-up"); badgeEl.textContent = "← 调用方"; }
        } else if (isOut) {
          card.classList.add("lv-card-downstream");
          if (badgeEl) { badgeEl.hidden = false; badgeEl.classList.add("is-down"); badgeEl.textContent = "去向 →"; }
        } else card.classList.add("lv-card-dim");
      } else if (fl) {
        if (p === activeFile) card.classList.add("lv-card-focus");
        else if (doneSet.has(p)) card.classList.add("lv-card-upstream");
        else card.classList.add("lv-card-dim");
      } else if (state.lens === "vibe" && state.vibeFilter === "active" && m.changedFiles.size) {
        if (m.changedFiles.has(p)) {
          const added = m.fileChange.get(p) === "added";
          card.classList.add(added ? "lv-card-new" : "lv-card-downstream");
        } else card.classList.add("lv-card-dim");
      }
    });

    let edges = [];
    if (focus) {
      edges = allEdges.filter(e => e.from === focus || e.to === focus).map(e => ({
        from: e.from, to: e.to, label: e.label,
        color: e.to === focus ? "var(--lv-ink)" : "var(--lv-accent)",
        dash: e.to === focus ? "lv-wire-dash" : "", animated: true, showLabel: true, opacity: 1,
      }));
    } else if (fl) {
      fl.steps.forEach((s, idx) => {
        if (idx <= state.stepIdx && s.edgeFrom) {
          const cur = idx === state.stepIdx;
          edges.push({
            from: s.edgeFrom, to: s.path, label: s.edgeLabel || `步骤 ${s.num}`,
            color: cur ? "var(--lv-accent)" : "var(--lv-ink)",
            dash: cur ? "" : "lv-wire-dash", animated: cur, showLabel: true, opacity: cur ? 1 : 0.55,
          });
        }
      });
    } else {
      edges = allEdges.map(e => ({
        from: e.from, to: e.to, label: e.label, color: e.isNew ? "var(--lv-success)" : "var(--lv-accent)",
        dash: "", animated: false, showLabel: allEdges.length <= 8, opacity: 0.85,
      }));
    }

    const placed = [];
    edges.forEach((e, idx) => {
      const aEl = wrap.querySelector(`[data-flat-file="${CSS.escape(e.from)}"]`);
      const bEl = wrap.querySelector(`[data-flat-file="${CSS.escape(e.to)}"]`);
      if (!aEl || !bEl) return;
      const a = rectIn(aEl, wrap);
      const b = rectIn(bEl, wrap);
      const right = b.cx >= a.cx;
      const x1 = right ? a.right : a.left;
      const y1 = a.cy + (idx % 2 === 0 ? -7 : 7);
      const x2 = right ? b.left : b.right;
      const y2 = b.cy + (idx % 2 === 0 ? -7 : 7);
      const mx = (x1 + x2) / 2;
      const d = `M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`;
      appendWire(svg, { ...e, d, x1, y1, lx: mx, ly: (y1 + y2) / 2, placed });
    });
  }

  function renderFlat(m) {
    const isSplit = state.lens === "logic";
    const fl = isSplit ? activeFlow(m) : null;
    const stepByFile = new Map();
    if (fl) fl.steps.forEach((s, i) => stepByFile.set(s.path, { num: s.num, active: i === state.stepIdx, done: i < state.stepIdx }));

    const wrap = el("div", "lv-canvas-wrap");
    const svg = svgEl("svg", { class: "lv-wire-svg", "aria-hidden": "true" });
    wrap.append(svg);

    const grid = el("div", "lv-flat-grid");
    for (const colIdx of [0, 1, 2]) {
      const col = el("div", "lv-flat-col");
      for (const f of m.arch.fileSummaries.filter(item => (m.flatCols.get(item.path) ?? 1) === colIdx)) {
        const card = btn("lv-domain-card", "", () => openFile(f.path));
        card.dataset.flatFile = f.path;
        const floatBadge = el("span", "lv-float-badge");
        floatBadge.dataset.floatBadge = "true";
        floatBadge.hidden = true;
        card.append(floatBadge);

        const top = el("div", "lv-domain-top");
        const titleWrap = el("div", "lv-domain-title-wrap");
        const b = stepByFile.get(f.path);
        if (b) titleWrap.append(el("span", "lv-step-dot" + (b.active ? " is-active" : b.done ? " is-done" : ""), String(b.num)));
        const nameEl = el("span", "lv-file-name", shortName(f.path));
        nameEl.style.fontSize = "14px";
        titleWrap.append(nameEl);
        top.append(titleWrap);

        const syms = (m.symbolsByPath.get(f.path) || []).filter(s => s.name !== "<module>").slice(0, 3).map(s => s.name);
        const sub = el("p", "lv-domain-role", state.showOverlay ? f.role : (syms.join(" · ") || f.path));
        card.append(top, sub);

        card.addEventListener("mouseenter", () => { state.hoveredFlatFile = f.path; drawFlatWires(m, wrap, svg); });
        card.addEventListener("mouseleave", () => { if (state.hoveredFlatFile === f.path) { state.hoveredFlatFile = null; drawFlatWires(m, wrap, svg); } });
        col.append(card);
      }
      grid.append(col);
    }
    wrap.append(grid);

    if (isSplit) {
      const split = el("div", "lv-split");
      split.append(wrap, renderLogicInspector(m));
      container.replaceChildren(split);
    } else {
      container.replaceChildren(wrap);
    }

    const redraw = () => drawFlatWires(m, wrap, svg);
    requestAnimationFrame(redraw);
    observeResize(wrap, redraw);
  }

  // ---------------- L2 Inside One Domain ----------------
  function drawL2Wires(m, dom, wrap, svg) {
    if (!wrap || !svg) return;
    const W = wrap.scrollWidth;
    const H = wrap.scrollHeight;
    svg.setAttribute("width", String(W));
    svg.setAttribute("height", String(H));
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    svg.replaceChildren();
    createMarkers(svg);

    const focusFile = state.hoveredL2File;
    let items = [];
    if (focusFile) {
      const out = (m.fileOutEdges.get(focusFile) || []).filter(e => m.fileSummaryByPath.get(e.to)?.domainId === dom.id);
      const inc = (m.fileInEdges.get(focusFile) || []).filter(e => m.fileSummaryByPath.get(e.from)?.domainId === dom.id);
      items = [
        ...inc.map(e => ({ aSel: `[data-l2-file="${CSS.escape(e.from)}"]`, bSel: `[data-l2-file="${CSS.escape(e.to)}"]`, label: e.label, color: e.isNew ? "var(--lv-success)" : "var(--lv-ink)", dash: "lv-wire-dash", animated: true })),
        ...out.map(e => ({ aSel: `[data-l2-file="${CSS.escape(e.from)}"]`, bSel: `[data-l2-file="${CSS.escape(e.to)}"]`, label: e.label, color: e.isNew ? "var(--lv-success)" : "var(--lv-accent)", dash: "", animated: true })),
      ];
    } else {
      items = (m.subEdgesByDomain.get(dom.id) || []).map(e => ({
        aSel: `[data-sub-card="${CSS.escape(e.from)}"]`,
        bSel: `[data-sub-card="${CSS.escape(e.to)}"]`,
        label: e.label, color: e.isNew ? "var(--lv-success)" : "var(--lv-accent)", dash: "", animated: true,
      }));
    }

    const placed = [];
    items.forEach((item, idx) => {
      const aEl = wrap.querySelector(item.aSel);
      const bEl = wrap.querySelector(item.bSel);
      if (!aEl || !bEl) return;
      const a = rectIn(aEl, wrap);
      const b = rectIn(bEl, wrap);
      const right = b.cx >= a.cx;
      const sameCol = Math.abs(a.cx - b.cx) < 80;
      let x1, y1, x2, y2, c1x, c1y, c2x, c2y, lx, ly;
      if (sameCol) {
        const rail = Math.max(a.right, b.right) + 20 + (idx % 2) * 14;
        x1 = a.right; y1 = a.cy; x2 = b.right; y2 = b.cy;
        c1x = rail; c1y = y1; c2x = rail; c2y = y2;
        lx = rail + 4; ly = (y1 + y2) / 2;
      } else {
        x1 = right ? a.right : a.left; y1 = a.top + 40 + (idx % 2) * 20;
        x2 = right ? b.left : b.right; y2 = b.top + 40 + (idx % 2) * 20;
        const mx = (x1 + x2) / 2;
        c1x = mx; c1y = y1; c2x = mx; c2y = y2;
        lx = mx; ly = (y1 + y2) / 2;
      }
      const d = `M ${x1} ${y1} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${x2} ${y2}`;
      appendWire(svg, { ...item, d, x1, y1, lx, ly, showLabel: items.length <= 6, opacity: 1, placed });
    });
  }

  function renderDomainBanner(m, dom) {
    const banner = el("div", "lv-l2-banner");
    const top = el("div", "lv-l2-top");
    const leftHead = el("div", "lv-chip-row");
    leftHead.append(el("h1", "lv-l2-title", dom.name), el("span", "lv-l2-scope", dom.codeScope));
    top.append(leftHead, el("span", "lv-label-muted", dom.role));
    banner.append(top);

    const extIn = m.arch.relations.filter(r => r.to === dom.id);
    const extOut = m.arch.relations.filter(r => r.from === dom.id);
    if (extIn.length || extOut.length) {
      const links = el("div", "lv-boundary-links");
      for (const rel of extIn) {
        const srcDom = m.domainById.get(rel.from);
        if (!srcDom) continue;
        links.append(btn("lv-boundary-btn is-in", `← 调用方：${srcDom.name}（${rel.label}）`, () => openDomain(srcDom.id)));
      }
      for (const rel of extOut) {
        const dstDom = m.domainById.get(rel.to);
        if (!dstDom) continue;
        links.append(btn("lv-boundary-btn is-out", `去向：${dstDom.name}（${rel.label}）→`, () => openDomain(dstDom.id)));
      }
      banner.append(links);
    }
    return banner;
  }

  function orderedModuleFiles(m, sub) {
    return [...sub.paths].sort((a, b) => {
      const ca = m.changedFiles.has(a) ? 1 : 0;
      const cb = m.changedFiles.has(b) ? 1 : 0;
      if (ca !== cb) return cb - ca;
      const da = (m.fileInEdges.get(a)?.length || 0) + (m.fileOutEdges.get(a)?.length || 0);
      const db = (m.fileInEdges.get(b)?.length || 0) + (m.fileOutEdges.get(b)?.length || 0);
      return db - da || (a < b ? -1 : 1);
    });
  }

  function renderModuleFileRow(m, path, onHover) {
    const summary = m.fileSummaryByPath.get(path);
    const change = m.fileChange.get(path) || "unchanged";
    const style = change === "added" ? " is-added" : change === "modified" ? " is-changed" : "";
    const row = btn("lv-file-row" + style, "", () => openFile(path));
    row.dataset.l2File = path;
    row.title = path;

    const body = el("div", "lv-file-main");
    const nameRow = el("div", "lv-chip-row");
    nameRow.append(el("span", "lv-file-name", shortName(path)));
    if (change === "added") nameRow.append(el("span", "lv-badge-added", "新增"));
    else if (change === "modified") nameRow.append(el("span", "lv-badge-mod", "改"));
    body.append(nameRow, el("span", "lv-file-role", state.showOverlay ? (summary?.role || path) : path));

    const badges = el("div", "lv-file-badges");
    const incoming = m.fileInEdges.get(path)?.length || 0;
    const outgoing = m.fileOutEdges.get(path)?.length || 0;
    if (incoming) badges.append(el("span", "", `←${incoming}`));
    if (outgoing) badges.append(el("span", "", `${outgoing}→`));
    row.append(body, badges);

    const highlight = () => { state.hoveredL2File = path; onHover(); };
    const clearHighlight = () => {
      if (state.hoveredL2File === path) { state.hoveredL2File = null; onHover(); }
    };
    row.addEventListener("mouseenter", highlight);
    row.addEventListener("focus", highlight);
    row.addEventListener("mouseleave", () => { if (!row.matches(":focus")) clearHighlight(); });
    row.addEventListener("blur", clearHighlight);
    return row;
  }

  function renderModuleGroups(m, sub, paths, onHover) {
    const list = el("div", "lv-sub-files");
    if (paths.length <= FILE_BATCH_SIZE) {
      for (const path of paths) list.append(renderModuleFileRow(m, path, onHover));
      return list;
    }

    for (const [index, group] of groupModuleFiles(paths, m).entries()) {
      const section = el("section", "lv-file-group");
      section.dataset.livingFileGroup = group.id;
      const key = `${sub.id}\0${group.id}`;
      const count = fileGroupCounts.get(key) ?? (index === 0 ? FILE_BATCH_SIZE : 0);
      const { paths: members } = group;
      const setCount = (nextCount, selector) => {
        fileGroupCounts.set(key, nextCount);
        render();
        const current = container.querySelector(`[data-living-file-group="${CSS.escape(group.id)}"]`);
        (current?.querySelector(selector) ?? current?.querySelector("button"))?.focus({ preventScroll: true });
      };
      const toggle = btn("lv-file-group-title", "", () => setCount(count ? 0 : FILE_BATCH_SIZE, ".lv-file-group-title"));
      toggle.setAttribute("aria-expanded", String(count > 0));
      toggle.append(el("span", "", group.title), el("span", "lv-domain-count", `${members.length} 文件`));
      section.append(toggle);
      if (count) {
        const rows = el("div", "lv-sub-files");
        for (const path of members.slice(0, count)) rows.append(renderModuleFileRow(m, path, onHover));
        if (members.length > count) {
          const next = btn("lv-ghost-btn", `显示下一批 ${Math.min(FILE_BATCH_SIZE, members.length - count)} 个文件`,
            () => setCount(count + FILE_BATCH_SIZE, `[data-l2-file="${CSS.escape(members[count])}"]`));
          next.dataset.livingMoreFiles = group.id;
          rows.append(next);
        }
        section.append(rows);
      }
      list.append(section);
    }
    return list;
  }

  function renderL2(m) {
    const dom = m.domainById.get(state.domainId);
    if (!dom) { commitNav({ level: "L1", domainId: null }, { push: false }); return; }

    const submodules = dom.submodules.map(id => m.subById.get(id)).filter(Boolean);
    const selected = submodules.find(sub => sub.id === state.submoduleId);
    const frag = doc.createDocumentFragment();
    if (!selected) frag.append(renderDomainBanner(m, dom));

    const wrap = el("div", "lv-canvas-wrap");
    const svg = svgEl("svg", { class: "lv-wire-svg", "aria-hidden": "true" });
    wrap.append(svg);

    const grid = el("div", "lv-sub-grid");
    const redraw = () => drawL2Wires(m, dom, wrap, svg);
    for (const sub of selected ? [selected] : submodules) {
      const card = el("section", "lv-sub-card");
      card.dataset.subCard = sub.id;

      const sh = el("div", "lv-sub-head");
      const label = submoduleText(sub);
      const heading = el("div", "lv-sub-heading");
      const title = el("h3", "lv-sub-title");
      if (selected) title.textContent = label.title;
      else {
        const open = btn("lv-sub-open", label.title, () => openDomain(dom.id, sub.id));
        open.dataset.livingOpenSubmodule = sub.id;
        title.append(open);
      }
      const scope = [label.codeName, label.scope].filter(Boolean).join(" · ");
      heading.append(title, el("span", "lv-sub-scope", scope));
      if (selected && state.showOverlay && sub.role) heading.append(el("span", "lv-label-muted", sub.role));
      sh.append(heading, el("span", "lv-domain-count", `${sub.fileCount} 文件`));
      card.append(sh);

      const paths = orderedModuleFiles(m, sub);
      if (selected) card.append(renderModuleGroups(m, sub, paths, redraw));
      else {
        const preview = el("div", "lv-sub-files");
        for (const path of paths.slice(0, FILE_BATCH_SIZE)) preview.append(renderModuleFileRow(m, path, redraw));
        card.append(preview);
      }
      grid.append(card);
    }
    wrap.append(grid);
    frag.append(wrap);
    container.replaceChildren(frag);

    requestAnimationFrame(redraw);
    observeResize(wrap, redraw);
  }

  // ---------------- L3 Single File 3-Column Physically Wired Trace ----------------
  function drawL3Wires(wrap, svg) {
    if (!wrap || !svg) return;
    const W = wrap.scrollWidth;
    const H = wrap.scrollHeight;
    svg.setAttribute("width", String(W));
    svg.setAttribute("height", String(H));
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    svg.replaceChildren();
    createMarkers(svg);

    const center = wrap.querySelector("[data-center-card]");
    if (!center) return;
    const cr = rectIn(center, wrap);

    const inCards = [...wrap.querySelectorAll("[data-in-card]")];
    inCards.forEach((card, idx) => {
      const rr = rectIn(card, wrap);
      if (rr.right >= cr.left - 8) return; // stacked mobile layout
      const x1 = rr.right;
      const y1 = rr.cy;
      const x2 = cr.left;
      const y2 = cr.top + 48 + ((idx + 0.5) / Math.max(1, inCards.length)) * Math.min(160, Math.max(40, cr.h - 80));
      const mx = (x1 + x2) / 2;
      const isNew = card.dataset.edgeNew === "true";
      appendWire(svg, {
        d: `M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`,
        x1, y1, lx: mx, ly: (y1 + y2) / 2,
        color: isNew ? "var(--lv-success)" : "var(--lv-ink)",
        dash: "lv-wire-dash", animated: true, showLabel: false, opacity: 1, placed: [],
      });
    });

    const outCards = [...wrap.querySelectorAll("[data-out-card]")];
    outCards.forEach((card, idx) => {
      const rr = rectIn(card, wrap);
      if (cr.right >= rr.left - 8) return;
      const fromSet = new Set((card.dataset.fromFuncs || "").split("\0").filter(Boolean));
      const matchedFnId = state.activeFuncId && fromSet.has(state.activeFuncId)
        ? state.activeFuncId
        : (card.dataset.fromFunc || "");
      const fnEl = matchedFnId ? wrap.querySelector(`[data-func-row="${CSS.escape(matchedFnId)}"]`) : null;
      const dim = Boolean(state.activeFuncId) && !fromSet.has(state.activeFuncId);
      const isNew = card.dataset.edgeNew === "true";
      const x1 = fnEl ? rectIn(fnEl, wrap).right : cr.right;
      const y1 = fnEl ? rectIn(fnEl, wrap).cy : cr.top + 56 + idx * 24;
      const x2 = rr.left;
      const y2 = rr.cy;
      const mx = (x1 + x2) / 2;
      appendWire(svg, {
        d: `M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`,
        x1, y1, lx: mx, ly: (y1 + y2) / 2,
        color: isNew ? "var(--lv-success)" : "var(--lv-accent)",
        dash: "", animated: !dim, showLabel: false, opacity: dim ? 0.14 : 1, placed: [],
      });
    });
  }

  async function fetchSymbolSource(m, sym, preEl) {
    const cacheKey = `${m.frame.id}\0${sym.id}`;
    if (sourceCache.has(cacheKey)) {
      preEl.textContent = sourceCache.get(cacheKey);
      return;
    }
    if (!loadSource) {
      preEl.textContent = sym.signature || `${sym.path}:${sym.startLine}-${sym.endLine}`;
      return;
    }
    if (sourceAbort) sourceAbort.abort();
    const controller = new AbortController();
    sourceAbort = controller;
    const view = currentView;
    const current = () => !destroyed && !controller.signal.aborted && view === currentView && m.frame.id === state.frameId;
    preEl.textContent = "正在读取源码…";
    try {
      const res = await loadSource({ frameId: m.frame.id, symbolId: sym.id, signal: controller.signal });
      if (!current()) return;
      sourceCache.set(cacheKey, res.text);
      preEl.textContent = res.text;
    } catch (err) {
      if (!current()) return;
      preEl.textContent = err instanceof Error ? err.message : "源码读取失败";
    }
  }

  function renderL3(m) {
    const path = state.filePath;
    if (!path || !m.fileSummaryByPath.has(path)) {
      commitNav({ level: "L1", filePath: null }, { push: false });
      return;
    }
    const fs = m.fileSummaryByPath.get(path);
    const sub = m.subById.get(fs.submoduleId);
    const siblings = (sub?.paths || []).filter(p => p !== path).slice(0, 14);
    const incoming = m.fileInEdges.get(path) || [];
    const outgoing = m.fileOutEdges.get(path) || [];

    const wrap = el("div", "lv-canvas-wrap");
    const svg = svgEl("svg", { class: "lv-wire-svg", "aria-hidden": "true" });
    wrap.append(svg);

    const grid = el("div", "lv-l3-grid");

    const buildPeerCol = (items, dir) => {
      const col = el("section", "lv-l3-col");
      const title = dir === "in" ? `← 调用方 · 上游 (${items.length})` : `去向 · 下游 (${items.length}) →`;
      col.append(el("h2", "lv-l3-col-title is-" + dir, title));
      if (!items.length) {
        col.append(el("div", "lv-empty", dir === "in" ? "顶层入口" : "终端执行 / 落盘"));
        return col;
      }
      const colKey = `${path}:${dir}`;
      const showAll = expandedPeerCols.has(colKey);
      const visible = showAll ? items : items.slice(0, 10);
      for (const rec of visible) {
        const peerPath = dir === "in" ? rec.from : rec.to;
        const peerSummary = m.fileSummaryByPath.get(peerPath);
        const dim = dir === "out" && Boolean(state.activeFuncId) && !rec.fromSymbols.has(state.activeFuncId);
        const card = btn("lv-peer-card is-" + dir + (dim ? " lv-card-dim" : ""), "", () => openFile(peerPath));
        if (dir === "in") card.dataset.inCard = peerPath;
        else {
          card.dataset.outCard = peerPath;
          card.dataset.fromFunc = rec.fromFunc;
          card.dataset.fromFuncs = [...rec.fromSymbols].join("\0");
        }
        card.dataset.edgeNew = String(Boolean(rec.isNew));
        const top = el("div", "lv-peer-top");
        top.append(el("span", "lv-peer-name", shortName(peerPath)), el("span", "lv-peer-edge", rec.label));
        card.append(top);
        if (state.showOverlay && peerSummary) card.append(el("span", "lv-file-role", peerSummary.role));
        col.append(card);
      }
      if (items.length > 10) {
        col.append(btn("lv-ghost-btn", showAll ? "收起列表" : `展开其余 ${items.length - 10} 项`, () => {
          if (showAll) expandedPeerCols.delete(colKey); else expandedPeerCols.add(colKey);
          render();
        }));
      }
      return col;
    };

    const leftCol = buildPeerCol(incoming, "in");
    const centerCol = el("section", "lv-l3-col");
    const rightCol = buildPeerCol(outgoing, "out");

    const centerCard = el("div", "lv-center-card");
    centerCard.dataset.centerCard = path;

    const head = el("div", "lv-center-head");
    const titleBox = el("div", "");
    const titleLine = el("div", "lv-chip-row");
    titleLine.append(el("h1", "lv-center-title", shortName(path)));
    if (fs.provenance === "ai_report") {
      titleLine.append(el("span", "lv-prov-pill" + (fs.stale ? " is-stale" : " is-ai"), fs.stale ? "AI 解读 · 待更新" : "AI 解读"));
    }
    if (fs.change !== "unchanged") {
      titleLine.append(el("span", "lv-prov-pill", CHANGE_ZH[fs.change] || fs.change));
    }
    titleBox.append(titleLine, el("p", "lv-center-path", path));

    const actions = el("div", "lv-center-actions");
    const fileLoc = makeLocation(m, null, path);
    if (onOpenSource) {
      const openBtn = btn("lv-accent-btn", "打开文件", () => { void onOpenSource(fileLoc); });
      openBtn.dataset.livingOpenSource = path;
      actions.append(openBtn);
    }
    if (onOpenDiff && (!canOpenDiff || canOpenDiff(fileLoc))) {
      const diffBtn = btn("lv-ghost-btn", "查看差异", () => { void onOpenDiff(fileLoc); });
      diffBtn.dataset.livingOpenDiff = path;
      actions.append(diffBtn);
    }
    head.append(titleBox, actions);
    centerCard.append(head);

    if (state.showOverlay) {
      const roleP = el("p", "", fs.role + (fs.detail ? " — " + fs.detail : ""));
      roleP.style.margin = "0";
      roleP.style.fontSize = "12px";
      centerCard.append(roleP);
    }

    // Internal symbols / key functions (always keep active focused symbol visible even in large files)
    const allSyms = (m.symbolsByPath.get(path) || []).filter(s => s.kind !== "module" && s.kind !== "file");
    const baseSyms = allSyms.length ? allSyms : (m.symbolsByPath.get(path) || []);
    const displaySyms = baseSyms.slice(0, 18);
    if (state.activeFuncId && !displaySyms.some(s => s.id === state.activeFuncId)) {
      const targetSym = baseSyms.find(s => s.id === state.activeFuncId);
      if (targetSym) displaySyms.unshift(targetSym);
    }

    const fnHead = el("div", "lv-peer-top");
    fnHead.append(el("span", "lv-label-muted", `关键符号 (${allSyms.length || displaySyms.length}) · 点击可隔离它的出线`));
    if (state.activeFuncId) {
      fnHead.append(btn("lv-crumb-btn", "显示全部出线", () => { state.activeFuncId = null; render(); }));
    }
    centerCard.append(fnHead);

    const fnList = el("div", "lv-fn-list");
    for (const sym of displaySyms) {
      const focused = state.activeFuncId === sym.id;
      const expanded = state.expandedFuncId === sym.id;
      const row = el("div", "lv-fn-row" + (focused ? " is-active" : ""));
      row.dataset.funcRow = sym.id;

      const rowTop = el("div", "lv-fn-top");
      const pick = btn("lv-fn-pick", "", () => {
        state.activeFuncId = state.activeFuncId === sym.id ? null : sym.id;
        render();
      });
      pick.append(
        el("span", "lv-fn-name", sym.name + (sym.kind === "function" || sym.kind === "method" ? "()" : "")),
        el("span", "lv-fn-line", `L${sym.startLine}`),
      );

      const fnBtns = el("div", "lv-chip-row");
      const srcBtn = btn("lv-ghost-btn", expanded ? "收起" : "源码", () => {
        state.expandedFuncId = expanded ? null : sym.id;
        render();
      });
      fnBtns.append(srcBtn);
      if (onOpenSource) {
        fnBtns.append(btn("lv-ghost-btn", "跳行", () => { void onOpenSource(makeLocation(m, sym, path)); }));
      }
      rowTop.append(pick, fnBtns);
      row.append(rowTop);

      const displayTitle = sym.name + (sym.kind === "function" || sym.kind === "method" ? "()" : "");
      if (sym.signature && state.showOverlay && sym.signature.trim() !== sym.name && sym.signature.trim() !== displayTitle) {
        const sigEl = el("span", "lv-file-role", sym.signature);
        sigEl.style.fontFamily = "var(--lv-mono)";
        row.append(sigEl);
      }
      if (expanded) {
        const pre = el("pre", "lv-code-pre", "正在读取源码…");
        row.append(pre);
        void fetchSymbolSource(m, sym, pre);
      }
      fnList.append(row);
    }
    centerCard.append(fnList);
    centerCol.append(centerCard);

    if (siblings.length && sub) {
      const sibBar = el("div", "lv-siblings-bar");
      sibBar.append(el("span", "lv-label-muted", `同在「${sub.name}」的同伴：`));
      for (const sp of siblings) {
        sibBar.append(btn("lv-sibling-chip", shortName(sp), () => openFile(sp)));
      }
      centerCol.append(sibBar);
    }

    // Also surface any recorded verification receipts touching this file!
    const fileSteps = (m.doc.behaviorPlane?.steps || []).filter(s => (s.codeAnchors || []).some(a => a.path === path));
    if (fileSteps.length && onOpenReceipt) {
      const stepBar = el("div", "lv-siblings-bar");
      stepBar.append(el("span", "lv-label-muted", "关联实测步骤："));
      for (const st of fileSteps) {
        if (st.receipt) {
          stepBar.append(btn("lv-accent-btn", `${st.title}（${st.status}）· 查看回执`, () => {
            void onOpenReceipt({ frameId: m.frame.id, stepId: st.id, receipt: st.receipt });
          }));
        } else {
          stepBar.append(el("span", "lv-prov-pill", `${st.title}（${st.status}）`));
        }
      }
      centerCol.append(stepBar);
    }

    grid.append(leftCol, centerCol, rightCol);
    wrap.append(grid);
    container.replaceChildren(wrap);

    const redraw = () => drawL3Wires(wrap, svg);
    requestAnimationFrame(redraw);
    observeResize(wrap, redraw);
  }

  // ---------------- Instant Search Dropdown ----------------
  function renderDropdown(query) {
    const m = activeModel();
    const q = query.trim().toLowerCase();
    dropdown.replaceChildren();
    if (!q || !m) { dropdown.hidden = true; return; }

    const domHits = m.arch.mode === "layered"
      ? m.arch.domains.filter(d => (d.name + " " + d.codeScope + " " + d.role).toLowerCase().includes(q)).slice(0, 6)
      : [];
    const fileHits = m.arch.fileSummaries.filter(f => (f.path + " " + f.role).toLowerCase().includes(q)).slice(0, 14);

    if (!domHits.length && !fileHits.length) {
      dropdown.append(el("div", "lv-drop-role", `未找到「${query}」`));
      dropdown.hidden = false;
      return;
    }

    for (const d of domHits) {
      const item = btn("lv-drop-item", "", () => { dropdown.hidden = true; searchInput.value = ""; openDomain(d.id); });
      const head = el("div", "lv-drop-head");
      head.append(el("span", "lv-drop-name is-dom", "板块 · " + d.name), el("span", "lv-drop-meta", `${d.fileCount} 文件`));
      item.append(head, el("span", "lv-drop-role", d.role));
      dropdown.append(item);
    }
    for (const f of fileHits) {
      const dom = m.domainById.get(f.domainId);
      const item = btn("lv-drop-item", "", () => openFile(f.path));
      const head = el("div", "lv-drop-head");
      head.append(el("span", "lv-drop-name", shortName(f.path)), el("span", "lv-drop-meta", dom?.name || f.path));
      item.append(head, el("span", "lv-drop-role", f.role));
      dropdown.append(item);
    }
    dropdown.hidden = false;
  }

  // ---------------- Master Render ----------------
  function render() {
    if (destroyed) return;
    const frame = activeFrame();
    const m = activeModel(frame);
    renderHeader(m);
    if (loadFrame && state.symbolDrawerOpen) renderSymbolDrawer();
    if (!m) {
      if (loadFrame && frame) showFrameLoad(container, frame, "architecture");
      else container.replaceChildren(el("div", "lv-empty", state.notice || "暂无可展示的图谱视图。"));
      return;
    }
    if (loadFrame && frame.detailsLoaded === false && (state.level !== "L1" || state.lens === "logic")) {
      showFrameLoad(container, frame, "symbols");
      return;
    }
    if (!m.arch.fileSummaries.length) {
      container.replaceChildren(el("div", "lv-empty", currentView?.notice || m.arch.summary));
      return;
    }
    if (state.level === "L1") {
      if (m.arch.mode === "flat") renderFlat(m);
      else renderL1Layered(m);
    } else if (state.level === "L2") {
      renderL2(m);
    } else {
      renderL3(m);
    }
  }

  // Global & Local Events
  searchInput.addEventListener("input", () => renderDropdown(searchInput.value));
  searchInput.addEventListener("keydown", ev => {
    if (ev.key === "Enter") {
      const first = dropdown.querySelector("button");
      if (first) first.click();
    } else if (ev.key === "Escape") {
      dropdown.hidden = true;
    }
  });
  const onDocClick = ev => {
    const path = ev.composedPath ? ev.composedPath() : [ev.target];
    if (!path.includes(searchWrap)) dropdown.hidden = true;
  };
  symInput.addEventListener("input", () => {
    state.symbolQuery = symInput.value;
    renderSymbolDrawer();
  });
  symInput.addEventListener("keydown", ev => {
    if (ev.key === "Escape") {
      ev.stopPropagation();
      toggleSymbolDrawer(false);
    } else if (ev.key === "Enter") {
      const first = symResults.querySelector("button[data-living-symbol-item]");
      if (first) first.click();
    }
  });
  const onKeyDown = ev => {
    if (ev.key === "Escape" && state.symbolDrawerOpen) { ev.preventDefault(); toggleSymbolDrawer(false); return; }
    if (ev.altKey && ev.key === "ArrowLeft") { ev.preventDefault(); goBack(); }
    else if (ev.altKey && ev.key === "ArrowRight") { ev.preventDefault(); goForward(); }
  };
  doc.addEventListener("click", onDocClick);
  doc.addEventListener("keydown", onKeyDown);

  function resetViewNavigation() {
    navStack.length = 0;
    navIndex = -1;
    Object.assign(state, {
      lens: "structure", level: "L1", domainId: null, submoduleId: null, filePath: null,
      flowId: null, stepIdx: 0, vibeFilter: "active", activeFuncId: null, expandedFuncId: null,
      unpackedDomains: [], demotedOverrides: {}, symbolFilter: "all", symbolQuery: "",
    });
    fileGroupCounts.clear();
    expandedPeerCols.clear();
    main.scrollTop = 0;
    searchInput.value = "";
    dropdown.hidden = true;
    dropdown.replaceChildren();
    symInput.value = "";
    symFilterRow.replaceChildren();
    symResults.replaceChildren();
    toggleSymbolDrawer(false);
  }

  function setView(nextView) {
    if (destroyed) return;
    cancelFrameLoads();
    if (loadFrame) sourceAbort?.abort();
    if (nextView?.resetNavigation) resetViewNavigation();
    currentView = loadFrame && nextView?.timeline
      ? { ...nextView, timeline: nextView.timeline.map(frame => ({ ...frame })) }
      : nextView;
    modelsByFrame = new Map();
    sourceCache.clear();
    state.notice = nextView?.notice || "";
    state.noticeError = false;
    const targetFrame = nextView?.activeId || nextView?.timeline?.[nextView.timeline.length - 1]?.id || "";
    state.frameId = targetFrame;
    const patch = { frameId: targetFrame };
    const m = activeModel();
    if (m) {
      if (state.filePath && !m.fileSummaryByPath.has(state.filePath)) {
        patch.level = "L1"; patch.filePath = null; patch.domainId = null;
      } else if (state.domainId && !m.domainById.has(state.domainId)) {
        patch.level = "L1"; patch.domainId = null;
      } else if (state.submoduleId && !m.subById.has(state.submoduleId)) {
        patch.submoduleId = null;
      }
      if (!state.flowId && m.arch.flows?.length) patch.flowId = m.arch.flows[0].id;
    }
    commitNav(patch, { push: navIndex < 0 && (!nextView?.resetNavigation || Boolean(targetFrame)) });
  }

  function focusFile(path) {
    if (!path) return;
    const m = activeModel();
    if (m && m.fileSummaryByPath.has(path)) {
      openFile(path);
    } else {
      showToast(`当前图谱中未找到文件：${path}`);
    }
  }

  function setNotice(message, error = false) {
    state.notice = message || "";
    state.noticeError = Boolean(error);
    if (!activeModel()) render();
    else if (message) showToast(message);
  }

  function destroy() {
    destroyed = true;
    cancelFrameLoads();
    stopAutoPlay();
    clearTimeout(toastTimer);
    if (sourceAbort) sourceAbort.abort();
    if (resizeObs) resizeObs.disconnect();
    doc.removeEventListener("click", onDocClick);
    doc.removeEventListener("keydown", onKeyDown);
    root.replaceChildren();
    if (isShadow && adoptedSheet) {
      root.adoptedStyleSheets = root.adoptedStyleSheets.filter(s => s !== adoptedSheet);
    }
  }

  if (view) {
    setView(view);
    if (initialPath) focusFile(initialPath);
  } else {
    render();
  }

  return { setView, focusFile, setNotice, destroy };
}

// Standalone HTTP viewer bootstrap (served by atlas-mcp at /living or /living.html)
if (typeof document !== "undefined" && document.documentElement.hasAttribute("data-atlas-living-standalone")) {
  const params = new URLSearchParams(location.hash.slice(1));
  const token = params.get("token") || "";
  const run = params.get("run") || "";
  const mountNode = document.getElementById("living-root");
  if (mountNode) {
    const authHeaders = token ? { Authorization: "Bearer " + token } : {};
    const viewer = mountLivingAtlasViewer({
      root: mountNode,
      onSwitchClassic() {
        location.href = "/" + (location.hash || "");
      },
      async loadSource({ frameId, symbolId, signal }) {
        const q = new URLSearchParams({ runId: run, frame: frameId, symbol: symbolId });
        const resp = await fetch("/api/source?" + q.toString(), { headers: authHeaders, signal });
        if (!resp.ok) throw new Error("源码读取失败 (" + resp.status + ")");
        return resp.json();
      },
    });
    if (!token || !run) {
      viewer.setNotice("缺少本地只读令牌或运行编号，请通过 atlas_open_view 获取链接。", true);
    } else {
      fetch("/api/view?" + new URLSearchParams({ runId: run }).toString(), { headers: authHeaders })
        .then(r => { if (!r.ok) throw new Error("加载图谱失败 (" + r.status + ")"); return r.json(); })
        .then(data => viewer.setView(data))
        .catch(err => viewer.setNotice(err instanceof Error ? err.message : String(err), true));
    }
  }
}
