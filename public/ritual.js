(() => {
  "use strict";

  // ── TOP-LEVEL ERROR TRAP ────────────────────────────────────
  // Errors are captured into the dev pane (click the version chip), never
  // painted onto the user-facing bar.
  window.__noe_error = null;
  window.onerror = function(msg, src, line, col, err) {
    window.__noe_error = { msg, src, line, col, err };
    window.__ritualCaptureError?.(`${msg} (line ${line})`);
    console.error("[NOE ERROR]", msg, src, line, col, err);
  };

  // ── CONFIG ──────────────────────────────────────────────────
  const params = new URLSearchParams(location.search);
  const configuredApiBases = normalizeApiBases(window.RITUAL_API_BASES || window.RITUAL_API_BASE || "");
  const isLocalHost = ["localhost", "127.0.0.1", "0.0.0.0"].includes(location.hostname);
  const forceProducer = params.has("producer");
  const forceClient = params.has("client");
  const useVideoBg = params.has("video");
  const storedApiBase = normalizeApiBase(localStorage.getItem("ritual.apiBase") || "");
  const apiBaseCandidates = unique([
    ...(storedApiBase ? [storedApiBase] : []),
    ...configuredApiBases,
    ...(isLocalHost || forceClient ? [""] : []),
  ]);
  let API_BASE = (forceProducer || (isLocalHost && !forceClient)) ? "" : (apiBaseCandidates[0] || "");
  // Generation relay — streams chat/study with no serverless 300s wall.
  // Override via window.RITUAL_RELAY_BASE (set in index.html) if it moves.
  const RELAY_BASE = String(window.RITUAL_RELAY_BASE || "https://relay.ritual-levi.com").trim().replace(/\/+$/, "");
  const DAILY_QUERY_LIMIT = 6;
  const FIXED_VISUAL = { id: "levi", name: "Levi", tendrils: 3, particles: 6, warmth: 0.15, shimmer: 0, streak: 0 };

  // Anonymous user identity
  function getUserId() {
    let id = localStorage.getItem("ritual.userId");
    if (!id) {
      // crypto.randomUUID() requires secure context (HTTPS/localhost); fall back for LAN
      const rid = (typeof crypto !== "undefined" && crypto.randomUUID) ? crypto.randomUUID() : ("xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => { const r = Math.random() * 16 | 0; return (c === "x" ? r : (r & 0x3 | 0x8)).toString(16); }));
      id = "u-" + rid;
      localStorage.setItem("ritual.userId", id);
    }
    return id;
  }
  const USER_ID = getUserId();

  // ── APP STATE ───────────────────────────────────────────────
  const app = {
    bible: null, books: [], book: "John", chapter: "1",
    drag: null, gyro: { x: 0, y: 0, z: 0, tx: 0, ty: 0, tz: 0 },
    audio: null, viz: null, seed: Math.random() * 1000, layers: makeLayers(),
    online: true, status: null,
    notebooks: [], flashcards: [], highlights: [], tags: [], quizzes: [], decks: [],
    quiz: null, quizIndex: 0, quizRevealed: false,
    activeWord: null, bgProducerStarted: false,
    // Chat state
    chatMessages: [], chatLoading: false, leviMode: "free", freeTurns: 0,
    // Notebook state
    activeNotebook: null, activeEntryIdx: -1, entryDirty: false,
    // Focus state
    focus: { type: "scripture", data: null },
    // Recall add-search filters (transient UI state)
    recallSearch: { highlights: "", flashcards: "" },
    // Side-panel note views: open note, read/write mode, search, filters, drafts
    notePanel: { left: null, right: null },
    notePanelMode: { left: "read", right: "read" },
    notePanelQuery: { left: "", right: "" },
    notePanelFilters: { left: { highlight: false, colors: [] }, right: { highlight: false, colors: [] } },
    notePanelDrafts: { left: null, right: null },
  };

  // ── MASTER CONFIG ───────────────────────────────────────────
  // One registry for user-facing display options. Add keys here, persist in
  // localStorage, and expose window.RitualConfig for other modules.
  const CONFIG_LS_KEY = "ritual.config";
  const CONFIG_DEFAULTS = { hebrewDirection: "ltr" };
  let RITUAL_CONFIG = { ...CONFIG_DEFAULTS };
  try { RITUAL_CONFIG = { ...CONFIG_DEFAULTS, ...JSON.parse(localStorage.getItem(CONFIG_LS_KEY) || "{}") }; } catch {}
  function applyConfig() {
    document.documentElement.dataset.hebdir = RITUAL_CONFIG.hebrewDirection === "rtl" ? "rtl" : "ltr";
  }
  function setConfig(key, value) {
    RITUAL_CONFIG[key] = value;
    try { localStorage.setItem(CONFIG_LS_KEY, JSON.stringify(RITUAL_CONFIG)); } catch {}
    applyConfig();
  }
  applyConfig();
  window.RITUAL_CONFIG = RITUAL_CONFIG;
  window.RitualConfig = { get: (k) => RITUAL_CONFIG[k], set: setConfig, all: () => ({ ...RITUAL_CONFIG }) };

  // ── FOCUS MANAGER ─────────────────────────────────────────
  const focus = {
    get current() { return app.focus; },
    get type() { return app.focus.type; },
    get data() { return app.focus.data; },

    setFocus(type, data = null) {
        const prev = app.focus.type;
      app.focus = { type, data };
      document.body.classList.remove("focus-scripture", "focus-study", "focus-notebook", "focus-coming-soon", "focus-levi", "focus-enrichment", "focus-studies");
      document.body.classList.add(`focus-${type}`);
      // Hide all focus content
      document.querySelectorAll(".focus-content").forEach((el) => el.classList.remove("active"));
      // Show target focus content
      const target = document.getElementById(`focus-${type}`);
      if (target) target.classList.add("active");
      // Show/hide back button
      const back = document.getElementById("focus-back");
      if (back) {
        if (type === "scripture" || type === "coming-soon" || type === "levi" || type === "enrichment" || type === "studies" || type === "study" || type === "recall") {
          back.classList.add("hidden");
        } else {
          back.classList.remove("hidden");
          const labels = { study: "Scripture", notebook: "Scripture" };
          back.innerHTML = `&larr; ${labels[type] || "Scripture"}`;
        }
      }
      updateCenterTabs();

      // Show/hide orbs based on focus type
      const orbs = document.getElementById("orb-field");
      if (orbs) orbs.classList.toggle("hidden", type !== "study");
      // Brain gaze is local to the user-studies graph view: leaving closes it.
      if (type !== "studies") {
        document.body.classList.remove("gaze");
        const gb = document.getElementById("brain-gaze");
        if (gb) gb.textContent = "Look at the brain";
      }
      // Emit event for other modules
      document.dispatchEvent(new CustomEvent("focuschange", { detail: { type, data, prev } }));
    },

    clearFocus() {
      this.setFocus("scripture");
    },

    isScripture() { return app.focus.type === "scripture"; },
    isStudy() { return app.focus.type === "study"; },
    isNotebook() { return app.focus.type === "notebook"; },
  };

  function bindCenterTabs() {
    const bar = document.getElementById("center-tabs");
    if (!bar) return;
    bar.querySelectorAll(".center-tab").forEach((tab) => {
      tab.addEventListener("click", () => {
        const kind = tab.dataset.center;
        if (kind === "scripture") focus.setFocus("scripture");
        else if (kind === "notebook") {
          const nb = app.notebooks.find((n) => n.id === app.activeNotebook) || app.notebooks[0];
          if (nb) openNotebook(nb.id);
          else if (window.RitualData?.ready) createNewNotebook();
          else toast("Sign in to create notes");
        }
        else if (kind === "recall") { focus.setFocus("recall"); renderRecallDecks(); }
        else if (kind === "studies") { focus.setFocus("studies"); openStudiesGraph(); }
        else if (kind === "levi") focus.setFocus("levi");
        else if (kind === "enrichment") { focus.setFocus("enrichment"); loadInterlinearBible(); }
        updateCenterTabs();
      });
    });
    updateCenterTabs();
  }

  function updateCenterTabs() {
    const bar = document.getElementById("center-tabs");
    if (!bar) return;
    const type = focus.type;
    bar.querySelectorAll(".center-tab").forEach((tab) => {
      const kind = tab.dataset.center;
      let active = kind === type;
      if (type === "coming-soon" && (kind === "notebook" || kind === "recall")) active = kind === focus.data;
      if (type === "study" && kind === "studies") active = true;
      tab.classList.toggle("active", active);
    });
  }

  // ── CENTER INTERLINEAR BIBLE ───────────────────────────────
  const INTERLINEAR_CACHE = {};
  let ilbRef = null;
  let ilbByVerse = {};

  function interlinearBookChapter() {
    let book = app.book, chapter = app.chapter;
    if (!book && app.books.length) book = app.books[0];
    if (!chapter) chapter = "1";
    return { book, chapter };
  }

  async function loadInterlinearBible() {
    const { book, chapter } = interlinearBookChapter();
    const list = document.getElementById("ilb-list");
    const refEl = document.getElementById("ilb-ref");
    const status = document.getElementById("ilb-status");
    if (!book || !chapter || !app.bible) return;
    app.book = book; app.chapter = String(chapter);
    ilbRef = { book, chapter };
    if (refEl) refEl.textContent = `${book} ${chapter}`;
    const verses = app.bible[book]?.[chapter];
    if (!verses) { if (list) list.innerHTML = '<div class="levi-empty">Not available.</div>'; updateInterlinearNav(); return; }
    const vnums = sortedNumberKeys(verses);
    const last = vnums.length ? Number(vnums[vnums.length - 1]) : 1;
    const cacheKey = `${book} ${chapter}`;
    if (status) status.textContent = "loading…";
    let data = INTERLINEAR_CACHE[cacheKey];
    if (!data) {
      try {
        const res = await apiFetch(`/api/interlinear?book=${encodeURIComponent(book)}&chapter=${chapter}&last=${last}`);
        if (res.ok) { data = await res.json(); INTERLINEAR_CACHE[cacheKey] = data; }
        else data = { verses: [] };
      } catch { data = { verses: [] }; }
    }
    if (status) status.textContent = "";
    renderInterlinearBible(book, chapter, data?.verses || []);
    updateInterlinearNav();
  }

  function renderInterlinearBible(book, chapter, leviVerses) {
    const list = document.getElementById("ilb-list");
    if (!list || !app.bible) return;
    const verses = app.bible[book][chapter];
    const byVerse = {};
    (leviVerses || []).forEach((v) => { byVerse[v.verse] = v; });
    ilbByVerse = byVerse;
    let h = "";
    sortedNumberKeys(verses).forEach((vn) => {
      const kjv = verses[vn] || "";
      const lv = byVerse[vn];
      const words = lv?.words || [];
      h += `<div class="ilb-verse" data-verse="${esc(String(vn))}">`;
      h += `<div class="ilb-meta"><span class="ilb-vnum">${esc(String(vn))}</span><span class="ilb-kjv" dir="ltr">${esc(kjv)}</span><button type="button" class="ilb-ask" data-ask-verse="${vn}">Ask Levi</button></div>`;
      if (words.length) {
        // Flow direction comes from the master config (CSS), not the language:
        // English readers default to left-to-right in both panes.
        h += `<div class="ilb-words">`;
        words.forEach((w, wi) => {
          const sn = w.strongs || "", gl = w.gloss || "", xl = w.translit || "", sf = w.surface || "";
          h += `<div class="ilb-word" role="button" tabindex="0" data-verse="${vn}" data-word="${wi}" title="${esc(gl || sn)}">` +
               `<span class="ilb-surface">${esc(sf)}</span>` +
               (xl ? `<span class="ilb-translit">${esc(xl)}</span>` : "") +
               (gl ? `<span class="ilb-gloss">${esc(gl)}</span>` : "") +
               (sn ? `<span class="ilb-strongs">${esc(sn)}</span>` : "") +
               `</div>`;
        });
        h += `</div><div class="ilb-word-detail" id="ilb-detail-${vn}" hidden></div>`;
      }
      h += `</div>`;
    });
    list.innerHTML = h;
    list.querySelectorAll(".ilb-word").forEach((btn) => {
      btn.addEventListener("click", () => {
        const sel = window.getSelection();
        if (sel && !sel.isCollapsed && sel.toString().trim()) return; // selecting, not opening
        toggleInterlinearWord(btn, byVerse);
      });
      btn.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleInterlinearWord(btn, byVerse); }
      });
    });
    list.querySelectorAll("[data-ask-verse]").forEach((b) => {
      b.addEventListener("click", () => askIlbVerse(b.dataset.askVerse));
    });
    applyIlbHighlights();
  }

  function toggleInterlinearWord(btn, byVerse) {
    const vn = btn.dataset.verse, wi = Number(btn.dataset.word);
    const word = byVerse[vn]?.words?.[wi];
    const detail = document.getElementById(`ilb-detail-${vn}`);
    if (!detail) return;
    const wasOpen = !detail.hidden && detail.dataset.active === String(wi);
    document.querySelectorAll(".ilb-word-detail").forEach((d) => { d.hidden = true; d.dataset.active = ""; });
    document.querySelectorAll(".ilb-word.active").forEach((e) => e.classList.remove("active"));
    if (wasOpen) { detail.hidden = true; return; }
    if (!word) return;
    btn.classList.add("active");
    detail.dataset.active = String(wi);
    const sn = word.strongs || "", sf = word.surface || "", xl = word.translit || "", gl = word.gloss || "", dft = word.def || "", dom = (word.domains || []).join(", ");
    let html = `<div class="ilb-wd-head"><span class="ilb-wd-surface">${esc(sf)}</span>` +
      (xl ? `<span class="ilb-wd-translit">${esc(xl)}</span>` : "") +
      (sn ? `<span class="ilb-wd-strongs">${esc(sn)}</span>` : "") + `</div>`;
    if (gl) html += `<div class="ilb-wd-gloss">${esc(gl)}</div>`;
    if (dft) html += `<div class="ilb-wd-def lex-outline">${lexiconHtml(cleanDef(dft))}</div>`;
    if (dom) html += `<div class="ilb-wd-domains">${esc(dom)}</div>`;
    html += `<div class="ilb-wd-actions"><button type="button" class="ilb-wd-ask" data-ask-word-verse="${vn}" data-ask-word="${wi}">Ask Levi about this word</button></div>`;
    detail.innerHTML = html;
    detail.hidden = false;
    detail.querySelector(".ilb-wd-ask")?.addEventListener("click", () => askIlbWord(vn, wi));
  }

  function moveInterlinearChapter(dir) {
    const t = getAdjacentChapter(dir);
    if (!t) return;
    app.book = t.book; app.chapter = String(t.chapter);
    openReaderChapter(t.chapter);   // keep the scripture reader in sync
    loadInterlinearBible();
  }

  function updateInterlinearNav() {
    const p = document.getElementById("ilb-prev"), n = document.getElementById("ilb-next");
    if (!p || !n) return;
    p.disabled = !getAdjacentChapter(-1); n.disabled = !getAdjacentChapter(1);
  }

  function askIlbVerse(vn) {
    const book = ilbRef?.book, chapter = ilbRef?.chapter;
    if (!book || !chapter || !app.bible[book]?.[chapter]?.[vn]) return;
    const ref = `${book} ${chapter}:${vn}`, text = app.bible[book][chapter][vn];
    askLeviStream({ endpoint: "/verse", payload: { ref, text, mode: app.leviMode }, title: ref, sub: text.slice(0, 110) });
  }

  function askIlbWord(vn, wi) {
    const w = ilbByVerse[vn]?.words?.[wi];
    if (!w) return;
    const ref = ilbRef ? `${ilbRef.book} ${ilbRef.chapter}:${vn}` : "";
    askLeviStream({
      endpoint: "/word",
      payload: { surface: w.surface, translit: w.translit, strongs: w.strongs, gloss: w.gloss, definition: w.def, morph: w.morph, domains: w.domains || [], ref, mode: app.leviMode },
      title: `${w.surface || w.strongs} · ${ref}`,
      sub: `${w.gloss || ""}${w.strongs ? " — " + w.strongs : ""}`,
    });
  }

  async function askLeviStream({ endpoint, payload, title, sub }) {
    if (!app.online) { toast("Levi offline."); return; }
    const answer = document.getElementById("ilb-answer");
    const titleEl = document.getElementById("ilb-answer-title");
    const subtitleEl = document.getElementById("ilb-answer-subtitle");
    const status = document.getElementById("ilb-answer-status");
    const body = document.getElementById("ilb-answer-body");
    if (!answer || !body) return;
    answer.classList.remove("hidden");
    if (titleEl) titleEl.textContent = title || "Levi";
    if (subtitleEl) subtitleEl.textContent = sub || "";
    if (status) status.textContent = "Levi is studying…";
    body.innerHTML = "";
    try {
      const res = await relayFetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      if (res.status === 503) { app.online = false; if (status) status.textContent = "Levi offline."; toast("Levi offline."); return; }
      if (!res.ok) { const e = await res.json().catch(() => ({})); if (status) status.textContent = e.error || `failed (${res.status})`; return; }
      if (status) status.textContent = "";
      const reader = res.body.getReader(); const dec = new TextDecoder(); let md = "";
      for (;;) { const { done, value } = await reader.read(); if (done) break; md += dec.decode(value, { stream: true }); body.innerHTML = renderMarkdownWithStudyCards(md); }
      hydrateStudyCards(body);
    } catch { if (status) status.textContent = "connection failed"; }
  }

  function closeIlbAnswer() {
    const answer = document.getElementById("ilb-answer");
    if (answer) answer.classList.add("hidden");
  }

  function bindInterlinear() {
    document.getElementById("ilb-prev")?.addEventListener("click", () => moveInterlinearChapter(-1));
    document.getElementById("ilb-next")?.addEventListener("click", () => moveInterlinearChapter(1));
    document.getElementById("ilb-answer-close")?.addEventListener("click", closeIlbAnswer);
  }

  // ── STUDIES GRAPH (center Studies tab — studies as light blobs, shared
  //    verses as threads, obsidian-graph style) ─────────────────────────
  const STUDY_CONTENT_CACHE = {};
  const STUDY_REF_CACHE_LS = "ritual.studyRefs.v1";   // per-study verse refs, persisted
  const studiesGraph = { nodes: [], edges: [], sig: "", hover: null, time: 0, raf: null, drag: null, view: { scale: 0, ox: 0, oy: 0, w: 0, h: 0 } };

  function truncateGraph(s, n) { s = s || ""; return s.length > n ? s.slice(0, n) + "…" : s; }

  function extractVerseRefs(md) {
    if (!app.books.length || !md) return [];
    const books = [...app.books].sort((a, b) => b.length - a.length).map((b) => b.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    const pat = new RegExp(`\\b(${books.join("|")})\\s+(\\d{1,3}):(\\d{1,3})`, "gi");
    const refs = new Set(); let m;
    while ((m = pat.exec(md)) !== null) { refs.add(`${m[1].toLowerCase()} ${m[2]}:${m[3]}`); if (refs.size >= 400) break; }
    return [...refs];
  }

  function loadStudyRefsCache() {
    try {
      const d = JSON.parse(localStorage.getItem(STUDY_REF_CACHE_LS) || "null");
      return (d && typeof d === "object") ? d : {};
    } catch { return {}; }
  }

  function buildStudiesGraph(sig, items) {
    const nodes = items.map((d) => ({ id: d.meta.id, meta: d.meta, refs: d.refs, x: 0, y: 0, vx: 0, vy: 0, r: 0, sx: 0, sy: 0 }));
    const byRef = {};
    nodes.forEach((n) => n.refs.forEach((r) => { (byRef[r] = byRef[r] || []).push(n); }));
    const edgeW = new Map();
    for (const r in byRef) {
      const arr = byRef[r];
      for (let i = 0; i < arr.length; i++) for (let j = i + 1; j < arr.length; j++) {
        const a = arr[i], b = arr[j], k = a.id < b.id ? a.id + "|" + b.id : b.id + "|" + a.id;
        edgeW.set(k, (edgeW.get(k) || 0) + 1);
      }
    }
    const byId = {}; nodes.forEach((n) => { byId[n.id] = n; });
    const edges = [...edgeW.entries()].map(([k, w]) => { const [a, b] = k.split("|"); return { a: byId[a], b: byId[b], w }; });
    nodes.forEach((n) => { n.links = 0; });
    edges.forEach((e) => { e.a.links += 1; e.b.links += 1; });
    nodes.forEach((n) => { n.ps = 0.02 + Math.random() * 0.03; n.ph = Math.random() * Math.PI * 2; });
    studiesGraph.nodes = nodes; studiesGraph.edges = edges; studiesGraph.sig = sig; studiesGraph.hover = null;
    studiesGraph.view.scale = 0; // force a fresh fit
    prelayoutStudiesGraph();
  }

  async function openStudiesGraph() {
    const canvas = document.getElementById("studies-canvas"); if (!canvas) return;
    // studies.list loads at init; only re-fetch when we don't have it yet, so
    // re-opening the tab never waits on the network.
    if (!(studies.list && studies.list.length)) await loadStudies();
    const metas = studies.list || [];
    const sig = metas.map((s) => s.id).join("|");
    // Same session, same list: straight to the cached in-memory graph.
    if (sig === studiesGraph.sig && studiesGraph.nodes.length) { startStudiesAnimation(); return; }
    // …otherwise refetch ONLY the studies whose verse refs aren't already
    // cached (in memory or persisted), then rebuild + persist for next time.
    const refCache = loadStudyRefsCache();
    const missing = metas.filter((m) => STUDY_CONTENT_CACHE[m.id] == null && !refCache[m.id]);
    if (missing.length) {
      await Promise.all(missing.map(async (s) => {
        try { const r = await apiFetch(`/api/study/${s.id}`); STUDY_CONTENT_CACHE[s.id] = r.ok ? await r.text() : ""; } catch { STUDY_CONTENT_CACHE[s.id] = ""; }
      }));
    }
    const refsById = {};
    metas.forEach((m) => {
      refsById[m.id] = refCache[m.id]
        ? { meta: m, refs: refCache[m.id].refs || [] }
        : { meta: m, refs: extractVerseRefs(STUDY_CONTENT_CACHE[m.id] || "") };
    });
    try { localStorage.setItem(STUDY_REF_CACHE_LS, JSON.stringify(refsById)); } catch {}
    buildStudiesGraph(sig, Object.values(refsById));
    updateStudiesGraphMeta();
    startStudiesAnimation();
  }

  function prelayoutStudiesGraph() {
    // Settle with the SAME constants the live loop runs, so the graph starts
    // at its animation equilibrium and nothing lurches when the loop takes over.
    const { nodes, edges } = studiesGraph;
    const n = nodes.length; if (!n) return;
    nodes.forEach((nd, i) => {
      const a = (i / n) * Math.PI * 2;
      nd.x = Math.cos(a) * 130 + (Math.random() - 0.5) * 24;
      nd.y = Math.sin(a) * 130 + (Math.random() - 0.5) * 24;
      nd.vx = 0; nd.vy = 0;
    });
    for (let it = 0; it < 800; it++) {
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        let dx = nodes[i].x - nodes[j].x, dy = nodes[i].y - nodes[j].y;
        let d2 = dx * dx + dy * dy; if (d2 < 0.01) { dx = Math.random() - 0.5; dy = Math.random() - 0.5; d2 = dx * dx + dy * dy; }
        const d = Math.sqrt(d2), f = 660 / d2, fx = (dx / d) * f, fy = (dy / d) * f;
        nodes[i].vx += fx; nodes[i].vy += fy; nodes[j].vx -= fx; nodes[j].vy -= fy;
      }
      for (const e of edges) {
        const dx = e.b.x - e.a.x, dy = e.b.y - e.a.y, d = Math.sqrt(dx * dx + dy * dy) || 1;
        const f = (d - 120) * 0.004 * e.w, fx = (dx / d) * f, fy = (dy / d) * f;
        e.a.vx += fx; e.a.vy += fy; e.b.vx -= fx; e.b.vy -= fy;
      }
      for (const nd of nodes) {
        nd.vx = (nd.vx - nd.x * 0.006) * 0.92;
        nd.vy = (nd.vy - nd.y * 0.006) * 0.92;
        nd.x += nd.vx; nd.y += nd.vy;
      }
    }
  }

  function tickStudiesGraph() {
    const { nodes, edges } = studiesGraph;
    const n = nodes.length; if (!n) return;
    studiesGraph.time += 1;
    const repX = new Array(n).fill(0), repY = new Array(n).fill(0);
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      let dx = nodes[i].x - nodes[j].x, dy = nodes[i].y - nodes[j].y;
      let d2 = dx * dx + dy * dy; if (d2 < 0.01) { dx = Math.random() - 0.5; dy = Math.random() - 0.5; d2 = dx * dx + dy * dy; }
      const d = Math.sqrt(d2), f = 660 / d2, fx = (dx / d) * f, fy = (dy / d) * f;
      repX[i] += fx; repY[i] += fy; repX[j] -= fx; repY[j] -= fy;
    }
    for (const e of edges) {
      const dx = e.b.x - e.a.x, dy = e.b.y - e.a.y, d = Math.sqrt(dx * dx + dy * dy) || 1;
      const f = (d - 120) * 0.004 * e.w, fx = (dx / d) * f, fy = (dy / d) * f;
      e.a.vx += fx; e.a.vy += fy; e.b.vx -= fx; e.b.vy -= fy;
    }
    for (let i = 0; i < n; i++) {
      const nd = nodes[i];
      if (studiesGraph.drag === nd) { nd.vx = 0; nd.vy = 0; continue; }
      // Unattached embers: the ONLY difference is the close-range repulsion
      // kick gets capped so they can't slingshot through the cluster. The
      // centering, drift, and damping below are identical for every node.
      const rm = Math.hypot(repX[i], repY[i]);
      if (nd.links === 0 && rm > 0.9) { nd.vx += repX[i] * (0.9 / rm); nd.vy += repY[i] * (0.9 / rm); }
      else { nd.vx += repX[i]; nd.vy += repY[i]; }
      nd.vx += (Math.random() - 0.5) * 0.06;
      nd.vy += (Math.random() - 0.5) * 0.06;
      nd.vx = (nd.vx - nd.x * 0.006) * 0.92;
      nd.vy = (nd.vy - nd.y * 0.006) * 0.92;
      nd.x += nd.vx; nd.y += nd.vy;
    }
  }

  function startStudiesAnimation() {
    if (studiesGraph.raf) return;
    const loop = () => {
      tickStudiesGraph();
      renderStudiesGraph();
      if (focus.type === "studies") { studiesGraph.raf = requestAnimationFrame(loop); }
      else { studiesGraph.raf = null; hideStudiesTip(); }
    };
    studiesGraph.raf = requestAnimationFrame(loop);
  }

  function studiesTipHtml(n) {
    const t = document.getElementById("studies-tip-title"), m = document.getElementById("studies-tip-meta");
    if (t) t.textContent = n.meta.title || n.meta.id;
    if (m) {
      const parts = [];
      if (n.meta.date) parts.push("Written " + n.meta.date);
      parts.push(n.refs.length + " verses");
      if (n.meta.query) parts.push(n.meta.query);
      m.textContent = parts.join(" · ");
    }
  }

  function positionStudiesTip(n) {
    const tip = document.getElementById("studies-tip"); if (!tip) return;
    const body = tip.parentElement; if (!body) return;
    tip.classList.remove("hidden");
    const bw = body.clientWidth, bh = body.clientHeight;
    let x = n.sx, y = n.sy - n.cr * 1.7 - tip.offsetHeight - 12;
    if (y < 8) y = n.sy + n.cr * 1.7 + 12;
    const halfW = tip.offsetWidth / 2;
    if (x - halfW < 8) x = 8 + halfW;
    if (x + halfW > bw - 8) x = bw - 8 - halfW;
    tip.style.left = x + "px";
    tip.style.top = y + "px";
    tip.style.transform = "translateX(-50%)";
  }

  function hideStudiesTip() {
    const tip = document.getElementById("studies-tip");
    if (tip) tip.classList.add("hidden");
  }

  function sizeStudiesCanvas() {
    const canvas = document.getElementById("studies-canvas"); if (!canvas) return null;
    const wrap = canvas.parentElement; if (!wrap) return null;
    const dpr = window.devicePixelRatio || 1;
    const w = wrap.clientWidth, h = wrap.clientHeight;
    canvas.width = Math.max(1, Math.floor(w * dpr));
    canvas.height = Math.max(1, Math.floor(h * dpr));
    canvas.style.width = w + "px"; canvas.style.height = h + "px";
    return { w, h, dpr };
  }

  function renderStudiesGraph() {
    const canvas = document.getElementById("studies-canvas"); if (!canvas) return;
    const sz = sizeStudiesCanvas(); if (!sz || !sz.w || !sz.h) return;
    const ctx = canvas.getContext("2d");
    ctx.setTransform(sz.dpr, 0, 0, sz.dpr, 0, 0);
    ctx.clearRect(0, 0, sz.w, sz.h);
    const { nodes, edges } = studiesGraph;
    const empty = document.getElementById("studies-graph-empty");
    if (empty) empty.classList.toggle("hidden", nodes.length > 0);
    if (!nodes.length) { hideStudiesTip(); updateStudiesGraphMeta(); return; }
    // fit once per canvas size so embers drift inside a stable frame (no zoom jitter)
    const v = studiesGraph.view;
    if (!v.scale || v.w !== sz.w || v.h !== sz.h) {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      nodes.forEach((n) => { minX = Math.min(minX, n.x); minY = Math.min(minY, n.y); maxX = Math.max(maxX, n.x); maxY = Math.max(maxY, n.y); });
      const pad = 100;
      const spanX = maxX - minX, spanY = maxY - minY;
      // Zoom cap: a handful of studies stays a cozy centered cluster instead
      // of being stretched to the screen edges. Centering uses the ACTUAL
      // bounds so the cluster sits truly centered, never biased up-left.
      const maxScale = Math.min((sz.w - pad * 2) / 560, (sz.h - pad * 2) / 420);
      v.scale = Math.min((sz.w - pad * 2) / Math.max(spanX, 1), (sz.h - pad * 2) / Math.max(spanY, 1), maxScale);
      v.ox = (sz.w - spanX * v.scale) / 2 - minX * v.scale;
      v.oy = (sz.h - spanY * v.scale) / 2 - minY * v.scale;
      v.w = sz.w; v.h = sz.h;
    }
    nodes.forEach((n) => { n.sx = n.x * v.scale + v.ox; n.sy = n.y * v.scale + v.oy; n.cr = 7 + Math.min(n.refs.length, 28) * 0.32; });
    // faint shared-verse threads
    for (const e of edges) {
      const a = e.a, b = e.b;
      ctx.strokeStyle = `rgba(150, 170, 210, ${Math.min(0.06 + e.w * 0.03, 0.3).toFixed(3)})`;
      ctx.lineWidth = Math.min(0.4 + e.w * 0.25, 1.4);
      ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
    }
    // floating embers — subtle pulse, restrained glow, no labels (hover card instead)
    const t = studiesGraph.time;
    for (const n of nodes) {
      const pulse = 1 + 0.08 * Math.sin(t * n.ps + n.ph);
      const cr = n.cr * pulse;
      const hover = n === studiesGraph.hover;
      const haloR = cr * (hover ? 2.1 : 1.6);
      const g = ctx.createRadialGradient(n.sx, n.sy, 0, n.sx, n.sy, haloR);
      g.addColorStop(0, "rgba(255, 236, 196, 0.85)");
      g.addColorStop(0.4, "rgba(255, 176, 82, 0.32)");
      g.addColorStop(1, "rgba(255, 160, 70, 0)");
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(n.sx, n.sy, haloR, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = hover ? "rgba(255, 246, 224, 0.98)" : "rgba(255, 228, 188, 0.9)";
      ctx.beginPath(); ctx.arc(n.sx, n.sy, cr * 0.42, 0, Math.PI * 2); ctx.fill();
    }
    if (studiesGraph.hover) positionStudiesTip(studiesGraph.hover);
  }

  function updateStudiesGraphMeta() {
    const el = document.getElementById("studies-graph-meta"); if (!el) return;
    const n = studiesGraph.nodes.length, e = studiesGraph.edges.length;
    const refs = new Set(); studiesGraph.nodes.forEach((nd) => nd.refs.forEach((r) => refs.add(r)));
    el.textContent = n ? `${n} studies · ${e} threads · ${refs.size} verses` : "";
  }

  function studiesGraphPick(px, py) {
    for (const n of studiesGraph.nodes) {
      const dx = px - n.sx, dy = py - n.sy;
      const rr = Math.max(n.cr * 2.2, 14);
      if (dx * dx + dy * dy <= rr * rr) return n;
    }
    return null;
  }

  function bindStudiesGraph() {
    const canvas = document.getElementById("studies-canvas"); if (!canvas) return;
    canvas.addEventListener("pointermove", (e) => {
      const rect = canvas.getBoundingClientRect();
      const px = e.clientX - rect.left, py = e.clientY - rect.top;
      if (studiesGraph.drag) {
        const { scale, ox, oy } = studiesGraph.view;
        studiesGraph.drag.x = (px - ox) / scale;
        studiesGraph.drag.y = (py - oy) / scale;
        if (Math.hypot(px - studiesGraph.drag._sx, py - studiesGraph.drag._sy) > 4) studiesGraph.drag.moved = true;
        return;
      }
      const n = studiesGraphPick(px, py);
      if (n !== studiesGraph.hover) {
        studiesGraph.hover = n;
        canvas.style.cursor = n ? "grab" : "default";
        if (n) studiesTipHtml(n); else hideStudiesTip();
      }
    });
    canvas.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      const rect = canvas.getBoundingClientRect();
      const n = studiesGraphPick(e.clientX - rect.left, e.clientY - rect.top);
      if (!n) return;
      n.moved = false;
      n._sx = e.clientX - rect.left; n._sy = e.clientY - rect.top;
      studiesGraph.drag = n;
      canvas.style.cursor = "grabbing";
      try { canvas.setPointerCapture(e.pointerId); } catch {}
    });
    canvas.addEventListener("pointerup", () => {
      const d = studiesGraph.drag;
      studiesGraph.drag = null;
      canvas.style.cursor = "grab";
      if (d && !d.moved) openStudy(d.meta);
    });
    canvas.addEventListener("mouseleave", () => { studiesGraph.hover = null; hideStudiesTip(); });
    window.addEventListener("resize", () => { if (focus.type === "studies") renderStudiesGraph(); });
  }

  // ── FEEDBACK ────────────────────────────────────────────────
  function bindFeedback() {
    const btn = document.getElementById("feedback-button");
    const modal = document.getElementById("feedback-modal");
    const close = document.getElementById("feedback-close");
    const send = document.getElementById("feedback-send");
    if (btn && modal) {
      btn.addEventListener("click", () => { modal.classList.remove("hidden"); document.getElementById("feedback-message")?.focus(); });
      close?.addEventListener("click", () => modal.classList.add("hidden"));
      modal.addEventListener("click", (e) => { if (e.target === modal) modal.classList.add("hidden"); });
    }
    send?.addEventListener("click", submitFeedback);
  }

  async function submitFeedback() {
    const message = document.getElementById("feedback-message")?.value?.trim();
    const email = document.getElementById("feedback-email")?.value?.trim();
    const status = document.getElementById("feedback-status");
    const send = document.getElementById("feedback-send");
    if (!message) { if (status) { status.textContent = "Write something first."; status.className = "feedback-status error"; } return; }
    if (send) send.disabled = true;
    if (status) { status.textContent = "Sending…"; status.className = "feedback-status"; }
    try {
      const res = await apiFetch("/api/feedback", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message, email, kind: "feedback" }) });
      if (!res.ok) { const e = await res.json().catch(() => ({})); throw new Error(e.error || "Failed"); }
      if (status) { status.textContent = "Received — thank you."; status.className = "feedback-status ok"; }
      document.getElementById("feedback-message").value = "";
      document.getElementById("feedback-email").value = "";
      setTimeout(() => document.getElementById("feedback-modal")?.classList.add("hidden"), 900);
    } catch (e) {
      if (status) { status.textContent = e.message || "Could not send."; status.className = "feedback-status error"; }
    } finally { if (send) send.disabled = false; }
  }

  const ALIASES = {
    "genesis":"Genesis","gen":"Genesis","ge":"Genesis","gn":"Genesis",
    "exodus":"Exodus","ex":"Exodus","exod":"Exodus",
    "leviticus":"Leviticus","lev":"Leviticus","le":"Leviticus",
    "numbers":"Numbers","num":"Numbers","nu":"Numbers","nm":"Numbers",
    "deuteronomy":"Deuteronomy","deut":"Deuteronomy","de":"Deuteronomy","dt":"Deuteronomy",
    "joshua":"Joshua","josh":"Joshua","jos":"Joshua",
    "judges":"Judges","judg":"Judges","jdg":"Judges",
    "ruth":"Ruth","ru":"Ruth","rth":"Ruth",
    "1 samuel":"1 Samuel","1samuel":"1 Samuel","1sam":"1 Samuel","1sa":"1 Samuel",
    "2 samuel":"2 Samuel","2samuel":"2 Samuel","2sam":"2 Samuel","2sa":"2 Samuel",
    "1 kings":"1 Kings","1kings":"1 Kings","1ki":"1 Kings","1kgs":"1 Kings",
    "2 kings":"2 Kings","2kings":"2 Kings","2ki":"2 Kings","2kgs":"2 Kings",
    "1 chronicles":"1 Chronicles","1chronicles":"1 Chronicles","1chr":"1 Chronicles","1ch":"1 Chronicles",
    "2 chronicles":"2 Chronicles","2chronicles":"2 Chronicles","2chr":"2 Chronicles","2ch":"2 Chronicles",
    "ezra":"Ezra","ezr":"Ezra",
    "nehemiah":"Nehemiah","neh":"Nehemiah","ne":"Nehemiah",
    "esther":"Esther","est":"Esther","es":"Esther",
    "job":"Job","jb":"Job",
    "psalms":"Psalms","psalm":"Psalms","ps":"Psalms","psa":"Psalms",
    "proverbs":"Proverbs","prov":"Proverbs","pro":"Proverbs","pr":"Proverbs",
    "ecclesiastes":"Ecclesiastes","ecc":"Ecclesiastes","eccl":"Ecclesiastes",
    "song of solomon":"Song of Solomon","song":"Song of Solomon","sos":"Song of Solomon","ss":"Song of Solomon",
    "isaiah":"Isaiah","isa":"Isaiah",
    "jeremiah":"Jeremiah","jer":"Jeremiah",
    "lamentations":"Lamentations","lam":"Lamentations","la":"Lamentations",
    "ezekiel":"Ezekiel","ezek":"Ezekiel","eze":"Ezekiel",
    "daniel":"Daniel","dan":"Daniel","da":"Daniel",
    "hosea":"Hosea","hos":"Hosea",
    "joel":"Joel","joe":"Joel","jl":"Joel",
    "amos":"Amos","am":"Amos",
    "obadiah":"Obadiah","obad":"Obadiah","ob":"Obadiah",
    "jonah":"Jonah","jon":"Jonah",
    "micah":"Micah","mic":"Micah",
    "nahum":"Nahum","nah":"Nahum","na":"Nahum",
    "habakkuk":"Habakkuk","hab":"Habakkuk",
    "zephaniah":"Zephaniah","zeph":"Zephaniah","zep":"Zephaniah",
    "haggai":"Haggai","hag":"Haggai",
    "zechariah":"Zechariah","zech":"Zechariah","zec":"Zechariah",
    "malachi":"Malachi","mal":"Malachi",
    "matthew":"Matthew","matt":"Matthew","mat":"Matthew","mt":"Matthew",
    "mark":"Mark","mk":"Mark","mr":"Mark",
    "luke":"Luke","lk":"Luke","lu":"Luke",
    "john":"John","jn":"John","joh":"John",
    "acts":"Acts","act":"Acts","ac":"Acts",
    "romans":"Romans","rom":"Romans","ro":"Romans",
    "1 corinthians":"1 Corinthians","1corinthians":"1 Corinthians","1cor":"1 Corinthians","1co":"1 Corinthians",
    "2 corinthians":"2 Corinthians","2corinthians":"2 Corinthians","2cor":"2 Corinthians","2co":"2 Corinthians",
    "galatians":"Galatians","gal":"Galatians","ga":"Galatians",
    "ephesians":"Ephesians","eph":"Ephesians",
    "philippians":"Philippians","phil":"Philippians","php":"Philippians",
    "colossians":"Colossians","col":"Colossians",
    "1 thessalonians":"1 Thessalonians","1thessalonians":"1 Thessalonians","1thess":"1 Thessalonians","1th":"1 Thessalonians",
    "2 thessalonians":"2 Thessalonians","2thessalonians":"2 Thessalonians","2thess":"2 Thessalonians","2th":"2 Thessalonians",
    "1 timothy":"1 Timothy","1timothy":"1 Timothy","1tim":"1 Timothy","1ti":"1 Timothy",
    "2 timothy":"2 Timothy","2timothy":"2 Timothy","2tim":"2 Timothy","2ti":"2 Timothy",
    "titus":"Titus","tit":"Titus",
    "philemon":"Philemon","phm":"Philemon","philem":"Philemon",
    "hebrews":"Hebrews","heb":"Hebrews",
    "james":"James","jas":"James","jm":"James",
    "1 peter":"1 Peter","1peter":"1 Peter","1pet":"1 Peter","1pe":"1 Peter",
    "2 peter":"2 Peter","2peter":"2 Peter","2pet":"2 Peter","2pe":"2 Peter",
    "1 john":"1 John","1john":"1 John","1jn":"1 John",
    "2 john":"2 John","2john":"2 John","2jn":"2 John",
    "3 john":"3 John","3john":"3 John","3jn":"3 John",
    "jude":"Jude","jud":"Jude",
    "revelation":"Revelation","rev":"Revelation","re":"Revelation",
  };

  // ── INIT ────────────────────────────────────────────────────
  // "Look at the brain" — one click clears the room for the 3D brain,
  // another click (the hint changes) brings the normal view back.
  document.addEventListener("DOMContentLoaded", () => {
    const btn = document.getElementById("brain-gaze");
    if (!btn) return;
    btn.addEventListener("click", () => {
      const on = document.body.classList.toggle("gaze");
      btn.textContent = on ? "Back to normal" : "Look at the brain";
    });
  });
  document.addEventListener("DOMContentLoaded", () => { try { init(); } catch(e) { document.body.innerHTML = `<pre style="color:red;padding:20px;white-space:pre-wrap">${e.stack}</pre>`; console.error(e); } });
  // (first-gesture hooks go here when audio/viz features return)
  const isProducer = !API_BASE;

  function init() {
    clearOldRitualCaches();
    document.body.classList.toggle("video-bg", useVideoBg);
    document.body.classList.toggle("shader-bg", !useVideoBg);
    if (useVideoBg) startVideoBackground();
    else if (isProducer) { startWebGL(); startBgProducer(); }
    else startBgConsumer();
    renderReaderShell();
    bindPanelTabs();
    bindPanelToggle();
    bindFocusBack();
    bindFocusMoveButtons();
    bindLeviChat();
    bindEnrichToggle();
    bindHighlightBar();
    // Selection tracking must exist before the reader chapter is opened:
    // interlinear highlighting works even when the reader never renders.
    if (!readerDocEventsBound) {
      document.addEventListener("pointermove", onReaderMouseMove);
      document.addEventListener("pointerup", onReaderMouseUp);
      readerDocEventsBound = true;
    }
    bindCenterTabs();
    bindInterlinear();
    bindStudiesGraph();
    bindFeedback();
    renderUsage();
    bindNotebookEditor();
    bindRecallSubtabs();
    bindRecallCardForm();
    bindRecall();
    bindSettings();
    checkStatus();
    loadStudies();
    loadStudyStores();
    bindQueryBar();
    bindStudyNotes();
    renderPanelReader();
    app.bible = window.RITUAL_KJV || fetch("kjv.json").then((r) => r.json());
    if (app.bible instanceof Promise) {
      app.bible.then((b) => { app.bible = b; app.books = Object.keys(b); showBooks(); renderPanelReaderBooks(); }).catch(() => {});
    } else {
      app.books = Object.keys(app.bible);
      showBooks();
      renderPanelReaderBooks();
    }
    registerServiceWorker();
    // Set initial focus
    focus.setFocus("scripture");
  }

  function clearOldRitualCaches() {
    if (!("caches" in window)) return;
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("ritual-web-") && k !== "ritual-web-v12").map((k) => caches.delete(k)))).catch(() => {});
  }

  // ── API HELPERS ─────────────────────────────────────────────
  function normalizeApiBases(v) {
    if (Array.isArray(v)) return v.map(normalizeApiBase).filter(Boolean);
    return String(v || "").split(",").map(normalizeApiBase).filter(Boolean);
  }
  function normalizeApiBase(v) { return String(v || "").trim().replace(/\/+$/, ""); }
  function unique(items) { return [...new Set(items)]; }
  function apiUrl(path, base) { return `${base || API_BASE}${path}`; }

  async function apiFetch(path, options) {
    const candidates = unique([API_BASE, ...apiBaseCandidates]);
    let lastErr = null;
    for (const base of candidates) {
      try {
        const headers = { ...(options?.headers || {}), "X-User-Id": USER_ID };
        if (window.RitualAuth && window.RitualAuth.token()) {
          headers.Authorization = "Bearer " + window.RitualAuth.token();
        }
        const res = await fetch(apiUrl(path, base), { ...options, headers });
        if (res.status === 404 && base !== candidates[candidates.length - 1]) continue;
        if (base !== API_BASE) { API_BASE = base; if (base) localStorage.setItem("ritual.apiBase", base); }
        return res;
      } catch (e) { lastErr = e; }
    }
    throw lastErr || new Error("API unavailable");
  }

  async function apiJson(path, opts = {}) {
    const headers = { ...(opts.headers || {}) };
    if (opts.body && !headers["Content-Type"]) headers["Content-Type"] = "application/json";
    const res = await apiFetch(path, { ...opts, headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { const e = new Error(data.error || data.message || `Request failed: ${res.status}`); e.status = res.status; e.data = data; throw e; }
    return data;
  }

  // Generation relay fetch — same auth headers, but straight to the relay box
  // (no Vercel 300s wall). Used only for /chat and /study streaming.
  async function relayFetch(path, options) {
    const headers = { ...(options?.headers || {}), "X-User-Id": USER_ID };
    if (window.RitualAuth && window.RitualAuth.token()) {
      headers.Authorization = "Bearer " + window.RitualAuth.token();
    }
    return fetch(`${RELAY_BASE}${path}`, { ...options, headers });
  }

  // ── PANEL TABS ──────────────────────────────────────────────
  function bindPanelTabs() {
    // Each panel's tab bar switches its OWN content — the left and right are
    // the same component, so a tab clicked on the right opens on the right
    // and never routes to the left panel.
    document.querySelectorAll(".panel-tabs").forEach((bar) => {
      bar.querySelectorAll(".panel-tab").forEach((tab) => {
        tab.addEventListener("click", () => {
          const name = tab.dataset.panel;
          bar.querySelectorAll(".panel-tab").forEach((x) => x.classList.remove("active"));
          tab.classList.add("active");
          const panel = bar.parentElement;
          panel.querySelectorAll(":scope > .panel-content").forEach((c) => c.classList.remove("active"));
          const content = panel.querySelector(`:scope > .panel-content[data-panel="${name}"]`);
          if (content) content.classList.add("active");
        });
      });
    });

    // Levi is active (relay pulses) → surface his panel. Only when the right
    // pane is CLOSED (never yank the user) and only after the page's initial
    // event burst settles — otherwise the live relay feed opens it on load.
    const PA_BOOT = Date.now();
    document.addEventListener("ritual-relay-activity", () => {
      if (Date.now() - PA_BOOT < 8000) return;
      const right = document.getElementById("read-right");
      if (!right || !right.classList.contains("hidden")) return;
      right.classList.remove("hidden");
      const bar = right.querySelector(".panel-tabs");
      if (bar) {
        bar.querySelectorAll(".panel-tab").forEach((x) => x.classList.toggle("active", x.dataset.panel === "chat"));
        right.querySelectorAll(":scope > .panel-content").forEach((c) => c.classList.toggle("active", c.dataset.panel === "chat"));
      }
      updateEnrichToggle(); // sync body.enrich-open + pull-tab arrow — the layout state the user saw missing
    });
  }

  // ── PANEL TOGGLE ──────────────────────────────────────────
  function bindPanelToggle() {
    const toggle = document.getElementById("panel-toggle");
    const panel = document.getElementById("left-panel");
    if (!toggle || !panel) return;
    toggle.addEventListener("click", () => {
      const collapsed = panel.classList.toggle("collapsed");
      document.body.classList.toggle("panel-closed", collapsed);
      toggle.textContent = collapsed ? "\u276F" : "\u276E";
    });
  }

  // ── FOCUS BACK BUTTON ─────────────────────────────────────
  function bindFocusBack() {
    const back = document.getElementById("focus-back");
    if (back) back.addEventListener("click", () => focus.clearFocus());
  }

  // ── FOCUS MOVE BUTTONS ────────────────────────────────────
  function bindFocusMoveButtons() {
    // Delegated so side-panel buttons rendered later still work. Only real
    // buttons count — the focus-content containers carry data-focus too.
    document.addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-focus]");
      if (btn?.dataset.focus) focus.setFocus(btn.dataset.focus);
    });
  }

  // ── PANEL READER (compact readers: left + right panels mirror) ──
  function panelReaderNodes() {
    return [
      { grid: "panel-reader-grid", ch: "panel-reader-chapter", search: "panel-reader-search", side: "left" },
      { grid: "rpanel-reader-grid", ch: "rpanel-reader-chapter", search: "rpanel-reader-search", side: "right" },
    ];
  }

  function renderPanelReader() {
    panelReaderNodes().forEach((pr) => {
      const search = document.getElementById(pr.search);
      if (!search) return;
      search.addEventListener("input", () => handlePanelReaderSearch(pr));
      search.addEventListener("keydown", (e) => { if (e.key === "Enter") handlePanelReaderEnter(pr); });
    });
  }

  function renderPanelReaderBooks() {
    panelReaderNodes().forEach((pr) => {
      const grid = document.getElementById(pr.grid);
      if (!grid || !app.bible) return;
      renderBookGrid(grid, app.books, selectPanelBook);
    });
  }

  function selectPanelBook(book) {
    app.book = book; app.chapter = null;
    panelReaderNodes().forEach((pr) => {
      const grid = document.getElementById(pr.grid), ch = document.getElementById(pr.ch);
      if (!grid || !ch || !app.bible) return;
      grid.style.display = "";
      grid.innerHTML = "";
      ch.innerHTML = "";
      Object.keys(app.bible[book]).forEach((c) => {
        const t = document.createElement("div");
        t.className = "reader-tile";
        t.textContent = c;
        t.addEventListener("click", () => openPanelChapter(c));
        grid.appendChild(t);
      });
    });
  }

  function openPanelChapter(chapter) {
    app.chapter = String(chapter);
    const chKeys = sortedNumberKeys(app.bible[app.book]);
    const ci = chKeys.indexOf(String(chapter));
    panelReaderNodes().forEach((pr) => {
      const grid = document.getElementById(pr.grid), ch = document.getElementById(pr.ch);
      if (!grid || !ch || !app.bible) return;
      grid.style.display = "none";
      ch.innerHTML = "";
      // Chapter title + nav
      const title = document.createElement("div");
      title.className = "panel-chapter-title";
      title.textContent = `${app.book} ${chapter}`;
      ch.appendChild(title);
      const nav = document.createElement("div");
      nav.className = "panel-chapter-nav";
      const prevBtn = document.createElement("button");
      prevBtn.className = "panel-chapter-nav-btn";
      prevBtn.textContent = "\u2190";
      const nextBtn = document.createElement("button");
      nextBtn.className = "panel-chapter-nav-btn";
      nextBtn.textContent = "\u2192";
      prevBtn.disabled = ci <= 0;
      nextBtn.disabled = ci >= chKeys.length - 1;
      prevBtn.addEventListener("click", () => { if (ci > 0) openPanelChapter(chKeys[ci - 1]); });
      nextBtn.addEventListener("click", () => { if (ci < chKeys.length - 1) openPanelChapter(chKeys[ci + 1]); });
      nav.appendChild(prevBtn);
      nav.appendChild(nextBtn);
      ch.appendChild(nav);
      // Verses
      const verses = app.bible[app.book][chapter];
      Object.keys(verses).forEach((v) => {
        const r = document.createElement("div");
        r.className = "verse-row";
        r.dataset.verse = v;
        r.innerHTML = `<span class="verse-num">${v}</span><span class="verse-body">${esc(verses[v])}</span>`;
        r.addEventListener("click", (e) => {
          if (e.ctrlKey || e.metaKey) {
            copyVerses(parseInt(v), parseInt(v));
            return;
          }
          ch.querySelectorAll(".verse-row").forEach((row) => row.classList.remove("selected"));
          r.classList.add("selected");
          // Verse tapped in a side pane's scripture: keep that pane reading
          // and open the enrichment in the OPPOSITE pane.
          openEnrichment(app.book, chapter, v, pr.side === "left" ? "right" : "left");
        });
        ch.appendChild(r);
      });
      const sEl = document.getElementById(pr.search);
      if (sEl) sEl.value = `${app.book} ${chapter}`;
    });
  }

  function handlePanelReaderSearch(pr) {
    const input = document.getElementById(pr.search);
    const grid = document.getElementById(pr.grid), ch = document.getElementById(pr.ch);
    if (!input || !grid || !app.bible) return;
    const raw = input.value.trim();
    const p = parseRef(raw);
    const q = raw.toLowerCase();
    grid.style.display = ""; ch.innerHTML = "";
    if (p.book) { renderBookGrid(grid, [p.book], selectPanelBook); return; }
    if (!q) { renderBookGrid(grid, app.books, selectPanelBook); return; }
    renderBookGrid(grid, app.books.filter((b) => bookMatch(q, b)), selectPanelBook);
  }

  function handlePanelReaderEnter(pr) {
    const input = document.getElementById(pr.search);
    if (!input) return;
    const p = parseRef(input.value);
    if (p.candidates.length === 1 && !p.book) p.book = p.candidates[0];
    if (!p.book) return;
    if (p.chapter) {
      app.book = p.book;
      openPanelChapter(p.chapter);
    } else {
      selectPanelBook(p.book);
    }
  }

  // ── LEVI CHAT ───────────────────────────────────────────────
  function chatPanelNodes() {
    return [
      { msg: "levi-messages", input: "levi-input", send: "levi-send", free: "levi-mode-free", pro: "levi-mode-pro", usage: "levi-usage", newbtn: "instance-new-btn" },
      { msg: "rlevi-messages", input: "rlevi-input", send: "rlevi-send", free: "rlevi-mode-free", pro: "rlevi-mode-pro", usage: "rlevi-usage", newbtn: "rinstance-new-btn" },
      { msg: "clevi-messages", input: "clevi-input", send: "clevi-send", free: "clevi-mode-free", pro: "clevi-mode-pro", usage: "clevi-usage", newbtn: "cinstance-new-btn" },
    ];
  }

  function bindLeviChat() {
    // The two side panels mirror ONE conversation (shared app state), but each
    // has its own bubbles + input — you can send from either panel.
    const setMode = (mode) => {
      app.leviMode = mode;
      chatPanelNodes().forEach((cp) => {
        document.getElementById(cp.free)?.classList.toggle("active", mode === "free");
        document.getElementById(cp.pro)?.classList.toggle("active", mode === "pro");
      });
      renderUsage();
    };
    const proClick = () => {
      if (window.__ritual_subscribed) { setMode("pro"); return; }
      if (window.__ritual_pro_active && (window.__ritual_pro_credits || 0) > 0) { setMode("pro"); return; }
      toast("No pro credits available");
    };
    chatPanelNodes().forEach((cp) => {
      const input = document.getElementById(cp.input);
      const sendBtn = document.getElementById(cp.send);
      const newBtn = document.getElementById(cp.newbtn);
      const msgsEl = document.getElementById(cp.msg);
      const freeBtn = document.getElementById(cp.free);
      const proBtn = document.getElementById(cp.pro);
      if (sendBtn) sendBtn.addEventListener("click", () => sendLeviMessage(cp));
      if (input) {
        input.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendLeviMessage(cp); } });
        input.addEventListener("input", () => { input.style.height = "auto"; input.style.height = Math.min(input.scrollHeight, 120) + "px"; });
      }
      if (newBtn) newBtn.addEventListener("click", startNewInstance);
      // Copy button on any chat message (delegated — messages re-render).
      if (msgsEl) msgsEl.addEventListener("click", (e) => {
        const btn = e.target.closest(".levi-msg-copy");
        if (!btn) return;
        const m = app.chatMessages[Number(btn.dataset.copyIdx)];
        if (!m || !m.text) return;
        if (navigator.clipboard?.writeText) navigator.clipboard.writeText(m.text).then(() => toast("Copied")).catch(() => fallbackCopy(m.text));
        else fallbackCopy(m.text);
      });
      freeBtn?.addEventListener("click", () => setMode("free"));
      proBtn?.addEventListener("click", proClick);
    });
  }

  async function sendLeviMessage(cp) {
    cp = cp || chatPanelNodes()[0];
    const input = document.getElementById(cp.input);
    const sendBtn = document.getElementById(cp.send);
    const text = input?.value?.trim();
    if (!text || app.chatLoading) return;

    // Study mode: start with "/study ". Otherwise Levi chats.
    const isStudy = /^\/study\s+/i.test(text);
    const query = isStudy ? text.replace(/^\/study\s+/i, "").trim() : text;
    if (!query) return;

    app.chatMessages.push({ role: "user", text });
    renderChatMessages();
    input.value = "";
    input.style.height = "auto";
    app.chatLoading = true;
    sendBtn.disabled = true;
    if (app.leviMode === "free") { app.freeTurns += 1; renderUsage(); }

    // Add thinking indicator to BOTH mirror bubble columns.
    const msgsEls = chatPanelNodes().map((c) => document.getElementById(c.msg)).filter(Boolean);
    const thinkings = msgsEls.map((msgs) => {
      const t = document.createElement("div");
      t.className = "levi-msg thinking";
      t.textContent = "Levi is studying...";
      msgs.appendChild(t);
      msgs.scrollTop = msgs.scrollHeight;
      return t;
    });

    try {
      const payload = isStudy
        ? { query }
        : {
            // History INCLUDING the message just sent (it's already in chatMessages).
            messages: [...app.chatMessages]
              .filter((m) => m.role === "user" || m.role === "assistant")
              .slice(-12)
              .map((m) => ({ role: m.role, text: m.text })),
            mode: app.leviMode,
          };
      const res = await relayFetch(isStudy ? "/study" : "/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const e = await res.json().catch(() => ({}));
        throw new Error(e.error || `Generation failed (${res.status})`);
      }
      // Stream the markdown in and repaint the thinking bubble live.
      let md = "";
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let lastPaint = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        md += dec.decode(value, { stream: true });
        const t = Date.now();
        if (t - lastPaint > 120) {
          lastPaint = t;
          thinkings.forEach((el) => { el.innerHTML = renderMarkdown(md) + " …"; });
          msgsEls.forEach((m) => { m.scrollTop = m.scrollHeight; });
        }
      }
      thinkings.forEach((el) => { el.innerHTML = ""; });
      app.chatMessages.push({
        role: "assistant",
        text: md.trim() ? md : isStudy ? "Done." : "Levi drew a blank — ask again.",
      });
      if (isStudy) loadStudies();
      window.RitualAuth?.refreshBalance?.();
    } catch (err) {
      app.chatMessages.push({ role: "error", text: err.message || "Connection failed" });
    } finally {
      app.chatLoading = false;
      sendBtn.disabled = false;
      renderChatMessages();
    }
  }

  function renderChatMessages() {
    chatPanelNodes().forEach((cp) => {
    const el = document.getElementById(cp.msg);
    if (!el) return;
    if (!app.chatMessages.length) {
      el.innerHTML = '<div class="levi-empty">Your personal wise counselor</div>';
      return;
    }
    el.innerHTML = app.chatMessages.map((m, i) => {
      const cls = m.role === "user" ? "user" : m.role === "error" ? "error" : "assistant";
      const content = m.role === "assistant" ? renderMarkdownWithStudyCards(m.text) : esc(m.text);
      const copyBtn = (m.role === "user" || m.role === "assistant")
        ? `<button type="button" class="levi-msg-copy" data-copy-idx="${i}" title="Copy message">Copy</button>`
        : "";
      return `<div class="levi-msg ${cls}">${copyBtn}${content}</div>`;
    }).join("");
    hydrateStudyCards(el);
    // December offer: consent-gated pro study on the last assistant answer.
    const last = app.chatMessages[app.chatMessages.length - 1];
    if (!app.chatLoading && last?.role === "assistant" && last.text?.trim() &&
        (app.leviMode === "pro" || window.__ritual_subscribed)) {
      const act = document.createElement("div");
      act.className = "levi-pro-action";
      const q = [...app.chatMessages].reverse().find((m) => m.role === "user");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "levi-pro-btn";
      btn.textContent = window.__ritual_subscribed
        ? "✨ Make this a Pro study"
        : "✨ Make a Pro study";
      btn.addEventListener("click", () => makeProStudy(q?.text || ""));
      act.appendChild(btn);
      el.appendChild(act);
    }
    el.scrollTop = el.scrollHeight;
    });
  }

  async function makeProStudy(query) {
    if (!query) return;
    const credits = window.__ritual_pro_credits || 0;
    if (!confirm(`Use 1 of your ${credits} December Pro study${credits === 1 ? "" : "s"} for:\n\n"${query.slice(0, 80)}"?`)) return;
    const msgsEls = chatPanelNodes().map((c) => document.getElementById(c.msg)).filter(Boolean);
    const thinkings = msgsEls.map((msgs) => {
      const t = document.createElement("div");
      t.className = "levi-msg thinking";
      t.textContent = "Levi is writing a pro study...";
      msgs.appendChild(t);
      msgs.scrollTop = msgs.scrollHeight;
      return t;
    });
    try {
      const res = await relayFetch("/study", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query }),
      });
      if (!res.ok) {
        const e = await res.json().catch(() => ({}));
        throw new Error(e.error || `Study failed (${res.status})`);
      }
      let md = "";
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let lastPaint = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        md += dec.decode(value, { stream: true });
        const t = Date.now();
        if (t - lastPaint > 150) { lastPaint = t; thinkings.forEach((el) => { el.innerHTML = renderMarkdown(md) + " …"; }); msgsEls.forEach((m) => { m.scrollTop = m.scrollHeight; }); }
      }
      thinkings.forEach((el) => { el.innerHTML = ""; });
      app.chatMessages.push({ role: "assistant", text: md.trim() || "Study complete." });
      renderChatMessages();
      loadStudies();
      window.RitualAuth?.refreshBalance?.();
    } catch (err) {
      thinkings.forEach((el) => { el.innerHTML = ""; });
      app.chatMessages.push({ role: "error", text: err.message || "Study failed" });
      renderChatMessages();
    }
  }

  async function startNewInstance() {
    // Client-side session: clear the window history, keep mode + credits.
    app.chatMessages = [];
    app.freeTurns = 0;
    renderChatMessages();
    renderUsage();
    toast("New session started");
  }

  // ── USAGE (pro credits / free turns) ────────────────────────
  function renderUsage() {
    const subscribed = !!window.__ritual_subscribed;
    chatPanelNodes().forEach((cp) => {
      const el = document.getElementById(cp.usage);
      if (!el) return;
      if (app.leviMode === "pro") {
        if (subscribed) {
          el.textContent = "Pro · subscriber";
        } else {
          const credits = Number(window.__ritual_pro_credits ?? 0);
          const total = 3;
          const pct = total > 0 ? Math.round((credits / total) * 100) : 0;
          el.textContent = `Pro · ${credits.toFixed(1)} credits · ${pct}% left`;
        }
      } else {
        el.textContent = `Free · unlimited · ${app.freeTurns} turns this session`;
      }
    });
  }
  window.__ritual_render_usage = renderUsage;

  // Account separation: a logout (or switch) resets every in-memory, per-account
  // surface — chat history, mode, usage — so the next account starts clean.
  document.addEventListener("ritual-auth-changed", (e) => {
    if (!e.detail?.session) {
      app.chatMessages = [];
      app.freeTurns = 0;
      app.leviMode = "free";
      renderChatMessages();
      renderUsage();
      chatPanelNodes().forEach((cp) => {
        document.getElementById(cp.free)?.classList.add("active");
        document.getElementById(cp.pro)?.classList.remove("active");
      });
    }
  });

  // ── NOTEBOOKS: continuous markdown documents ────────────────
  // One notebook = one searchable document. Legacy notebooks (notes[] entries)
  // are joined into the document on read and converge to `body` on first save.
  const NB_REF_PREFIX = "Note:";
  let nbSaveTimer = null;
  let nbCtxRef = null;

  function notebookBody(nb) {
    if (!nb) return "";
    if (typeof nb.body === "string" && nb.body.trim()) return nb.body;
    return (nb.notes || []).map((n) => (typeof n === "string" ? n : n?.text || "")).filter(Boolean).join("\n\n");
  }

  function notebookRef(nb) { return `${NB_REF_PREFIX} ${nb?.title || "Untitled notebook"}`; }

  function notebookPrivate(nb) {
    if (!nb) return false;
    return !!nb.private || (nb.tags || []).includes("private") || /\[private\]/i.test(notebookBody(nb));
  }

  function activeNotebook() { return app.notebooks.find((n) => n.id === app.activeNotebook) || null; }

  function bindNotebookEditor() {
    // Notes picker: a searchable column of every note, under the title bar.
    document.getElementById("nb-picker-btn")?.addEventListener("click", (e) => {
      e.stopPropagation();
      const pop = document.getElementById("nb-picker-pop");
      if (!pop) return;
      const open = pop.classList.toggle("hidden");
      if (!open) { renderNbPicker(); document.getElementById("nb-picker-search")?.focus(); }
    });
    document.getElementById("nb-picker-search")?.addEventListener("input", () => renderNbPicker());
    document.getElementById("nb-picker-new")?.addEventListener("click", () => {
      closeNbPicker();
      createNewNotebook();
    });
    document.addEventListener("pointerdown", (e) => {
      if (!e.target.closest(".nb-picker")) closeNbPicker();
    });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeNbPicker(); });

    const title = document.getElementById("nb-doc-title");
    if (title) title.addEventListener("input", () => { scheduleNotebookSave(); renderNbMeta(); });
    title?.addEventListener("blur", () => saveNotebookDoc(true));

    const editor = document.getElementById("nb-doc-editor");
    if (editor) {
      editor.addEventListener("input", () => { scheduleNotebookSave(); updateNbCounts(); });
      editor.addEventListener("contextmenu", onNotebookContextMenu);
      editor.addEventListener("blur", () => saveNotebookDoc(true));
      editor.addEventListener("keydown", (e) => {
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") { e.preventDefault(); saveNotebookDoc(true); }
      });
    }

    document.getElementById("nb-mode-write")?.addEventListener("click", () => setNotebookMode("write"));
    document.getElementById("nb-mode-read")?.addEventListener("click", () => setNotebookMode("read"));
    document.getElementById("nb-doc-ask")?.addEventListener("click", openNotesAsk);
    bindNotesAsk();
    document.getElementById("nb-doc-copy")?.addEventListener("click", copyNotebookMarkdown);
    document.getElementById("nb-doc-recall")?.addEventListener("click", sendNotebookToRecall);
    document.getElementById("nb-doc-private")?.addEventListener("click", toggleNotebookPrivate);
    document.getElementById("nb-doc-delete")?.addEventListener("click", deleteActiveNotebook);

    const preview = document.getElementById("nb-doc-preview");
    if (preview) {
      preview.addEventListener("click", (e) => {
        const nbLink = e.target.closest("[data-nb-title]");
        if (nbLink) {
          const target = (app.notebooks || []).find((n) => (n.title || "") === nbLink.dataset.nbTitle);
          if (target) openNotebook(target.id); else toast("Note not found");
          return;
        }
        const refEl = e.target.closest("[data-nb-ref]");
        if (refEl) { openScriptureRef(refEl.dataset.nbRef, "center"); return; }
        const mark = e.target.closest("mark[data-hl-id]");
        if (mark) { const h = hlById(mark.dataset.hlId); if (h) showHighlightEdit(h); }
      });
    }

    bindNotePanel("left");
    bindNotePanel("right");
    bindNotebookContextMenu();
    bindNotebookHighlightNote();
    renderNotePanels();
  }

  function closeNbPicker() {
    document.getElementById("nb-picker-pop")?.classList.add("hidden");
  }

  // ── Notes in the side panels (list ⇄ read/write view) ───────
  function bindNotePanel(side) {
    const el = document.getElementById(`nb-panel-${side}`);
    if (!el || el.dataset.bound) return;
    el.dataset.bound = "1";
    el.addEventListener("input", (e) => {
      const input = e.target.closest("[data-note-search]");
      if (input) {
        app.notePanelQuery[side] = input.value;
        renderNotePanel(side, true);
        return;
      }
      const body = e.target.closest("[data-note-editor]");
      if (body) {
        const nb = (app.notebooks || []).find((n) => n.id === app.notePanel[side]);
        if (nb) app.notePanelDrafts[side] = { id: nb.id, body: body.value };
        markNotePanelEdit(side);
        scheduleNotePanelSave(side);
      }
    });
    el.addEventListener("click", (e) => {
      const open = e.target.closest("[data-note-open]");
      const back = e.target.closest("[data-note-back]");
      const center = e.target.closest("[data-note-center]");
      const fresh = e.target.closest("[data-note-new]");
      const ref = e.target.closest("[data-nb-ref]");
      const nbl = e.target.closest("[data-nb-title]");
      const mark = e.target.closest("mark[data-hl-id]");
      const mode = e.target.closest("[data-note-mode]");
      const filter = e.target.closest("[data-note-filter]");
      const hlResult = e.target.closest("[data-hl-result]");
      if (open) { app.notePanel[side] = open.dataset.noteOpen; app.notePanelMode[side] = "read"; app.notePanelDrafts[side] = null; renderNotePanel(side); }
      else if (back) { app.notePanel[side] = null; app.notePanelDrafts[side] = null; renderNotePanel(side); }
      else if (center) { openNotebook(center.dataset.noteCenter); }
      else if (fresh) { createNewNotebook(); }
      else if (mode) { app.notePanelMode[side] = mode.dataset.noteMode; renderNotePanel(side); }
      else if (filter) { toggleNoteFilter(side, filter.dataset.noteFilter); renderNotePanel(side); }
      else if (hlResult) { openHighlightResult(hlResult.dataset.hlResult, side); }
      else if (ref) { openScriptureRef(ref.dataset.nbRef, side); }
      else if (nbl) {
        const target = (app.notebooks || []).find((n) => (n.title || "") === nbl.dataset.nbTitle);
        if (target) { app.notePanel[side] = target.id; renderNotePanel(side); }
        else toast("Note not found");
      } else if (mark) { const h = hlById(mark.dataset.hlId); if (h) showHighlightEdit(h); }
    });
  }

  function toggleNoteFilter(side, filter) {
    const f = app.notePanelFilters[side];
    if (filter === "highlight") { f.highlight = !f.highlight; if (!f.highlight) f.colors = []; return; }
    const i = f.colors.indexOf(filter);
    if (i >= 0) f.colors.splice(i, 1);
    else { f.colors.push(filter); f.highlight = true; }
  }

  function noteSearchTokens(side) {
    // Free text plus typed #operators; buttons mirror the operators.
    const raw = String(app.notePanelQuery[side] || "").trim();
    const tokens = raw.split(/\s+/).filter(Boolean);
    const text = [], tags = [];
    const f = app.notePanelFilters[side];
    const wantHighlights = { on: f.highlight, colors: [...f.colors] };
    for (const tok of tokens) {
      if (tok === "#highlight") { wantHighlights.on = true; continue; }
      const col = tok.match(/^#(gold|blue|violet|green|red)$/i);
      if (col) { wantHighlights.on = true; if (!wantHighlights.colors.includes(col[1].toLowerCase())) wantHighlights.colors.push(col[1].toLowerCase()); continue; }
      const tag = tok.match(/^#([\w-]+)$/);
      if (tag) { tags.push(tag[1].toLowerCase()); continue; }
      text.push(tok.toLowerCase());
    }
    return { text: text.join(" "), tags, wantHighlights };
  }

  function noteMatches(nb, tokens) {
    const hay = `${nb.title || ""}\n${notebookBody(nb)}`.toLowerCase();
    if (tokens.text && !hay.includes(tokens.text)) return false;
    if (tokens.tags.length) {
      const inline = [...notebookBody(nb).matchAll(/#([\w-]+)/g)].map((m) => m[1].toLowerCase());
      const all = new Set([...(nb.tags || []).map((t) => String(t).toLowerCase()), ...inline]);
      if (!tokens.tags.every((t) => all.has(t))) return false;
    }
    return true;
  }

  function highlightMatches(h, tokens) {
    if (!tokens.wantHighlights.on) return false;
    if (tokens.wantHighlights.colors.length && !tokens.wantHighlights.colors.includes(String(h.color || "gold").toLowerCase())) return false;
    const hay = `${h.ref || ""}\n${h.text || ""}\n${h.note || ""}\n${(h.tags || []).join(" ")}`.toLowerCase();
    if (!tokens.text) return true;
    return tokens.text.split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
  }

  function openHighlightResult(id, side) {
    const h = (app.highlights || []).find((x) => x.id === id);
    if (!h) return;
    const ref = String(h.ref || "");
    if (ref.startsWith("Note: ")) {
      const title = ref.replace(/^Note:\s*/, "");
      const nb = (app.notebooks || []).find((n) => (n.title || "") === title);
      if (nb) { app.notePanel[side] = nb.id; renderNotePanel(side); }
      else toast("Note not found");
      return;
    }
    if (ref.startsWith("Study: ")) {
      const title = ref.replace(/^Study:\s*/, "");
      const meta = (studies.list || []).find((s) => (s.title || "") === title);
      if (meta) openStudy(meta); else toast("Study not found");
      return;
    }
    openScriptureRef(ref, side);
  }

  const nbPanelTimers = { left: null, right: null };
  function markNotePanelEdit(side) {
    const el = document.querySelector(`#nb-panel-${side} [data-note-status]`);
    if (el) el.textContent = "Editing…";
  }
  function scheduleNotePanelSave(side) {
    clearTimeout(nbPanelTimers[side]);
    nbPanelTimers[side] = setTimeout(() => saveNotePanelDraft(side), 700);
  }
  async function saveNotePanelDraft(side) {
    clearTimeout(nbPanelTimers[side]);
    const nb = (app.notebooks || []).find((n) => n.id === app.notePanel[side]);
    const draft = app.notePanelDrafts[side];
    if (!nb || !draft || draft.id !== nb.id) return;
    nb.body = draft.body;
    try {
      if (window.RitualData?.ready) await window.RitualData.updateNotebook(nb.id, { body: nb.body });
      const status = document.querySelector(`#nb-panel-${side} [data-note-status]`);
      if (status) { status.textContent = "Saved"; setTimeout(() => { if (status.textContent === "Saved") status.textContent = ""; }, 1500); }
      // Keep the center document in sync without stomping active typing.
      if (app.activeNotebook === nb.id && document.activeElement !== document.getElementById("nb-doc-editor")) {
        const ed = document.getElementById("nb-doc-editor");
        if (ed) ed.value = nb.body;
        updateNbCounts();
        if (!document.getElementById("nb-doc-preview")?.classList.contains("hidden")) renderNotebookPreview();
      }
      renderNbPicker();
    } catch (err) { toast(err.message || "Save failed"); }
  }

  function renderNotePanels() {
    renderNotePanel("left");
    renderNotePanel("right");
    renderNbPicker();
  }

  function renderNotePanel(side, keepSearchFocus) {
    const el = document.getElementById(`nb-panel-${side}`);
    if (!el) return;
    const viewId = app.notePanel[side];
    const nb = viewId ? (app.notebooks || []).find((n) => n.id === viewId) : null;
    if (nb) {
      const write = app.notePanelMode[side] === "write";
      const draft = (app.notePanelDrafts[side] && app.notePanelDrafts[side].id === nb.id) ? app.notePanelDrafts[side].body : notebookBody(nb);
      el.innerHTML = `
        <div class="panel-section-header nb-panel-head">
          <button class="nb-action-btn" data-note-back type="button">&larr; Notes</button>
          <span class="panel-section-title nb-panel-title">${notebookPrivate(nb) ? '<span class="nb-lock">&#128274;</span>' : ""}${esc(nb.title || "Untitled note")}</span>
          <div class="nb-mode-seg" role="group" aria-label="Note mode">
            <button type="button" class="nb-mode-btn ${write ? "" : "active"}" data-note-mode="read">Read</button>
            <button type="button" class="nb-mode-btn ${write ? "active" : ""}" data-note-mode="write">Write</button>
          </div>
          <button class="nb-action-btn" data-note-center="${esc(nb.id)}" type="button">Open</button>
        </div>
        <div class="nb-panel-note ${write ? "hidden" : ""}"></div>
        <textarea class="nb-panel-editor ${write ? "" : "hidden"}" data-note-editor spellcheck="false" placeholder="Write in Markdown…">${esc(write ? draft : notebookBody(nb))}</textarea>
        <div class="nb-panel-status" data-note-status></div>`;
      const doc = el.querySelector(".nb-panel-note");
      if (doc) {
        doc.innerHTML = notebookBody(nb).trim() ? mdToHtml(notebookBody(nb)) : '<p class="nb-preview-empty">Empty note.</p>';
        hydrateWordEmbeds(doc);
        (app.highlights || []).filter((h) => h.ref === notebookRef(nb) && (h.text || "").trim()).forEach((h) => {
          wrapTextInRoot(doc, h.text.trim(), h.color || "gold", h.id);
        });
      }
      if (write) {
        const ta = el.querySelector("[data-note-editor]");
        setTimeout(() => { try { ta?.focus(); ta?.setSelectionRange(ta.value.length, ta.value.length); } catch {} }, 0);
      }
      return;
    }

    const tokens = noteSearchTokens(side);
    const f = app.notePanelFilters[side];
    const notes = (app.notebooks || []).filter((n) => noteMatches(n, tokens));
    const hls = tokens.wantHighlights.on ? (app.highlights || []).filter((h) => highlightMatches(h, tokens)) : [];
    const noteRows = notes.map((n) => {
      const body = notebookBody(n).replace(/[#>*_`\[\]]/g, "").replace(/\s+/g, " ").trim();
      const cut = tokens.text ? body.toLowerCase().indexOf(tokens.text) : 0;
      const snippet = body.slice(Math.max(0, cut - 24), Math.max(0, cut - 24) + 96);
      return `<div class="nb-list-item ${n.id === app.activeNotebook ? "active" : ""}" data-note-open="${esc(n.id)}">
        <div class="nb-list-title">${notebookPrivate(n) ? '<span class="nb-lock" title="Private">&#128274;</span>' : ""}${esc(n.title || "Untitled note")}</div>
        <div class="nb-list-snippet">${esc(snippet) || "<em>empty</em>"}</div>
      </div>`;
    }).join("");
    const hlRows = hls.map((h) => `<div class="nb-list-item nb-hl-item" data-hl-result="${esc(h.id)}" style="border-left:3px solid ${esc(h.color || "gold")}">
        <div class="nb-list-title nb-hl-kicker">${esc(h.ref || "highlight")}</div>
        <div class="nb-list-snippet">${esc((h.text || "").slice(0, 120))}</div>
        ${h.note ? `<div class="nb-list-snippet nb-hl-note">${esc(h.note.slice(0, 100))}</div>` : ""}
      </div>`).join("");

    const colorBtn = (c) => `<button type="button" class="nb-filter-dot ${f.colors.includes(c) ? "active" : ""}" data-note-filter="${c}" title="${c} highlights" style="--dot:${c}"></button>`;
    el.innerHTML = `
      <div class="panel-section-header">
        <span class="panel-section-title">Notes</span>
        <button class="panel-move-btn" type="button" data-focus="notebook">Move to center</button>
      </div>
      <div class="nb-panel-tools">
        <input class="panel-search-input" data-note-search type="text" placeholder="Search notes, #tag, #highlight…" value="${esc(app.notePanelQuery[side] || "")}" autocomplete="off" spellcheck="false">
        <button class="nb-action-btn" data-note-new type="button">New</button>
      </div>
      <div class="nb-search-filters">
        <button type="button" class="nb-filter-chip ${f.highlight ? "active" : ""}" data-note-filter="highlight">Highlight</button>
        ${["gold", "blue", "violet", "green", "red"].map(colorBtn).join("")}
      </div>
      <div class="nb-list">${noteRows}${hlRows}${noteRows || hlRows ? "" : `<div class="nb-panel-empty">${tokens.text || tokens.tags.length ? "No matches." : "No notes yet. Create one."}</div>`}</div>`;
    if (keepSearchFocus) {
      const input = el.querySelector("[data-note-search]");
      if (input) { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }
    }
  }

  function renderNotebookList() { renderNotePanels(); }

  function renderNbPicker() {
    const label = document.getElementById("nb-picker-label");
    const list = document.getElementById("nb-picker-list");
    if (!label || !list) return;
    const active = activeNotebook();
    label.textContent = active?.title || "Notes";
    const q = String(document.getElementById("nb-picker-search")?.value || "").trim().toLowerCase();
    const notes = (app.notebooks || []).filter((n) => !q || `${n.title || ""}\n${notebookBody(n)}`.toLowerCase().includes(q));
    list.innerHTML = notes.length
      ? notes.map((n) => `<div class="nb-picker-item ${n.id === app.activeNotebook ? "active" : ""}" data-picker-note="${esc(n.id)}" role="option">
          <span class="nb-picker-title">${notebookPrivate(n) ? '<span class="nb-lock">&#128274;</span>' : ""}${esc(n.title || "Untitled note")}</span>
          <span class="nb-picker-snippet">${esc(notebookBody(n).replace(/[#>*_`\[\]]/g, "").replace(/\s+/g, " ").trim().slice(0, 60)) || "empty"}</span>
        </div>`).join("")
      : '<div class="nb-panel-empty">No notes match.</div>';
    list.querySelectorAll("[data-picker-note]").forEach((row) => row.addEventListener("click", () => {
      closeNbPicker();
      openNotebook(row.dataset.pickerNote);
    }));
  }

  async function createNewNotebook() {
    if (!window.RitualData?.ready) { toast("Sign in to create notes"); return; }
    try {
      const record = await window.RitualData.createNotebook({ title: "Untitled note", body: "" });
      app.notebooks.unshift(record);
      renderNotebookList();
      openNotebook(record.id);
      const t = document.getElementById("nb-doc-title");
      t?.focus(); t?.select();
    } catch (err) { toast(err.message || "Failed"); }
  }

  function openNotebook(id) {
    const nb = app.notebooks.find((n) => n.id === id);
    if (!nb) return;
    app.activeNotebook = id;
    const title = document.getElementById("nb-doc-title");
    const editor = document.getElementById("nb-doc-editor");
    if (title) title.value = nb.title || "";
    if (editor) editor.value = notebookBody(nb);
    setNotebookMode("write");
    renderNbMeta();
    updateNbCounts();
    renderNotebookList();
    focus.setFocus("notebook", { nbId: id });
    const status = document.getElementById("nb-doc-status");
    if (status) status.textContent = "";
  }

  function renderNbMeta() {
    const nb = activeNotebook();
    const meta = document.getElementById("nb-doc-meta");
    const priv = document.getElementById("nb-doc-private");
    if (meta) meta.textContent = nb ? (notebookPrivate(nb) ? "private · never sent to Levi" : "marks · references · recall") : "";
    if (priv && nb) {
      priv.classList.toggle("active", notebookPrivate(nb));
      priv.textContent = notebookPrivate(nb) ? "\u{1F512} Private" : "Private";
    }
  }

  function updateNbCounts() {
    const body = document.getElementById("nb-doc-editor")?.value || "";
    const counts = document.getElementById("nb-doc-counts");
    if (counts) counts.textContent = `${body.trim() ? body.trim().split(/\s+/).length : 0} words · ${body.length} chars`;
  }

  function setNotebookMode(mode) {
    const editor = document.getElementById("nb-doc-editor");
    const preview = document.getElementById("nb-doc-preview");
    const writeBtn = document.getElementById("nb-mode-write");
    const readBtn = document.getElementById("nb-mode-read");
    if (!editor || !preview) return;
    const read = mode === "read";
    editor.classList.toggle("hidden", read);
    preview.classList.toggle("hidden", !read);
    writeBtn?.classList.toggle("active", !read);
    readBtn?.classList.toggle("active", read);
    if (read) renderNotebookPreview();
  }

  function scheduleNotebookSave() {
    app.entryDirty = true;
    const status = document.getElementById("nb-doc-status");
    if (status) status.textContent = "Editing…";
    clearTimeout(nbSaveTimer);
    nbSaveTimer = setTimeout(() => saveNotebookDoc(), 800);
  }

  async function saveNotebookDoc(immediate) {
    const nb = activeNotebook();
    if (!nb) return;
    if (nbSaveTimer) { clearTimeout(nbSaveTimer); nbSaveTimer = null; }
    const title = document.getElementById("nb-doc-title")?.value?.trim() || "Untitled notebook";
    const body = document.getElementById("nb-doc-editor")?.value ?? notebookBody(nb);
    const legacy = !(typeof nb.body === "string" && nb.body.trim()) && (nb.notes || []).length > 0;
    nb.title = title; nb.body = body;
    const fields = { title, body };
    if (legacy) { fields.notes = []; nb.notes = []; }
    try {
      if (window.RitualData?.ready) await window.RitualData.updateNotebook(nb.id, fields);
      app.entryDirty = false;
      const status = document.getElementById("nb-doc-status");
      if (status) { status.textContent = "Saved"; setTimeout(() => { if (status.textContent === "Saved") status.textContent = ""; }, 1600); }
      renderNbMeta();
      renderNotebookList();
    } catch (err) {
      toast(err.message || "Save failed");
    }
  }

  async function toggleNotebookPrivate() {
    const nb = activeNotebook();
    if (!nb) return;
    nb.private = !notebookPrivate(nb);
    renderNbMeta();
    try {
      if (window.RitualData?.ready) await window.RitualData.updateNotebook(nb.id, { private: nb.private });
      toast(nb.private ? "Notebook is private — Levi will not read it" : "Notebook can be shared with Levi when you ask");
    } catch (err) { toast(err.message || "Failed"); }
  }

  async function deleteActiveNotebook() {
    const nb = activeNotebook();
    if (!nb) return;
    if (!confirm(`Delete note "${nb.title || "Untitled"}"?`)) return;
    try {
      if (window.RitualData?.ready) await window.RitualData.deleteNotebook(nb.id);
      app.notebooks = app.notebooks.filter((n) => n.id !== nb.id);
      app.activeNotebook = null;
      document.getElementById("nb-doc-title").value = "";
      document.getElementById("nb-doc-editor").value = "";
      renderNotebookList();
      focus.clearFocus();
      toast("Note deleted");
    } catch (err) { toast(err.message || "Delete failed"); }
  }

  async function copyNotebookMarkdown() {
    const nb = activeNotebook();
    if (!nb) return;
    const body = document.getElementById("nb-doc-editor")?.value ?? notebookBody(nb);
    const md = `# ${nb.title || "Untitled notebook"}\n\n${body}`;
    try { await navigator.clipboard.writeText(md); toast("Markdown copied"); } catch { fallbackCopy(md); }
  }

  // ── Markdown rendering (live, safe) ─────────────────────────
  function inlineMarkdown(text) {
    let s = esc(text);
    // [[highlight:key]] embeds — key = id, scripture ref, "Note: title", or "Study: title".
    s = s.replace(/\[\[highlight:([^\]]{1,200})\]\]/gi, (m, key) => highlightEmbedHtml(key) || m);
    // [[H7225]] / [[G3056]] lexical embeds (hydrated live).
    s = s.replace(/\[\[([HG]\d{1,4}[a-z]?)\]\]/g, (m, sn) =>
      `<span class="nb-word" data-word="${sn.toUpperCase()}" role="button" tabindex="0">${sn.toUpperCase()}</span>`);
    // [[nb:Title]] links to another notebook (cross-document navigation).
    s = s.replace(/\[\[nb:([^\]]{1,120})\]\]/gi, (m, title) =>
      `<span class="nb-notebook-link" data-nb-title="${title.trim()}">${title.trim()}</span>`);
    // [[John 1:1]] embeds — only real references become embeds.
    s = s.replace(/\[\[([^\]]{3,80})\]\]/g, (m, ref) => {
      const p = parseRef(ref);
      if (!p?.book) return m;
      const txt = verseTextForRef(ref);
      return `<span class="nb-embed" data-nb-ref="${esc(ref.trim())}"><span class="nb-embed-ref">${esc(ref.trim())}</span>${txt ? `<span class="nb-embed-text">${esc(txt)}</span>` : ""}</span>`;
    });
    // Bare scripture references become links (skip inside already-built tags).
    s = linkifyScriptureRefs(s);
    // Emphasis + code + safe links.
    s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
    s = s.replace(/~~([^~]+)~~/g, "<del>$1</del>");
    s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/(^|[\s(])\*([^*\n]+)\*/g, "$1<em>$2</em>");
    s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
    return s;
  }

  function linkifyScriptureRefs(html) {
    if (!app.books?.length) return html;
    const names = [...app.books].sort((a, b) => b.length - a.length).map((b) => b.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    const re = new RegExp(`\\b(${names.join("|")})\\s+(\\d{1,3}):(\\d{1,3})(?:-(\\d{1,3}))?\\b`, "gi");
    // Do not linkify inside an existing tag's attributes: split on tags.
    return html.split(/(<[^>]+>)/g).map((seg) => {
      if (seg.startsWith("<")) return seg;
      return seg.replace(re, (m) => `<span class="nb-ref" data-nb-ref="${esc(m)}">${m}</span>`);
    }).join("");
  }

  function verseTextForRef(ref) {
    if (!app.bible || app.bible instanceof Promise) return "";
    const p = parseRef(ref);
    if (!p?.book || !p.chapter) return "";
    const vs = app.bible[p.book]?.[p.chapter];
    if (!vs) return "";
    if (p.verse) {
      const start = Number(p.verse), end = Number(p.verseEnd || p.verse);
      let out = "";
      for (let v = start; v <= end; v++) if (vs[v]) out += (out ? " " : "") + vs[v];
      return out;
    }
    return "";
  }

  function mdToHtml(md) {
    const lines = String(md || "").replace(/\r\n/g, "\n").split("\n");
    let html = "", list = null, quote = [], code = false, codeBuf = [];
    const flushList = () => { if (list) { html += `</${list}>`; list = null; } };
    const flushQuote = () => { if (quote.length) { html += `<blockquote>${quote.map((q) => `<p>${inlineMarkdown(q)}</p>`).join("")}</blockquote>`; quote = []; } };
    const flushPara = () => {};
    const para = [];
    const flushParaNow = () => { if (para.length) { html += `<p>${para.map(inlineMarkdown).join("<br>")}</p>`; para.length = 0; } };

    for (const raw of lines) {
      const line = raw.replace(/\s+$/, "");
      if (/^```/.test(line)) {
        flushParaNow(); flushList(); flushQuote();
        if (code) { html += `<pre><code>${esc(codeBuf.join("\n"))}</code></pre>`; codeBuf = []; code = false; }
        else code = true;
        continue;
      }
      if (code) { codeBuf.push(raw); continue; }
      if (!line.trim()) { flushParaNow(); flushList(); flushQuote(); continue; }

      const h = line.match(/^(#{1,4})\s+(.*)$/);
      if (h) {
        flushParaNow(); flushList(); flushQuote();
        const lvl = Math.min(4, h[1].length);
        html += `<h${lvl}>${inlineMarkdown(h[2])}</h${lvl}>`;
        continue;
      }
      if (/^\s*(---|\*\*\*|___)\s*$/.test(line)) { flushParaNow(); flushList(); flushQuote(); html += "<hr>"; continue; }
      if (/^>\s?/.test(line)) { flushParaNow(); flushList(); quote.push(line.replace(/^>\s?/, "")); continue; }
      const ul = line.match(/^(\s*)[-*+]\s+(.*)$/);
      if (ul) {
        flushParaNow(); flushQuote();
        if (list !== "ul") { flushList(); html += "<ul>"; list = "ul"; }
        const depth = Math.min(6, Math.floor(ul[1].length / 2));
        const task = ul[2].match(/^\[( |x|X)\]\s+(.*)$/);
        const text = task ? task[2] : ul[2];
        const box = task ? `<span class="md-task">${task[1].toLowerCase() === "x" ? "&#9745;" : "&#9744;"}</span>` : "";
        html += `<li class="${task ? "md-task-item" : ""}" style="--md-depth:${depth}">${box}${inlineMarkdown(text)}</li>`;
        continue;
      }
      const ol = line.match(/^(\s*)(\d+)[.)]\s+(.*)$/);
      if (ol) {
        flushParaNow(); flushQuote();
        if (list !== "ol") { flushList(); html += "<ol>"; list = "ol"; }
        const depth = Math.min(6, Math.floor(ol[1].length / 2));
        html += `<li style="--md-depth:${depth}">${inlineMarkdown(ol[3])}</li>`;
        continue;
      }
      flushList(); flushQuote();
      para.push(line);
    }
    if (code && codeBuf.length) html += `<pre><code>${esc(codeBuf.join("\n"))}</code></pre>`;
    flushParaNow(); flushList(); flushQuote();
    return html || '<p class="nb-preview-empty">Nothing written yet. Switch to Write and start.</p>';
  }

  function resolveHighlightEmbed(key) {
    const norm = String(key || "").trim();
    if (!norm) return null;
    const hs = app.highlights || [];
    return hs.find((h) => h.id === norm)
      || hs.find((h) => String(h.ref || "") === norm)
      || hs.find((h) => String(h.ref || "") === `Note: ${norm}`)
      || hs.find((h) => String(h.ref || "") === `Study: ${norm}`)
      || null;
  }

  function highlightEmbedHtml(key) {
    const h = resolveHighlightEmbed(key);
    if (!h) return null;
    const color = h.color || "gold";
    return `<span class="nb-hl-embed hl-edge-${esc(color)}" data-hl-embed="${esc(h.id)}" role="button" tabindex="0">` +
      `<span class="nb-hl-embed-ref">${esc(h.ref || "highlight")}</span>` +
      `<span class="nb-hl-embed-text">${esc((h.text || "").slice(0, 240))}</span>` +
      (h.note ? `<span class="nb-hl-embed-note">${esc(h.note.slice(0, 200))}</span>` : "") +
      "</span>";
  }

  function openHighlightSource(id) {
    const h = (app.highlights || []).find((x) => x.id === id);
    if (!h) return;
    const ref = String(h.ref || "");
    if (ref.startsWith("Note: ")) {
      const nb = (app.notebooks || []).find((n) => (n.title || "") === ref.slice(6));
      if (nb) openNotebook(nb.id); else toast("Note not found");
     } else if (ref.startsWith("Study: ")) {
      const meta = (studies.list || []).find((s) => (s.title || "") === ref.slice(7));
      if (meta) openStudy(meta); else toast("Study not found");
    } else {
      openScriptureRef(ref, "center");
    }
  }

  const WORD_EMBED_CACHE = new Map();
  async function hydrateWordEmbeds(root) {
    if (!root) return;
    root.querySelectorAll(".nb-word[data-word]").forEach(async (el) => {
      if (el.dataset.loaded) return;
      el.dataset.loaded = "1";
      const sn = el.dataset.word;
      let data = WORD_EMBED_CACHE.get(sn);
      if (data === undefined) {
        data = null;
        try {
          const res = await apiFetch(`/api/related?strongs=${encodeURIComponent(sn)}`);
          if (res.ok) { const d = await res.json(); data = (d.related || [])[0] || null; }
        } catch {}
        WORD_EMBED_CACHE.set(sn, data);
      }
      if (!data) { el.classList.add("missing"); return; }
      el.dataset.strongs = sn;
      if (data.def) el.dataset.meaning = String(data.def).replace(/<[^>]+>/g, "").slice(0, 600);
      if (data.kjv) el.dataset.kjv = data.kjv;
      el.innerHTML = `<span class="nb-word-lemma">${esc(data.lemma || sn)}</span>` +
        (data.xlit ? `<span class="nb-word-xlit">${esc(data.xlit)}</span>` : "") +
        (data.kjv ? `<span class="nb-word-gloss">${esc(data.kjv)}</span>` : "");
      el.title = `${sn}${data.def ? " — " + String(data.def).replace(/<[^>]+>/g, "").slice(0, 220) : ""}`;
    });
  }

  // ── Ask Levi across notes (explicit, private-aware) ─────────
  let nbAskSelected = new Set();

  function bindNotesAsk() {
    document.getElementById("nb-ask-close")?.addEventListener("click", () => document.getElementById("nb-ask-modal")?.classList.add("hidden"));
    document.getElementById("nb-ask-search")?.addEventListener("input", renderNbAskList);
    document.getElementById("nb-ask-send")?.addEventListener("click", sendNotesAsk);
    document.getElementById("nb-ask-list")?.addEventListener("change", (e) => {
      const box = e.target.closest("[data-ask-note]");
      if (!box) return;
      if (box.checked) nbAskSelected.add(box.dataset.askNote);
      else nbAskSelected.delete(box.dataset.askNote);
      updateNbAskMeta();
    });
  }

  function openNotesAsk() {
    nbAskSelected = new Set();
    if (app.activeNotebook) nbAskSelected.add(app.activeNotebook);
    const search = document.getElementById("nb-ask-search");
    if (search) search.value = "";
    const modal = document.getElementById("nb-ask-modal");
    if (modal) modal.classList.remove("hidden");
    renderNbAskList();
    document.getElementById("nb-ask-prompt")?.focus();
  }

  function renderNbAskList() {
    const el = document.getElementById("nb-ask-list");
    if (!el) return;
    const q = String(document.getElementById("nb-ask-search")?.value || "").trim().toLowerCase();
    const notes = (app.notebooks || []).filter((n) => !q || `${n.title || ""}\n${notebookBody(n)}`.toLowerCase().includes(q));
    el.innerHTML = notes.length
      ? notes.map((nb) => {
          const priv = notebookPrivate(nb);
          return `<label class="nb-ask-row ${priv ? "private" : ""}">
            <input type="checkbox" data-ask-note="${esc(nb.id)}" ${nbAskSelected.has(nb.id) && !priv ? "checked" : ""} ${priv ? "disabled" : ""}>
            <span class="nb-ask-title">${priv ? '<span class="nb-lock">&#128274;</span>' : ""}${esc(nb.title || "Untitled note")}</span>
            <span class="nb-ask-snippet">${priv ? "private — never sent" : esc(notebookBody(nb).replace(/[#>*_`\[\]]/g, "").replace(/\s+/g, " ").trim().slice(0, 80)) || "empty"}</span>
          </label>`;
        }).join("")
      : '<div class="nb-panel-empty">No notes match.</div>';
    updateNbAskMeta();
  }

  function updateNbAskMeta() {
    const meta = document.getElementById("nb-ask-meta");
    if (!meta) return;
    const notes = [...nbAskSelected].map((id) => (app.notebooks || []).find((n) => n.id === id)).filter((n) => n && !notebookPrivate(n));
    const chars = notes.reduce((n, nb) => n + notebookBody(nb).length, 0);
    meta.textContent = `${notes.length} note${notes.length === 1 ? "" : "s"} selected · ${chars.toLocaleString()} chars · private excluded`;
  }

  function collectLinkedContext(notes) {
    const lines = [], seen = new Set();
    const add = (line) => { if (!seen.has(line)) { seen.add(line); lines.push(line); } };
    for (const nb of notes) {
      const body = notebookBody(nb);
      for (const m of body.matchAll(/\[\[([^\]]{3,160})\]\]/g)) {
        const raw = m[1].trim();
        if (/^highlight:/i.test(raw)) {
          const h = resolveHighlightEmbed(raw.slice(10).trim());
          if (h) add(`- Highlight [${h.ref || "—"}]: "${(h.text || "").slice(0, 300)}"${h.note ? ` — ${h.note.slice(0, 200)}` : ""}`);
        } else if (/^nb:/i.test(raw)) {
          const title = raw.slice(3).trim();
          const linked = (app.notebooks || []).find((n) => (n.title || "") === title);
          if (linked && !notebookPrivate(linked)) add(`- Linked note "${title}": ${notebookBody(linked).slice(0, 800)}`);
          else if (linked) add(`- Linked note "${title}" is private and was not included.`);
        } else if (/^[HG]\d/i.test(raw)) {
          add(`- Lexical embed ${raw.toUpperCase()}`);
        } else {
          const p = parseRef(raw);
          if (p?.book) {
            const txt = verseTextForRef(raw);
            if (txt) add(`- ${raw}: "${txt.slice(0, 300)}"`);
          }
        }
      }
    }
    return lines;
  }

  function buildNotesPrompt(notes, question, selection) {
    const linked = collectLinkedContext(notes);
    const budget = 24000;
    const share = Math.max(1200, Math.floor((budget - linked.join("\n").length) / Math.max(1, notes.length)));
    const blocks = notes.map((nb) => {
      const body = notebookBody(nb);
      const excerpt = (selection && selection.trim()) || body.slice(0, share);
      return `=== NOTE: ${nb.title || "Untitled note"} ===\n${excerpt}${body.length > excerpt.length ? "\n…[truncated]" : ""}\n=== END NOTE ===`;
    });
    const q = (question || "").trim() || "Connect these notes and surface what matters.";
    return [
      "I am explicitly sharing the notes below with you. Private notes are excluded. Keep the embedded references.",
      "Embed syntax in the notes: [[John 1:1]] verse, [[H7225]] word, [[nb:Title]] note, [[highlight:…]] highlight. Resolved context follows.",
      "",
      blocks.join("\n\n"),
      linked.length ? "Linked context resolved from embeds (read-only):\n" + linked.join("\n") : "",
      "",
      `Question: ${q}`,
    ].filter(Boolean).join("\n");
  }

  async function sendNotesAsk() {
    const notes = [...nbAskSelected]
      .map((id) => (app.notebooks || []).find((n) => n.id === id))
      .filter((nb) => nb && !notebookPrivate(nb));
    if (!notes.length) { toast("Select at least one non-private note"); return; }
    const question = document.getElementById("nb-ask-prompt")?.value?.trim() || "";
    const prompt = buildNotesPrompt(notes, question);
    document.getElementById("nb-ask-modal")?.classList.add("hidden");
    const right = document.getElementById("read-right");
    right?.classList.remove("hidden");
    right?.querySelector('.panel-tab[data-panel="chat"]')?.click();
    updateEnrichToggle();
    const cp = chatPanelNodes().find((c) => c.input === "rlevi-input") || chatPanelNodes()[0];
    const input = document.getElementById(cp.input);
    if (!input) return;
    input.value = prompt;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await sendLeviMessage(cp);
  }

  function renderNotebookPreview() {
    const nb = activeNotebook();
    const el = document.getElementById("nb-doc-preview");
    if (!el || !nb) return;
    el.innerHTML = mdToHtml(notebookBody(nb) || document.getElementById("nb-doc-editor")?.value || "");
    hydrateWordEmbeds(el);
    // Note highlights live in this document — wrap their text in the DOM so
    // matches survive linkified references and inline markup.
    const ref = notebookRef(nb);
    (app.highlights || []).filter((h) => h.ref === ref && (h.text || "").trim()).forEach((h) => {
      if (el.querySelector(`mark[data-hl-id="${h.id}"]`)) return;
      wrapTextInRoot(el, h.text.trim(), h.color || "gold", h.id);
    });
  }

  // Wrap the first occurrence of text across the preview's DOM (tolerates
  // nested links/spans), one mark per affected text node.
  function wrapTextInRoot(root, needle, color, id) {
    needle = String(needle || "").trim();
    if (!needle || !root) return false;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = []; let full = "", n;
    while ((n = walker.nextNode())) { nodes.push({ node: n, start: full.length }); full += n.nodeValue; }
    const idx = full.indexOf(needle);
    if (idx < 0) return false;
    const end = idx + needle.length;
    let wrapped = false;
    nodes.filter((x) => x.start < end && x.start + x.node.nodeValue.length > idx).forEach(({ node, start }) => {
      const s = Math.max(0, idx - start);
      const e = Math.min(node.nodeValue.length, end - start);
      if (e <= s) return;
      try {
        const range = document.createRange();
        range.setStart(node, s); range.setEnd(node, e);
        const mark = document.createElement("mark");
        mark.className = "hl-" + color;
        mark.dataset.hlId = id;
        range.surroundContents(mark);
        wrapped = true;
      } catch {}
    });
    return wrapped;
  }

  // ── Notebook context actions (right-click; no extra toolbar) ──
  function notebookSelection() {
    const editor = document.getElementById("nb-doc-editor");
    if (!editor || document.activeElement !== editor) return "";
    try { return editor.value.slice(editor.selectionStart, editor.selectionEnd); } catch { return ""; }
  }

  function refFromNotebookContext() {
    const sel = notebookSelection().trim();
    if (sel) { const p = parseRef(sel); if (p?.book) return sel; }
    const editor = document.getElementById("nb-doc-editor");
    if (!editor) return null;
    const upto = editor.value.slice(0, editor.selectionStart ?? 0);
    const line = upto.slice(upto.lastIndexOf("\n") + 1, (editor.value.indexOf("\n", editor.selectionStart ?? 0) + 1) || undefined).trim();
    const p = parseRef(line);
    return p?.book ? line : null;
  }

  function onNotebookContextMenu(e) {
    e.preventDefault();
    const editor = document.getElementById("nb-doc-editor");
    editor?.focus();
    const menu = document.getElementById("nb-ctx");
    if (!menu) return;
    const ref = refFromNotebookContext();
    nbCtxRef = ref;
    menu.querySelector('[data-nb-ctx="embed"]').disabled = !ref;
    menu.querySelector('[data-nb-ctx="ref"]').disabled = !ref;
    menu.style.left = Math.min(e.clientX, window.innerWidth - 220) + "px";
    menu.style.top = Math.min(e.clientY, window.innerHeight - 200) + "px";
    menu.classList.remove("hidden");
  }

  function hideNotebookContext() { document.getElementById("nb-ctx")?.classList.add("hidden"); }

  function bindNotebookContextMenu() {
    const menu = document.getElementById("nb-ctx");
    if (!menu || menu.dataset.bound) return;
    menu.dataset.bound = "1";
    menu.querySelectorAll("[data-nb-ctx]").forEach((btn) => btn.addEventListener("click", () => {
      const action = btn.dataset.nbCtx;
      hideNotebookContext();
      const sel = notebookSelection().trim();
      if (action === "embed") embedVerseInNotebook(nbCtxRef);
      else if (action === "ref") { if (nbCtxRef) openScriptureRef(nbCtxRef); }
      else if (action === "ask") askLeviAboutNotebook(sel);
      else if (action === "recall") sendSelectionToRecall(sel);
      else if (action === "highlight") highlightInNotebook(sel);
      else if (action === "copy") { if (sel) { navigator.clipboard?.writeText(sel).catch(() => fallbackCopy(sel)); toast("Copied"); } }
    }));
    document.addEventListener("pointerdown", (e) => { if (!e.target.closest("#nb-ctx")) hideNotebookContext(); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") hideNotebookContext(); });
  }

  function insertIntoNotebook(text) {
    const editor = document.getElementById("nb-doc-editor");
    if (!editor) return;
    const start = editor.selectionStart ?? editor.value.length;
    const end = editor.selectionEnd ?? start;
    editor.value = editor.value.slice(0, start) + text + editor.value.slice(end);
    editor.selectionStart = editor.selectionEnd = start + text.length;
    editor.focus();
    scheduleNotebookSave();
    updateNbCounts();
  }

  function embedVerseInNotebook(ref) {
    if (!ref) { toast("Select a reference like John 1:1"); return; }
    const p = parseRef(ref);
    const txt = verseTextForRef(ref);
    if (!p?.book) { toast("Not a reference"); return; }
    const label = `${p.book} ${p.chapter}:${p.verse}${p.verseEnd ? `-${p.verseEnd}` : ""}`;
    const block = txt ? `\n> ${txt}\n> — ${label}\n\n` : `\n${label}\n\n`;
    insertIntoNotebook(block);
    setNotebookMode("read");
  }

  // Reference routing across panels: from the center document a ref opens in
  // the LEFT panel; from either side panel it opens in the center reader.
  function activatePanel(side, tab) {
    const panel = document.getElementById(side === "left" ? "left-panel" : "read-right");
    if (!panel) return false;
    if (side === "left") {
      panel.classList.remove("collapsed");
      document.body.classList.remove("panel-closed");
      const toggle = document.getElementById("panel-toggle");
      if (toggle) toggle.textContent = "\u276E";
    } else {
      panel.classList.remove("hidden");
    }
    panel.querySelectorAll(".panel-tab").forEach((x) => x.classList.toggle("active", x.dataset.panel === tab));
    panel.querySelectorAll(":scope > .panel-content").forEach((c) => c.classList.toggle("active", c.dataset.panel === tab));
    if (side === "right") updateEnrichToggle();
    return true;
  }

  function openRefInPanel(ref, side) {
    const p = parseRef(ref);
    if (!p?.book || !app.bible || app.bible instanceof Promise) return false;
    if (!app.bible[p.book]?.[p.chapter]) return false;
    activatePanel(side, "scripture");
    app.book = p.book;
    openPanelChapter(p.chapter);
    const ch = document.getElementById(side === "left" ? "panel-reader-chapter" : "rpanel-reader-chapter");
    const row = ch?.querySelector(`.verse-row[data-verse="${p.verse}"]`);
    if (row) { row.classList.add("jumped"); row.scrollIntoView({ block: "center" }); setTimeout(() => row.classList.remove("jumped"), 2000); }
    return true;
  }

  function openScriptureRef(ref, host) {
    const p = parseRef(ref);
    if (!p?.book) { toast("Reference not found"); return; }
    if (host === "center" && openRefInPanel(ref, "left")) return;
    const search = document.getElementById("reader-search");
    if (search) search.value = ref;
    focus.setFocus("scripture");
    handleReaderEnter();
  }

  function openLeviWithPrompt(text) {
    const right = document.getElementById("read-right");
    if (right) {
      right.classList.remove("hidden");
      right.querySelector('.panel-tab[data-panel="chat"]')?.click();
      updateEnrichToggle();
    }
    const input = document.getElementById(right ? "rlevi-input" : "levi-input");
    if (input) { input.value = text; input.focus(); input.style.height = "auto"; input.style.height = Math.min(input.scrollHeight, 160) + "px"; }
    toast("Levi is ready — press Enter to send");
  }

  function askLeviAboutNotebook(selection) {
    const nb = activeNotebook();
    if (!nb) return;
    if (notebookPrivate(nb)) { toast("This notebook is private — Levi will not read it"); return; }
    const body = document.getElementById("nb-doc-editor")?.value || notebookBody(nb);
    const text = (selection || body).trim().slice(0, 4000);
    if (!text) { toast("Nothing to ask about"); return; }
    const prompt = buildNotesPrompt([nb], "What should I notice here?", selection || "");
    openLeviWithPrompt(prompt);
  }

  async function sendSelectionToRecall(selection) {
    const nb = activeNotebook();
    if (!nb) return;
    const text = (selection || notebookBody(nb)).trim();
    if (!text) { toast("Nothing to save"); return; }
    try {
      const rec = await window.RitualData.createFlashcard({
        kind: "note",
        front: nb.title || "Notebook",
        back: text.slice(0, 1200),
        sourceRef: `Note: ${nb.title || "Untitled"}`,
        tags: ["note"],
      });
      app.flashcards.unshift(rec);
      renderRecallCards();
      toast("Saved to Recall");
    } catch (err) { toast(err.message || "Failed — sign in first"); }
  }

  async function sendNotebookToRecall() {
    const nb = activeNotebook();
    if (!nb) return;
    await saveNotebookDoc(true);
    await sendSelectionToRecall("");
  }

  async function highlightInNotebook(selection) {
    const nb = activeNotebook();
    if (!nb) return;
    const text = (selection || notebookSelection()).trim();
    if (!text) { toast("Select text to highlight"); return; }
    const id = crypto.randomUUID ? crypto.randomUUID() : "hl-" + Date.now();
    const hl = { id, ref: notebookRef(nb), targetRef: notebookRef(nb), text, color: "gold", tags: ["note"], note: "", createdAt: Date.now() };
    app.highlights.push(hl);
    if (window.RitualData?.ready) window.RitualData.createHighlight({ id, ref: hl.ref, text, color: hl.color, tags: hl.tags, note: "" }).catch(() => {});
    renderRecallHighlights();
    setNotebookMode("read");
    toast("Highlighted — feeds Recall");
  }

  // ── Highlight note (a highlight IS a note) ──────────────────
  function bindNotebookHighlightNote() {
    const note = document.getElementById("hl-note");
    if (!note || note.dataset.bound) return;
    note.dataset.bound = "1";
    let timer = null;
    const persist = () => {
      const hl = hlEditId ? hlById(hlEditId) : null;
      if (!hl) return;
      hl.note = note.value;
      if (window.RitualData?.ready) window.RitualData.updateHighlight(hl.id, { note: hl.note }).catch(() => {});
    };
    note.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(persist, 700); });
    note.addEventListener("blur", persist);
  }

  // ── RECALL SUB-TABS ─────────────────────────────────────────
  function bindRecallSubtabs() {
    document.querySelectorAll(".recall-subtab").forEach((tab) => {
      tab.addEventListener("click", () => {
        document.querySelectorAll(".recall-subtab").forEach((t) => t.classList.remove("active"));
        document.querySelectorAll(".recall-section").forEach((s) => s.classList.remove("active"));
        tab.classList.add("active");
        const section = document.getElementById(`recall-${tab.dataset.recall}`);
        if (section) section.classList.add("active");
      });
    });
  }

  function bindRecallCardForm() {
    const form = document.getElementById("recall-card-form");
    if (form) form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const front = document.getElementById("recall-card-front")?.value?.trim();
      const back = document.getElementById("recall-card-back")?.value?.trim();
      if (!front || !back) return;
      try {
        const record = await window.RitualData.createFlashcard({ kind: "custom", front, back });
        app.flashcards.unshift(record);
        renderRecallCards();
        form.reset();
        toast("Card saved");
      } catch (err) { toast(err.message || "Failed"); }
    });
  }

  // ── STATUS ──────────────────────────────────────────────────
  async function checkStatus() {
    try {
      const res = await apiFetch("/api/status");
      if (res.ok) { const d = await res.json(); app.status = d; app.online = d.online !== false && d.generationAvailable !== false; }
      else app.online = false;
    } catch { app.online = false; }
  }

  // ── DATA LOADING ────────────────────────────────────────────
  async function loadStudyStores() {
    await Promise.all([
      loadCollection("notebooks", "/api/notebooks"),
      loadCollection("flashcards", "/api/flashcards"),
      loadCollection("highlights", "/api/highlights"),
      loadCollection("tags", "/api/tags"),
      loadCollection("quizzes", "/api/quizzes"),
      loadCollection("decks", "/api/decks"),
    ]);
    renderNotebookList();
    renderRecallWords();
    renderRecallCards();
    renderRecallHighlights();
    applyStoredHighlights();
    renderRecallStudies();
    renderRecallQuizzes();
    renderRecallDecks();
  }

  async function loadCollection(key, path) {
    // PowerSync-backed local reads (instant). These tables have no legacy
    // JSON API anymore — when sync isn't connected (signed out), stay empty.
    const tableMap = { notebooks: "notebooks", flashcards: "flashcards", highlights: "highlights", tags: "tags", decks: "decks" };
    const table = tableMap[key];
    if (table) {
      if (window.RitualData?.ready) {
        try { app[key] = await window.RitualData.listAll(table); return; } catch { app[key] = []; return; }
      }
      app[key] = [];
      return;
    }
    try { const d = await apiJson(path); app[key] = Array.isArray(d) ? d : []; } catch { app[key] = []; }
  }

  // ── RECALL RENDERERS ────────────────────────────────────────
  function wordCardLines(c) {
    // Structured lexical payload wins (human-readable, one field per line).
    const lx = typeof c.lexical === "object" && c.lexical ? c.lexical : null;
    if (lx && (lx.glosses || lx.meaning || lx.kjv || lx.domains || lx.sourceRef)) {
      const out = [];
      if (lx.glosses) out.push({ label: "meaning", html: lexiconHtml(lx.glosses) });
      else if (lx.meaning) out.push({ label: "meaning", html: lexiconHtml(lx.meaning) });
      if (lx.kjv) out.push({ label: "KJV", html: esc(lx.kjv) });
      if (lx.domains) out.push({ label: "domains", html: esc(lx.domains) });
      if (lx.sourceRef) out.push({ label: "at", html: esc(lx.sourceRef) });
      return out;
    }
    // Legacy joined string → parse live into lines (no DB migration).
    return String(c.back || "").split(/\s+-\s+/).map((t) => t.trim()).filter(Boolean)
      .map((t) => ({ label: "", html: lexiconHtml(t) }));
  }

  function wordCardBodyHtml(c) {
    return wordCardLines(c).map((l) =>
      `<div class="recall-word-line">${l.label ? `<span class="recall-word-label">${esc(l.label)}</span>` : ""}${l.html || ""}</div>`).join("");
  }

  function renderRecallWords() {
    const el = document.getElementById("recall-words-list");
    if (!el) return;
    const words = app.flashcards.filter((c) => c.kind === "word");
    if (!words.length) { el.innerHTML = '<div class="levi-empty">No saved word cards yet.</div>'; return; }
    el.innerHTML = words.map((c) => {
      const strongs = (typeof c.lexical === "object" && c.lexical) ? c.lexical.strongs : "";
      return `<div class="recall-card">
        <div class="recall-card-kicker">${esc(strongs || c.sourceRef || "")}</div>
        <div class="recall-card-title">${esc(c.front || "")}</div>
        <div class="recall-card-body recall-word-body">${wordCardBodyHtml(c)}</div>
      </div>`;
    }).join("");
  }

  function renderRecallCards() {
    const el = document.getElementById("recall-cards-list");
    if (!el) return;
    const cards = app.flashcards.filter((c) => c.kind !== "word");
    if (!cards.length) { el.innerHTML = '<div class="levi-empty">No flashcards yet.</div>'; return; }
    el.innerHTML = cards.map((c) => `<div class="recall-card">
      <div class="recall-card-kicker">${esc(c.kind || "card")}${c.sourceRef ? ` · ${esc(c.sourceRef)}` : ""}</div>
      <div class="recall-card-title">${esc(c.front || "")}</div>
      <div class="recall-card-body">${esc(c.back || "")}</div>
    </div>`).join("");
  }

  function renderRecallHighlights() {
    const el = document.getElementById("recall-highlights-list");
    if (!el) return;
    if (!app.highlights.length) { el.innerHTML = '<div class="levi-empty">No highlights yet.</div>'; return; }
    el.innerHTML = app.highlights.map((h) => {
      const tg = (h.tags || []).map((t) => `<span class="nb-entry-tag">${esc(t)}</span>`).join("");
      const noteRef = String(h.ref || "").startsWith("Note: ");
      return `<div class="recall-card ${noteRef ? "recall-card-note-link" : ""}" ${noteRef ? `data-note-ref="${esc(h.ref)}"` : ""} style="border-left:3px solid ${esc(h.color || "gold")}">
        <div class="recall-card-kicker">${esc(h.targetRef || h.ref || "")}${tg ? `<span class="recall-card-tags">${tg}</span>` : ""}</div>
        <div class="recall-card-body">${esc(h.text || "")}</div>
        ${h.note ? `<div class="recall-card-note">${esc(h.note)}</div>` : ""}
      </div>`;
    }).join("");
  }

  // Highlight embeds open their source (note/study/passage).
  document.addEventListener("click", (e) => {
    const el = e.target.closest(".nb-hl-embed");
    if (!el) return;
    e.stopPropagation();
    openHighlightSource(el.dataset.hlEmbed);
  });

  // Lexical embeds open the shared word tooltip.
  document.addEventListener("click", (e) => {
    const w = e.target.closest(".nb-word[data-word]");
    if (!w || !w.dataset.loaded || w.classList.contains("missing")) return;
    e.stopPropagation();
    hideTooltip();
    showTooltip(w);
  });

  // References inside generated content (studies/chat) route like a center doc.
  document.addEventListener("click", (e) => {
    const md = e.target.closest("[data-md-ref]");
    if (!md || md.classList.contains("nb-ref")) return;
    e.preventDefault();
    openScriptureRef(md.dataset.mdRef, "center");
  });

  // Clicking a note-highlight opens its notebook.
  document.addEventListener("click", (e) => {
    const card = e.target.closest("[data-note-ref]");
    if (!card) return;
    const title = card.dataset.noteRef.replace(/^Note:\s*/, "");
    const nb = (app.notebooks || []).find((n) => (n.title || "") === title);
    if (nb) openNotebook(nb.id);
    else toast("Notebook not found");
  });

  // ── RECALL: decks (deck builder + management) ──────────────────────────
  function renderRecallDecks() {
    const decks = app.decks || [];
    const statsEl = document.getElementById("recall-stats");
    if (statsEl) {
      if (decks.length) {
        const cards = decks.reduce((n, d) => n + (d.cards || []).length, 0);
        statsEl.textContent = `${decks.length} deck${decks.length === 1 ? "" : "s"} · ${cards} card${cards === 1 ? "" : "s"}`;
      } else {
        statsEl.textContent = "no decks yet";
      }
    }
    const html = decks.length
      ? decks.map((d) => {
          const srs = (d.config && d.config.srs) || {};
          const due = (d.cards || []).filter((c) => { const st = srs[`${c.type}:${c.ref}`]; return !st || !st.due || st.due <= Date.now(); }).length;
          return `<div class="recall-deck" data-deck-id="${esc(d.id)}">
          <div class="recall-deck-title">${esc(d.title)}</div>
          <div class="recall-deck-meta">${(d.cards || []).length} cards${due ? ` · <span class="recall-due">${due} due</span>` : ""}</div>
          <div class="recall-deck-actions">
            <button class="recall-btn" data-deck-edit="${esc(d.id)}" type="button">Edit</button>
            <button class="recall-btn gold" data-deck-recall="${esc(d.id)}" type="button">Recall</button>
            <button class="recall-btn danger" data-deck-delete="${esc(d.id)}" type="button">Delete</button>
          </div>
        </div>`;
        }).join("")
      : `<div class="recall-empty">
          <div class="recall-empty-title">Your recall deck is empty</div>
          <div class="recall-empty-sub">Create a deck, then pull in highlights, word cards, and verses from your study. Recall schedules them for you.</div>
          <button class="recall-btn primary" type="button" data-empty-newdeck>Create your first deck</button>
        </div>`;
    ["recall-decks", "panel-recall-decks", "rpanel-recall-decks"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.innerHTML = html;
    });
    document.querySelectorAll("[data-empty-newdeck]").forEach((b) => {
      if (b.dataset.bound) return;
      b.dataset.bound = "1";
      b.addEventListener("click", () => document.getElementById("recall-new-deck")?.click());
    });
  }

  function deckById(id) { return (app.decks || []).find((d) => d.id === id); }

  function cardLabel(c) {
    if (c.type === "highlight") {
      const h = app.highlights.find((x) => x.id === c.ref);
      return h ? `Highlight · ${h.ref || ""} · ${(h.text || "").slice(0, 40)}` : "Highlight (missing)";
    }
    if (c.type === "flashcard") {
      const f = app.flashcards.find((x) => x.id === c.ref);
      return f ? `Card · ${f.front || f.back || ""}` : "Card (missing)";
    }
    if (c.type === "verse") return `Verse · ${c.ref}`;
    return c.ref || "?";
  }

  function renderDeckCards(deck) {
    const el = document.getElementById("recall-editor-cards");
    if (!el) return;
    const cards = deck.cards || [];
    el.innerHTML = cards.length
      ? cards.map((c, i) => `<div class="recall-card-row">
          <span class="recall-card-label">${esc(cardLabel(c))}</span>
          <button class="recall-btn danger" data-card-remove="${i}" type="button">Remove</button>
        </div>`).join("")
      : '<div class="levi-empty">No cards yet — add some below.</div>';
    el.querySelectorAll("[data-card-remove]").forEach((b) => b.addEventListener("click", () => {
      deck.cards.splice(parseInt(b.dataset.cardRemove, 10), 1);
      saveDeck(deck); renderDeckCards(deck);
    }));
  }

  function addSearchMatches(q, ...fields) {
    q = String(q || "").trim().toLowerCase().replace(/^#/, "");
    if (!q) return true;
    return fields.join(" ").toLowerCase().includes(q);
  }

  function availableHighlights(deck) {
    const inDeck = new Set((deck.cards || []).filter((c) => c.type === "highlight").map((c) => c.ref));
    const q = app.recallSearch.highlights;
    return app.highlights.filter((h) => !inDeck.has(h.id) &&
      addSearchMatches(q, h.ref || "", h.text || "", (h.tags || []).join(" ")));
  }

  function availableFlashcards(deck) {
    const inDeck = new Set((deck.cards || []).filter((c) => c.type === "flashcard").map((c) => c.ref));
    const q = app.recallSearch.flashcards;
    return app.flashcards.filter((f) => !inDeck.has(f.id) &&
      addSearchMatches(q, f.kind || "", f.front || "", f.back || "", f.sourceRef || ""));
  }

  function renderAddHighlights(deck) {
    const el = document.getElementById("recall-add-highlights");
    if (!el) return;
    const avail = availableHighlights(deck);
    const hq = String(app.recallSearch.highlights || "").trim();
    el.innerHTML = avail.length
      ? avail.map((h) => `<div class="recall-add-row">
          <span class="recall-add-label">${esc(h.ref || "")} · ${esc((h.text || "").slice(0, 50))}${(h.tags || []).length ? ` · #${esc(h.tags.join(" #"))}` : ""}</span>
          <button class="recall-btn" data-add-highlight="${esc(h.id)}" type="button">Add</button>
        </div>`).join("")
      : `<div class="levi-empty">${hq ? "No highlights match." : "Every highlight is already in this deck."}</div>`;
    el.querySelectorAll("[data-add-highlight]").forEach((b) => b.addEventListener("click", () => {
      deck.cards.push({ type: "highlight", ref: b.dataset.addHighlight });
      saveDeck(deck); renderDeckCards(deck); renderAddHighlights(deck);
    }));
  }

  function renderAddFlashcards(deck) {
    const el = document.getElementById("recall-add-flashcards");
    if (!el) return;
    const avail = availableFlashcards(deck);
    const fq = String(app.recallSearch.flashcards || "").trim();
    el.innerHTML = avail.length
      ? avail.map((f) => `<div class="recall-add-row">
          <span class="recall-add-label">${esc(f.kind || "card")} · ${esc(f.front || f.back || "")}</span>
          <button class="recall-btn" data-add-flashcard="${esc(f.id)}" type="button">Add</button>
        </div>`).join("")
      : `<div class="levi-empty">${fq ? "No flashcards match." : "Every flashcard is already in this deck."}</div>`;
    el.querySelectorAll("[data-add-flashcard]").forEach((b) => b.addEventListener("click", () => {
      deck.cards.push({ type: "flashcard", ref: b.dataset.addFlashcard });
      saveDeck(deck); renderDeckCards(deck); renderAddFlashcards(deck);
    }));
  }

  function renderRecallEditor(deck) {
    const el = document.getElementById("recall-editor");
    if (!el) return;
    el.classList.remove("hidden");
    document.querySelector(".recall-workbench")?.classList.add("editing");
    const cfg = deckSrsConfig(deck);
    el.innerHTML = `
      <div class="recall-editor-head">
        <input id="recall-deck-title" class="recall-input" type="text" value="${esc(deck.title)}" placeholder="Deck title" spellcheck="false">
        <button id="recall-deck-save" class="recall-btn primary" type="button">Save</button>
        <button id="recall-deck-close" class="recall-btn" type="button">Done</button>
      </div>
      <div class="recall-editor-srs">
        <span class="recall-srs-label">SRS</span>
        <label>New/day <input data-srs="newPerDay" type="number" min="1" max="999" value="${cfg.newPerDay}"></label>
        <label>Ease <input data-srs="ease" type="number" min="1.3" max="4" step="0.05" value="${cfg.ease}"></label>
        <label>Max days <input data-srs="maxInterval" type="number" min="1" max="3650" value="${cfg.maxInterval}"></label>
      </div>
      <div class="recall-editor-cards" id="recall-editor-cards"></div>
      <div class="recall-editor-add">
        <div class="recall-add-section">
          <div class="recall-add-title"><span>Add highlights</span><button class="recall-btn" data-add-all-highlights type="button">Add all</button></div>
          <input class="recall-search" data-add-search="highlights" type="text" placeholder="Search text or #tag…" value="${esc(app.recallSearch.highlights)}" autocomplete="off" spellcheck="false">
          <div id="recall-add-highlights" class="recall-add-list"></div>
        </div>
        <div class="recall-add-section">
          <div class="recall-add-title"><span>Add flashcards</span><button class="recall-btn" data-add-all-flashcards type="button">Add all</button></div>
          <input class="recall-search" data-add-search="flashcards" type="text" placeholder="Search cards…" value="${esc(app.recallSearch.flashcards)}" autocomplete="off" spellcheck="false">
          <div id="recall-add-flashcards" class="recall-add-list"></div>
        </div>
        <div class="recall-add-section recall-add-wide">
          <div class="recall-add-title"><span>Add verse</span><span class="recall-coming">Notes — coming soon</span></div>
          <input id="recall-add-verse-input" class="recall-search" type="text" placeholder="Type a reference and press Enter (e.g. John 1:1)" autocomplete="off" spellcheck="false">
        </div>
      </div>`;
    document.getElementById("recall-deck-title").addEventListener("input", (e) => { deck.title = e.target.value; });
    document.getElementById("recall-deck-save").addEventListener("click", () => { saveDeck(deck); toast("Deck saved"); });
    document.getElementById("recall-deck-close").addEventListener("click", () => {
      el.classList.add("hidden");
      document.querySelector(".recall-workbench")?.classList.remove("editing");
    });
    el.querySelectorAll("[data-srs]").forEach((inp) => inp.addEventListener("change", () => {
      deck.config = deck.config || {};
      deck.config[inp.dataset.srs] = Number(inp.value);
      saveDeck(deck);
    }));
    el.querySelectorAll("[data-add-search]").forEach((inp) => inp.addEventListener("input", () => {
      app.recallSearch[inp.dataset.addSearch] = inp.value;
      if (inp.dataset.addSearch === "highlights") renderAddHighlights(deck); else renderAddFlashcards(deck);
    }));
    el.querySelector("[data-add-all-highlights]")?.addEventListener("click", () => {
      const avail = availableHighlights(deck);
      avail.forEach((h) => deck.cards.push({ type: "highlight", ref: h.id }));
      saveDeck(deck); renderDeckCards(deck); renderAddHighlights(deck);
      toast(`${avail.length} highlight${avail.length === 1 ? "" : "s"} added`);
    });
    el.querySelector("[data-add-all-flashcards]")?.addEventListener("click", () => {
      const avail = availableFlashcards(deck);
      avail.forEach((f) => deck.cards.push({ type: "flashcard", ref: f.id }));
      saveDeck(deck); renderDeckCards(deck); renderAddFlashcards(deck);
      toast(`${avail.length} card${avail.length === 1 ? "" : "s"} added`);
    });
    document.getElementById("recall-add-verse-input")?.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      const raw = e.target.value.trim();
      const p = parseHighlightRef(raw);
      if (!p) { toast("Use a reference like John 1:1"); return; }
      const book = app.books.find((b) => b.toLowerCase() === p.book.toLowerCase()) || app.books.find((b) => b.toLowerCase().startsWith(p.book.toLowerCase()));
      if (!book) { toast(`Unknown book: ${p.book}`); return; }
      const ref = `${book} ${p.chapter}:${p.vStart}${p.vEnd !== p.vStart ? `-${p.vEnd}` : ""}`;
      if ((deck.cards || []).some((c) => c.type === "verse" && c.ref === ref)) { toast("Verse already in deck"); return; }
      deck.cards.push({ type: "verse", ref });
      e.target.value = "";
      saveDeck(deck); renderDeckCards(deck);
      toast(`${ref} added`);
    });
    renderDeckCards(deck);
    renderAddHighlights(deck);
    renderAddFlashcards(deck);
  }

  async function saveDeck(deck) {
    if (window.RitualData?.ready) {
      try { await window.RitualData.updateDeck(deck.id, { title: deck.title, description: deck.description, config: deck.config, cards: deck.cards }); } catch {}
    }
    renderRecallDecks();
  }

  function bindRecall() {
    document.getElementById("recall-new-deck")?.addEventListener("click", async () => {
      if (!window.RitualData?.ready) { toast("Sign in to create decks"); return; }
      const d = await window.RitualData.createDeck({ title: "Untitled deck" });
      app.decks.unshift(d);
      renderRecallDecks();
      renderRecallEditor(d);
    });
    document.getElementById("recall-random")?.addEventListener("click", startRandomRecall);
    document.addEventListener("click", (e) => {
      const edit = e.target.closest("[data-deck-edit]");
      const del = e.target.closest("[data-deck-delete]");
      const recall = e.target.closest("[data-deck-recall]");
      if (edit) { const d = deckById(edit.dataset.deckEdit); if (d) { focus.setFocus("recall"); renderRecallEditor(d); } }
      else if (del) {
        const d = deckById(del.dataset.deckDelete);
        if (d && confirm(`Delete deck "${d.title}"?`)) {
          app.decks = app.decks.filter((x) => x.id !== d.id);
          if (window.RitualData?.ready) window.RitualData.deleteDeck(d.id).catch(() => {});
          renderRecallDecks();
        }
      } else if (recall) { startRecallSession(recall.dataset.deckRecall); }
    });
  }

  // ── RECALL: study session + SRS ─────────────────────────────
  const RECALL_SRS_DEFAULTS = { newPerDay: 20, ease: 2.5, maxInterval: 365 };
  let recallSession = null;

  function deckSrsConfig(deck) {
    const c = (deck && deck.config) || {};
    return {
      newPerDay: clamp(c.newPerDay ?? RECALL_SRS_DEFAULTS.newPerDay, 1, 999),
      ease: clamp(c.ease ?? RECALL_SRS_DEFAULTS.ease, 1.3, 4),
      maxInterval: clamp(c.maxInterval ?? RECALL_SRS_DEFAULTS.maxInterval, 1, 3650),
    };
  }

  // Deck entries are references to existing domain objects (highlights, cards,
  // verses) — resolve at session time so edits stay live everywhere.
  function resolveDeckCard(entry) {
    if (!entry || !entry.type) return null;
    const key = `${entry.type}:${entry.ref}`;
    if (entry.type === "flashcard") {
      const f = app.flashcards.find((x) => x.id === entry.ref);
      if (!f) return null;
      return {
        key, type: "flashcard", entry, sourceId: f.id, lexical: f.lexical || {}, isWord: f.kind === "word",
        kicker: `${f.kind || "card"}${f.sourceRef ? ` · ${f.sourceRef}` : ""}`,
        front: entry.front || f.front || "", back: entry.back || f.back || "",
      };
    }
    if (entry.type === "highlight") {
      const h = app.highlights.find((x) => x.id === entry.ref);
      if (!h) return null;
      return {
        key, type: "highlight", entry,
        kicker: `highlight${(h.tags || []).length ? ` · ${h.tags.join(", ")}` : ""}`,
        front: entry.front || h.ref || "Highlight", back: entry.back || h.text || "",
      };
    }
    if (entry.type === "verse") {
      let text = "";
      const p = parseHighlightRef(entry.ref || "");
      if (p && app.bible && !(app.bible instanceof Promise) && app.bible[p.book]?.[p.chapter]) {
        const vs = app.bible[p.book][p.chapter];
        for (let v = p.vStart; v <= p.vEnd; v++) if (vs[v]) text += (text ? " " : "") + vs[v];
      }
      return { key, type: "verse", entry, kicker: "verse", front: entry.front || entry.ref || "Verse", back: entry.back || text || "(text unavailable)" };
    }
    return null;
  }

  function startRecallSession(deckId) {
    const deck = deckById(deckId);
    if (!deck) return;
    const all = (deck.cards || []).map(resolveDeckCard).filter(Boolean);
    if (!all.length) { toast("Add cards to this deck first"); return; }
    const cfg = deckSrsConfig(deck);
    const srs = (deck.config && deck.config.srs) || {};
    const now = Date.now();
    let newLeft = cfg.newPerDay;
    const cards = all.filter((c) => {
      const st = srs[c.key];
      if (st) return !st.due || st.due <= now;
      if (newLeft <= 0) return false;
      newLeft--;
      return true;
    });
    if (!cards.length) cards.push(...all); // nothing due — let the user study anyway
    cards.sort((a, b) => {
      const da = srs[a.key]?.due || 0, db = srs[b.key]?.due || 0;
      if (da && db) return da - db;
      if (da) return -1;
      if (db) return 1;
      return 0;
    });
    recallSession = { deck, cards, idx: 0, flipped: false, correct: 0 };
    focus.setFocus("recall");
    const wb = document.querySelector(".recall-workbench");
    wb?.classList.remove("editing");
    wb?.classList.add("studying");
    renderRecallSession();
  }

  function startRandomRecall() {
    const pool = (app.decks || []).filter((d) => (d.cards || []).length);
    if (!pool.length) { toast("No decks with cards yet"); return; }
    startRecallSession(pool[Math.floor(Math.random() * pool.length)].id);
  }

  function endRecallSession() {
    recallSession = null;
    document.querySelector(".recall-workbench")?.classList.remove("studying");
    const el = document.getElementById("recall-session");
    if (el) { el.classList.add("hidden"); el.innerHTML = ""; }
    renderRecallDecks();
  }

  function recallBackHtml(c) {
    if (c.type === "flashcard" && c.isWord && !c.entry.back) {
      return wordCardBodyHtml({ lexical: c.lexical, back: c.back });
    }
    return esc(c.back);
  }

  function renderRecallSession() {
    const el = document.getElementById("recall-session");
    if (!el || !recallSession) return;
    const s = recallSession;
    const c = s.cards[s.idx];
    if (!c) return renderRecallDone();
    el.classList.remove("hidden");
    el.innerHTML = `
      <div class="recall-session-head">
        <button class="recall-btn" data-recall-act="exit" type="button">&larr; Decks</button>
        <div class="recall-session-title">${esc(s.deck.title || "Recall")}</div>
        <div class="recall-session-progress">${s.idx + 1} / ${s.cards.length}${s.correct ? ` · ${s.correct} right` : ""}</div>
      </div>
      <div class="recall-stage">
        <div class="recall-face ${s.flipped ? "flipped" : ""}" data-recall-act="flip">
          <div class="recall-face-kicker">${esc(c.kicker)}</div>
          <div class="recall-face-front" id="recall-face-front">${esc(c.front)}</div>
          <div class="recall-face-back ${s.flipped ? "" : "hidden"}" id="recall-face-back">${s.flipped ? recallBackHtml(c) : ""}</div>
        </div>
        <div class="recall-controls">
          ${s.flipped
            ? `<div class="recall-grade">
                <button class="recall-btn danger" data-recall-act="grade" data-grade="again" type="button">Again <kbd>1</kbd></button>
                <button class="recall-btn" data-recall-act="grade" data-grade="hard" type="button">Hard <kbd>2</kbd></button>
                <button class="recall-btn primary" data-recall-act="grade" data-grade="good" type="button">Good <kbd>3</kbd></button>
                <button class="recall-btn" data-recall-act="grade" data-grade="easy" type="button">Easy <kbd>4</kbd></button>
              </div>`
            : `<button class="recall-btn primary recall-flip-btn" data-recall-act="flip" type="button">Show answer <kbd>Space</kbd></button>`}
          <button class="recall-btn" data-recall-act="edit" type="button">Edit card</button>
        </div>
        <div class="recall-session-hint">${s.flipped ? "Grade yourself — scheduling saves to this deck." : "Recall the answer, then flip."}</div>
      </div>
      <div id="recall-777" class="recall-777" aria-hidden="true"><span>7</span><span>7</span><span>7</span></div>`;
  }

  function renderRecallDone() {
    const s = recallSession;
    const el = document.getElementById("recall-session");
    if (!s || !el) return;
    const total = s.cards.length, pct = total ? Math.round((s.correct / total) * 100) : 0;
    el.classList.remove("hidden");
    el.innerHTML = `<div class="recall-done">
      <div class="recall-done-num">${s.correct}<span>/${total}</span></div>
      <div class="recall-done-label">right this session</div>
      <div class="recall-done-sub">${pct}% · scheduling saved to “${esc(s.deck.title || "deck")}”</div>
      <div class="recall-done-actions">
        <button class="recall-btn primary" data-recall-act="restart" type="button">Study again</button>
        <button class="recall-btn" data-recall-act="exit" type="button">Back to decks</button>
      </div>
    </div>
    <div id="recall-777" class="recall-777" aria-hidden="true"><span>7</span><span>7</span><span>7</span></div>`;
  }

  function beginRecallEdit() {
    const s = recallSession;
    if (!s) return;
    const front = document.getElementById("recall-face-front");
    const back = document.getElementById("recall-face-back");
    if (!front || !back) return;
    const c = s.cards[s.idx];
    front.contentEditable = "true";
    back.contentEditable = "true";
    front.classList.add("editing");
    back.classList.add("editing");
    back.classList.remove("hidden");
    if (!back.innerHTML.trim() && c) back.innerHTML = recallBackHtml(c);
    s.flipped = true;
    s.editing = true;
    const controls = document.querySelector(".recall-controls");
    if (controls) {
      controls.innerHTML = `<button class="recall-btn primary" data-recall-act="save-edit" type="button">Save card <kbd>Enter</kbd></button>` +
        `<button class="recall-btn" data-recall-act="cancel-edit" type="button">Cancel <kbd>Esc</kbd></button>`;
    }
    front.focus();
  }

  async function saveRecallEdit() {
    const s = recallSession;
    if (!s) return;
    const c = s.cards[s.idx];
    const front = document.getElementById("recall-face-front");
    const back = document.getElementById("recall-face-back");
    const f = (front?.innerText || "").trim(), b = (back?.innerText || "").trim();
    if (!f || !b) { toast("Both sides need text"); return; }
    c.front = f;
    c.back = b;
    c.entry.front = f;
    c.entry.back = b;
    if (c.type === "flashcard") {
      const rec = app.flashcards.find((x) => x.id === c.sourceId);
      if (rec) { rec.front = f; rec.back = b; }
      if (window.RitualData?.ready) window.RitualData.updateFlashcard(c.sourceId, { front: f, back: b }).catch(() => {});
      renderRecallWords();
      renderRecallCards();
    } else {
      saveDeck(s.deck);
    }
    s.editing = false;
    renderRecallSession();
    toast("Card saved");
  }

  function gradeRecallCard(grade) {
    const s = recallSession;
    if (!s || !s.flipped) return;
    const c = s.cards[s.idx];
    if (!c) return;
    const cfg = deckSrsConfig(s.deck);
    s.deck.config = s.deck.config || {};
    const srs = s.deck.config.srs = s.deck.config.srs || {};
    const st = srs[c.key] || { ease: cfg.ease, interval: 0, reps: 0, lapses: 0, due: 0 };
    const now = Date.now();
    if (grade === "again") {
      st.interval = 0;
      st.lapses = (st.lapses || 0) + 1;
      st.ease = Math.max(1.3, (st.ease || cfg.ease) - 0.2);
    } else if (grade === "hard") {
      st.interval = Math.max(1, Math.round((st.interval || 0) * 1.2));
      st.ease = Math.max(1.3, (st.ease || cfg.ease) - 0.05);
    } else if (grade === "good") {
      st.interval = st.interval ? Math.max(2, Math.round(st.interval * (st.ease || cfg.ease))) : 1;
      st.reps = (st.reps || 0) + 1;
      s.correct++;
    } else if (grade === "easy") {
      st.interval = Math.max(2, Math.round((st.interval ? st.interval * (st.ease || cfg.ease) : 1) * 1.3));
      st.ease = Math.min(4, (st.ease || cfg.ease) + 0.15);
      st.reps = (st.reps || 0) + 1;
      s.correct++;
    }
    st.interval = Math.min(cfg.maxInterval, st.interval);
    st.due = now + st.interval * 86400000;
    st.last = now;
    srs[c.key] = st;
    saveDeck(s.deck);
    const correct = grade === "good" || grade === "easy";
    s.flipped = false;
    s.idx++;
    if (s.idx >= s.cards.length) renderRecallDone(); else renderRecallSession();
    if (correct) play777(); // after render — the overlay is recreated each card
  }

  // Golden slot-machine 777 — placeholder, modular: swap the markup/animation.
  function play777() {
    const el = document.getElementById("recall-777");
    if (!el) return;
    el.classList.remove("play");
    void el.offsetWidth;
    el.classList.add("play");
    clearTimeout(play777._t);
    play777._t = setTimeout(() => el.classList.remove("play"), 1900);
  }

  document.addEventListener("click", (e) => {
    const actEl = e.target.closest("[data-recall-act]");
    if (!actEl || !recallSession) return;
    if (actEl.dataset.recallAct === "flip" && e.target.closest("[contenteditable='true']")) return;
    const act = actEl.dataset.recallAct;
    if (act === "flip") {
      if (!recallSession.flipped) { recallSession.flipped = true; renderRecallSession(); }
    } else if (act === "grade") gradeRecallCard(actEl.dataset.grade);
    else if (act === "exit") endRecallSession();
    else if (act === "restart") startRecallSession(recallSession.deck.id);
    else if (act === "edit") beginRecallEdit();
    else if (act === "save-edit") saveRecallEdit();
    else if (act === "cancel-edit") { recallSession.editing = false; recallSession.flipped = true; renderRecallSession(); }
  });

  document.addEventListener("keydown", (e) => {
    if (!recallSession) return;
    if (e.target.closest && e.target.closest("input, textarea, [contenteditable='true']")) return;
    if (recallSession.editing) {
      if (e.key === "Escape") { e.preventDefault(); recallSession.editing = false; recallSession.flipped = true; renderRecallSession(); }
      return;
    }
    if (e.code === "Space") {
      e.preventDefault();
      if (!recallSession.flipped) { recallSession.flipped = true; renderRecallSession(); }
      return;
    }
    if (e.key === "Escape") { endRecallSession(); return; }
    if (!recallSession.flipped) return;
    const map = { "1": "again", "2": "hard", "3": "good", "4": "easy" };
    if (map[e.key]) { e.preventDefault(); gradeRecallCard(map[e.key]); }
  });

  // ── SETTINGS (master config UI) ────────────────────────────
  function renderSettings() {
    const body = document.getElementById("settings-body");
    if (!body) return;
    const dir = RITUAL_CONFIG.hebrewDirection === "rtl" ? "rtl" : "ltr";
    body.innerHTML = `
      <div class="auth-section">
        <div class="settings-row">
          <div class="settings-copy">
            <div class="settings-label">Hebrew text direction</div>
            <div class="settings-hint">Word order in the interlinear and word cards. Default is left-to-right for English readers.</div>
          </div>
          <div class="settings-seg" role="group" aria-label="Hebrew text direction">
            <button type="button" data-config-hebdir="ltr" class="${dir === "ltr" ? "active" : ""}">Left &rarr; Right</button>
            <button type="button" data-config-hebdir="rtl" class="${dir === "rtl" ? "active" : ""}">Right &rarr; Left</button>
          </div>
        </div>
        <div class="settings-note">More display settings will collect here.</div>
      </div>`;
    body.querySelectorAll("[data-config-hebdir]").forEach((b) => b.addEventListener("click", () => {
      setConfig("hebrewDirection", b.dataset.configHebdir);
      renderSettings();
    }));
  }

  function bindSettings() {
    const gear = document.getElementById("settings-button");
    if (!gear) return;
    const modal = document.createElement("div");
    modal.id = "settings-modal";
    modal.className = "auth-modal hidden";
    modal.innerHTML = `<div class="auth-card">
      <div class="auth-head"><span class="auth-title">Settings</span><button id="settings-close" class="auth-close" type="button" aria-label="Close">&times;</button></div>
      <div id="settings-body" class="auth-body"></div>
    </div>`;
    document.body.appendChild(modal);
    gear.addEventListener("click", () => { modal.classList.remove("hidden"); renderSettings(); });
    modal.querySelector("#settings-close").addEventListener("click", () => modal.classList.add("hidden"));
    renderSettings();
  }

  function renderRecallStudies() {
    ["panel-studies-list", "rpanel-studies-list"].forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    if (!studies.list.length) { el.innerHTML = '<div class="levi-empty">No generated studies yet.</div>'; return; }
    el.innerHTML = studies.list.slice().reverse().map((s) => `<div class="recall-card">
      <div class="recall-card-kicker">${esc(s.date || "")}</div>
      <div class="recall-card-title">${esc(s.title || s.id)}</div>
      ${s.query ? `<div class="recall-card-body">${esc(s.query)}</div>` : ""}
      <button class="recall-card-action nb-action-btn" type="button" data-study-open="${esc(s.id)}">Open</button>
    </div>`).join("");
    el.querySelectorAll("[data-study-open]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const study = studies.list.find((s) => s.id === btn.dataset.studyOpen);
        if (study) openStudy(study);
      });
    });
    });
  }

  function renderRecallQuizzes() {
    const el = document.getElementById("recall-quiz-panel");
    if (!el) return;
    if (!app.quiz) {
      el.innerHTML = '<div class="levi-empty">Start a review from saved cards.</div>';
      return;
    }
    const cards = app.quiz.cards || [];
    const card = cards[app.quizIndex];
    if (!card) {
      const stats = app.quiz.stats || {};
      el.innerHTML = `<div class="recall-card">
        <div class="recall-card-title">Review complete</div>
        <div class="recall-card-body">Again ${stats.again||0} · Hard ${stats.hard||0} · Good ${stats.good||0} · Easy ${stats.easy||0}</div>
      </div>`;
      return;
    }
    el.innerHTML = `<div class="recall-card">
      <div class="recall-card-kicker">${app.quizIndex+1}/${cards.length}${card.sourceRef ? ` · ${esc(card.sourceRef)}` : ""}</div>
      <div class="quiz-front">${esc(card.front || "")}</div>
      ${app.quizRevealed ? `<div class="quiz-back">${esc(card.back || "")}</div>` : ""}
      <div class="quiz-actions">
        ${app.quizRevealed
          ? '<button data-grade="again">Again</button><button data-grade="hard">Hard</button><button data-grade="good">Good</button><button data-grade="easy">Easy</button>'
          : '<button data-reveal>Reveal</button>'}
      </div>
    </div>`;
    const reveal = el.querySelector("[data-reveal]");
    if (reveal) reveal.addEventListener("click", () => { app.quizRevealed = true; renderRecallQuizzes(); });
    el.querySelectorAll("[data-grade]").forEach((btn) => {
      btn.addEventListener("click", () => gradeQuizCard(card.id, btn.dataset.grade));
    });
  }

  // ── QUIZ ────────────────────────────────────────────────────
  document.addEventListener("DOMContentLoaded", () => {
    const start = document.getElementById("recall-quiz-start");
    if (start) start.addEventListener("click", startQuiz);
  });

  async function startQuiz() {
    if (!app.flashcards.length) { toast("No flashcards to review"); return; }
    try {
      // Quiz sessions are local: shuffle the synced cards, self-review mode.
      app.quiz = { mode: "self-review", cards: [...app.flashcards].sort(() => Math.random() - 0.5).slice(0, 50), stats: {} };
      app.quizIndex = 0; app.quizRevealed = false;
      renderRecallQuizzes();
    } catch (err) { toast(err.message || "Quiz failed"); }
  }

  async function gradeQuizCard(cardId, grade) {
    if (!app.quiz) return;
    app.quiz.stats = app.quiz.stats || { total: app.quiz.cards?.length||0, again:0, hard:0, good:0, easy:0 };
    app.quiz.stats[grade] = (app.quiz.stats[grade]||0) + 1;
    const idx = app.flashcards.findIndex((c) => c.id === cardId);
    if (idx >= 0) {
      const old = app.flashcards[idx];
      const review = { ...(old.review||{}), lastReviewedAt: new Date().toISOString(), state: grade==="again"?"learning":"review", ease: grade==="easy"?2.8:grade==="hard"?2.2:old.review?.ease||2.5 };
      app.flashcards[idx] = { ...old, review };
      // review state stays local until flashcards gains srs columns server-side
    }
    app.quizIndex += 1; app.quizRevealed = false;
    renderRecallQuizzes();
  }

  // ── READER ──────────────────────────────────────────────────
  let readerDownVerse = null, readerDownX = 0, readerDownY = 0, readerDocEventsBound = false;

  function renderReaderShell() {
    const search = document.getElementById("reader-search");
    search.addEventListener("input", handleReaderSearch);
    search.addEventListener("keydown", (e) => { if (e.key === "Enter") handleReaderEnter(); });
    document.getElementById("enrich-ask").addEventListener("click", askLeviVerse);
    document.getElementById("enrich-prev").addEventListener("click", () => moveEnrichmentVerse(-1));
    document.getElementById("enrich-next").addEventListener("click", () => moveEnrichmentVerse(1));
    document.getElementById("lenrich-ask")?.addEventListener("click", askLeviVerse);
    document.getElementById("lenrich-prev")?.addEventListener("click", () => moveEnrichmentVerse(-1));
    document.getElementById("lenrich-next")?.addEventListener("click", () => moveEnrichmentVerse(1));
    document.getElementById("reader-prev-chapter").addEventListener("click", () => moveReaderChapter(-1));
    document.getElementById("reader-next-chapter").addEventListener("click", () => moveReaderChapter(1));
    document.getElementById("reader-copy-chapter").addEventListener("click", copyCurrentChapter);
  }

  function parseRef(input) {
    const raw = String(input).trim();
    if (!raw || !app.bible) return { book: null, chapter: null, verse: null, verseEnd: null, candidates: [] };
    const m = raw.match(/^(\d?\s*[a-z]+(?:\s+of\s+[a-z]+)?)\s*(\d+)?(?:\s*:\s*(\d+)(?:\s*-\s*(\d+))?)?$/i);
    if (!m) { const lo = raw.toLowerCase(); return { book: null, chapter: null, verse: null, verseEnd: null, candidates: app.books.filter((b) => b.toLowerCase().includes(lo)) }; }
    const bookPart = m[1].replace(/\s+/g, " ").trim().toLowerCase();
    const chapter = m[2] || null, verse = m[3] || null, verseEnd = m[4] || null;
    if (ALIASES[bookPart]) return { book: ALIASES[bookPart], chapter, verse, verseEnd, candidates: [ALIASES[bookPart]] };
    const matches = new Set();
    for (const [alias, bk] of Object.entries(ALIASES)) { if (alias.startsWith(bookPart)) matches.add(bk); }
    for (const bk of app.books) { if (bk.toLowerCase().startsWith(bookPart)) matches.add(bk); }
    const candidates = [...matches];
    return { book: candidates.length === 1 ? candidates[0] : null, chapter, verse, verseEnd, candidates };
  }

  // Book match for the shelf. Numeral-led queries key off the digit
  // ("3" -> 3 John); name-led queries ignore leading numerals
  // ("joh" -> John + 1/2/3 John); <=2 letters is a first-letter bucket.
  function strippedBookName(b) { return b.toLowerCase().replace(/^[123]\s+/, ""); }
  function bookMatch(q, b) {
    q = q.toLowerCase(); const n = b.toLowerCase();
    if (/^\d/.test(q)) return n.startsWith(q);
    const s = strippedBookName(b);
    if (q.length <= 2) return s[0] === q[0];
    return s.startsWith(q);
  }

  function handleReaderSearch() {
    const raw = document.getElementById("reader-search").value.trim();
    const p = parseRef(raw);
    const q = raw.toLowerCase();
    if (p.book) { showBooks([p.book]); return; }
    if (!q) { showBooks(null); return; }
    showBooks(app.books.filter((b) => bookMatch(q, b)));
  }
  function handleReaderEnter() {
    const s = document.getElementById("reader-search"), p = parseRef(s.value);
    if (p.candidates.length === 1 && !p.book) p.book = p.candidates[0];
    if (!p.book) return;
    if (p.chapter && p.verse) {
      if (!app.bible[p.book]?.[p.chapter]) return;
      app.book = p.book; openReaderChapter(p.chapter);
      const t = document.getElementById(`v-${p.verse}`);
      if (t) { t.classList.add("jumped"); t.scrollIntoView({ behavior: "smooth", block: "center" }); setTimeout(() => t.classList.remove("jumped"), 2000); }
    } else if (p.chapter) { app.book = p.book; openReaderChapter(p.chapter); }
    else selectBook(p.book);
  }

  // Shared book-grid renderer — the left panel and center reader are the same
  // workspace at two widths; one renderer, one matcher, zero drift.
  function renderBookGrid(gridEl, books, onPick) {
    gridEl.innerHTML = "";
    books.forEach((bk) => {
      const t = document.createElement("div");
      t.className = "reader-tile";
      t.textContent = bk;
      t.addEventListener("click", () => onPick(bk));
      gridEl.appendChild(t);
    });
  }

  function showBooks(filter) {
    app.book = null; app.chapter = null;
    const grid = document.getElementById("reader-grid"), ch = document.getElementById("reader-chapter");
    grid.style.display = ""; grid.className = "reader-grid"; ch.className = "reader-chapter"; ch.innerHTML = ""; grid.innerHTML = "";
    updateReaderBreadcrumb(); updateReaderChapterNav();
    // null = all books; array = exact candidate set; string = substring
    const books = !filter
      ? app.books
      : Array.isArray(filter)
        ? filter
        : app.books.filter((b) => b.toLowerCase().includes(String(filter).toLowerCase()));
    renderBookGrid(grid, books, selectBook);
  }

  function selectBook(book) {
    app.book = book; app.chapter = null;
    const grid = document.getElementById("reader-grid"), ch = document.getElementById("reader-chapter");
    grid.style.display = ""; grid.className = "reader-grid numbers"; ch.className = "reader-chapter"; ch.innerHTML = ""; grid.innerHTML = "";
    updateReaderBreadcrumb(); updateReaderChapterNav();
    Object.keys(app.bible[book]).forEach((c) => { const t = document.createElement("div"); t.className = "reader-tile"; t.textContent = c; t.addEventListener("click", () => openReaderChapter(c)); grid.appendChild(t); });
  }

  function openReaderChapter(chapter) {
    app.chapter = String(chapter);
    const grid = document.getElementById("reader-grid"), ch = document.getElementById("reader-chapter");
    grid.style.display = "none"; ch.innerHTML = ""; ch.className = "reader-chapter active"; updateReaderBreadcrumb();
    const verses = app.bible[app.book][chapter], keys = Object.keys(verses);
    const title = document.createElement("div"); title.className = "reader-chapter-title"; title.textContent = `${app.book} ${chapter}`; ch.appendChild(title);
    const tileBar = document.createElement("div"); tileBar.className = "reader-grid numbers verse-tiles";
    keys.forEach((v) => { const t = document.createElement("div"); t.className = "reader-tile"; t.textContent = v; t.addEventListener("click", () => { const el = document.getElementById(`v-${v}`); if (el) { el.classList.add("jumped"); el.scrollIntoView({ behavior: "smooth", block: "center" }); setTimeout(() => el.classList.remove("jumped"), 2000); } }); tileBar.appendChild(t); });
    ch.appendChild(tileBar);
    const vl = document.createElement("div"); vl.id = "verse-list";
    keys.forEach((v) => { const r = document.createElement("div"); r.className = "verse-row"; r.dataset.verse = v; r.id = `v-${v}`; r.innerHTML = `<span class="verse-num">${v}</span><span class="verse-body">${esc(verses[v])}</span>`; vl.appendChild(r); });
    ch.appendChild(vl);
    vl.addEventListener("pointerdown", onReaderMouseDown);
    if (!readerDocEventsBound) { document.addEventListener("pointermove", onReaderMouseMove); document.addEventListener("pointerup", onReaderMouseUp); readerDocEventsBound = true; }
    document.getElementById("reader-search").value = `${app.book} ${chapter}`;
    updateReaderChapterNav();
    applyStoredHighlights();
  }

  function updateReaderBreadcrumb() {
    const bc = document.getElementById("reader-breadcrumb"); bc.innerHTML = "";
    const home = document.createElement("span"); home.textContent = "Books"; home.addEventListener("click", () => { document.getElementById("reader-search").value = ""; showBooks(); }); bc.appendChild(home);
    if (app.book) { bc.appendChild(document.createTextNode(" \u203a ")); const bs = document.createElement("span"); bs.textContent = app.book; bs.addEventListener("click", () => selectBook(app.book)); bc.appendChild(bs); }
    if (app.chapter) { bc.appendChild(document.createTextNode(" \u203a ")); const cs = document.createElement("span"); cs.textContent = `Chapter ${app.chapter}`; bc.appendChild(cs); }
  }

  function getAdjacentChapter(dir) {
    if (!app.book || !app.chapter || !app.bible) return null;
    const bi = app.books.indexOf(app.book), chs = sortedNumberKeys(app.bible[app.book]), ci = chs.indexOf(String(app.chapter));
    if (bi < 0 || ci < 0) return null;
    const same = chs[ci + dir]; if (same) return { book: app.book, chapter: same };
    const next = app.books[bi + dir]; if (!next) return null;
    const nc = sortedNumberKeys(app.bible[next]);
    return { book: next, chapter: dir > 0 ? nc[0] : nc[nc.length - 1] };
  }

  function updateReaderChapterNav() {
    const nav = document.getElementById("reader-chapter-nav"), prev = document.getElementById("reader-prev-chapter"), next = document.getElementById("reader-next-chapter");
    if (!nav) return;
    const has = !!(app.book && app.chapter); nav.hidden = !has;
    if (!has) return;
    prev.disabled = !getAdjacentChapter(-1); next.disabled = !getAdjacentChapter(1);
  }

  function moveReaderChapter(dir) {
    const t = getAdjacentChapter(dir); if (!t) return;
    app.book = t.book; openReaderChapter(t.chapter); closeEnrichment();
    const l = document.getElementById("read-left"); if (l) l.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function copyCurrentChapter() {
    if (!app.book || !app.chapter) return;
    const vs = app.bible[app.book][app.chapter], keys = sortedNumberKeys(vs), ref = `${app.book} ${app.chapter}`;
    const out = `${ref}\n\n${keys.map((k) => `${k}. ${vs[k]}`).join("\n")}`;
    try { await navigator.clipboard.writeText(out); } catch { fallbackCopy(out); }
    toast(`Copied ${ref}`);
  }

  // ── Re-apply persisted highlights after a chapter renders ──────────────
  // Loaded highlights carry { ref, text, color, tags } but not char offsets,
  // so replay matches by content: whole-verse spans re-wrap every verse body
  // whose text appears inside the highlight; a single-verse fragment re-wraps
  // the first exact occurrence. Cross-verse partials stay in the recall list.
  function parseHighlightRef(ref) {
    const m = String(ref || "").match(/^(.+?)\s+(\d+):(\d+)(?:-(\d+))?$/);
    if (!m) return null;
    return { book: m[1].trim(), chapter: m[2], vStart: parseInt(m[3], 10), vEnd: parseInt(m[4] || m[3], 10) };
  }

  function wrapBodyWithMark(body, color, id) {
    if (body.querySelector("mark")) return;
    const mark = document.createElement("mark");
    mark.className = "hl-" + color;
    mark.dataset.hlId = id;
    mark.textContent = body.textContent;
    body.textContent = "";
    body.appendChild(mark);
  }

  function wrapFragmentWithMark(body, text, color, id) {
    if (body.querySelector("mark")) return;
    const bt = body.textContent;
    const needle = String(text || "").replace(/\s+/g, " ").trim();
    if (!needle) return;
    const idx = bt.replace(/\s+/g, " ").indexOf(needle);
    if (idx < 0) return;
    const mark = document.createElement("mark");
    mark.className = "hl-" + color;
    mark.dataset.hlId = id;
    mark.textContent = bt.slice(idx, idx + needle.length);
    body.textContent = "";
    body.appendChild(document.createTextNode(bt.slice(0, idx)));
    body.appendChild(mark);
    body.appendChild(document.createTextNode(bt.slice(idx + needle.length)));
  }

  function applyStoredHighlights() {
    if (!(app.highlights && app.highlights.length)) return;
    const verseList = document.getElementById("verse-list");
    if (!verseList) return;
    for (const h of app.highlights) {
      const p = parseHighlightRef(h.ref || h.targetRef || "");
      if (!p || p.book !== app.book || String(p.chapter) !== String(app.chapter)) continue;
      const rows = [];
      for (let v = p.vStart; v <= p.vEnd; v++) {
        const row = verseList.querySelector(`.verse-row[data-verse="${v}"]`);
        if (!row) break;
        rows.push(row);
      }
      if (!rows.length) continue;
      const hlText = String(h.text || "").replace(/\s+/g, " ").trim();
      const bodies = rows.map((r) => r.querySelector(".verse-body")).filter(Boolean);
      const allContained = bodies.length && bodies.every((b) => {
        const bt = (b.textContent || "").replace(/\s+/g, " ").trim();
        return bt && hlText.includes(bt);
      });
      if (allContained) {
        bodies.forEach((b) => wrapBodyWithMark(b, h.color, h.id));
      } else if (bodies.length === 1) {
        wrapFragmentWithMark(bodies[0], h.text, h.color, h.id);
      }
    }
    applyIlbHighlights();
    tintEnrichmentChips();
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // REFERENCE MAKER — skeleton only, NOT executed (owner: operator / Emet).
  // Once the compiled manuscript + its own chunk scheme exist, uncomment and
  // wire in. General and barebones on purpose: nothing here assumes KJV book
  // names or verse numbers — the scheme is DATA (config); the builder is dumb;
  // the parser round-trips. Example idents: "Hab:123" (Hab 1:23) or a range
  // "Hab:123-144".
  //
  // Copy-paste goal: grab the ref/range and quote the text BEFORE it —
  //   Hab:123 "the text of the chunk…"
  // ═══════════════════════════════════════════════════════════════════════════
  /*
  const REF_SCHEME = {
    // Canonical short keys per book — swap in Emet's map when the chunks land.
    abbr: { Habakkuk: "Hab", John: "Jhn" },
    prefix: "",          // optional scheme prefix, e.g. "emet." for the compiled ms
    sep: ":",            // between book and location
    chrSep: "",          // between chapter and verse — "" yields "Hab:123"
    rangeSep: "-",
    quote: { open: '"', close: '"' },
  };

  // Build a canonical reference from a chunk address.
  // `chunk` = whatever the Emet chunker emits, kept minimal:
  //   { book, chapter, verse?, verseEnd?, text? }
  function buildReference(chunk) {
    let s = REF_SCHEME.prefix + (REF_SCHEME.abbr[chunk.book] || chunk.book) + REF_SCHEME.sep + chunk.chapter;
    if (chunk.verse != null) {
      s += REF_SCHEME.chrSep + chunk.verse;
      if (chunk.verseEnd != null && chunk.verseEnd !== chunk.verse) s += REF_SCHEME.rangeSep + chunk.verseEnd;
    }
    return s;
  }

  // Round-trip: parse a canonical reference back into a chunk address.
  // Needed when search-by-reference / deep-linking lands. With chrSep="" the
  // verse digits ride the chapter ("Hab:123" -> chapter 1, verse 23), so the
  // caller supplies the chapter's verse-count to disambiguate the split.
  function parseReference(ref, verseCountHint) {
    const base = String(ref).slice(REF_SCHEME.prefix.length);
    const si = base.indexOf(REF_SCHEME.sep);
    const bookPart = base.slice(0, si), locPart = base.slice(si + 1);
    const abbrToBook = Object.fromEntries(Object.entries(REF_SCHEME.abbr).map(([k, v]) => [v, k]));
    let chapter = locPart, verse, verseEnd;
    if (REF_SCHEME.chrSep) {
      const cp = locPart.split(REF_SCHEME.chrSep);
      chapter = cp[0];
      const range = cp[1] ? cp[1].split(REF_SCHEME.rangeSep) : [];
      if (range.length) { verse = range[0]; if (range[1]) verseEnd = range[1]; }
    } else if (verseCountHint != null && locPart.length > String(verseCountHint).length) {
      verse = locPart.slice(String(verseCountHint).length);
      chapter = locPart.slice(0, String(verseCountHint).length);
    }
    return { book: abbrToBook[bookPart] || bookPart, chapter, verse, verseEnd };
  }

  // Copy-paste hook: given a selection (or a chunk), produce
  //   Hab:123 "the chunk text"
  // with the ref FIRST and the quoted text after.
  function grabRefAndQuote(selection, chunk) {
    const ref = buildReference(chunk);
    const text = (selection && selection.toString ? selection.toString() : "") || chunk.text || "";
    return ref + " " + REF_SCHEME.quote.open + text + REF_SCHEME.quote.close;
  }

  // ── Wire-in point (uncomment when Emet chunks land):
  // document.getElementById("hl-copy")?.addEventListener("click", () => {
  //   const desc = describeSelection(hlRange);
  //   const out = grabRefAndQuote(hlRange, { book: app.book, chapter: app.chapter,
  //     verse: desc.start && desc.start.verse, verseEnd: desc.end && desc.end.verse });
  //   if (navigator.clipboard?.writeText) navigator.clipboard.writeText(out).catch(() => fallbackCopy(out));
  //   else fallbackCopy(out);
  // });
  */

  function onReaderMouseDown(e) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const row = e.target.closest(".verse-row"); if (!row) return;
    if (e.target.closest && e.target.closest(".verse-body mark[data-hl-id]")) return; // highlight click-to-edit, not enrichment
    if (e.ctrlKey || e.metaKey) { copyVerses(parseInt(row.dataset.verse), parseInt(row.dataset.verse)); return; }
    // No preventDefault: the browser runs native text selection so arbitrary
    // sub-verse ranges can be highlighted. Track the press for click-to-open.
    readerDownVerse = parseInt(row.dataset.verse);
    readerDownX = e.clientX; readerDownY = e.clientY;
  }
  function onReaderMouseMove() { /* native selection handles dragging now */ }
  function onReaderMouseUp(e) {
    // A non-collapsed text selection inside the verse list = a highlight range.
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed && sel.rangeCount > 0) {
      const r = sel.getRangeAt(0);
      const vlist = document.getElementById("verse-list");
      const ilbList = document.getElementById("ilb-list");
      const scEl = r.startContainer.nodeType === 3 ? r.startContainer.parentElement : r.startContainer;
      const ecEl = r.endContainer.nodeType === 3 ? r.endContainer.parentElement : r.endContainer;
      if (vlist && vlist.contains(scEl) && vlist.contains(ecEl) && r.toString().trim()) {
        readerDownVerse = null;
        showHighlightBar(r);
        return;
      }
      if (ilbList && ilbList.contains(scEl) && ilbList.contains(ecEl) && r.toString().trim()) {
        readerDownVerse = null;
        showHighlightBar(r);
        return;
      }
      // Side-panel enrichment interlinear selections (left or right).
      if (r.toString().trim() && scEl?.closest?.(".interlinear-words") && ecEl?.closest?.(".interlinear-words") &&
          scEl.closest(".enrich-inner") && ecEl.closest(".enrich-inner")) {
        readerDownVerse = null;
        showHighlightBar(r);
        return;
      }
      // Studies: selections become highlights anchored to the study.
      const studyRoot = document.getElementById("study-focus-content");
      if (studyRoot && scEl && ecEl && studyRoot.contains(scEl) && studyRoot.contains(ecEl) && r.toString().trim()) {
        readerDownVerse = null;
        showHighlightBar(r);
        return;
      }
    }
    // Otherwise a plain click (no drag) opens enrichment for that verse.
    if (readerDownVerse != null) {
      const dx = e ? Math.abs(e.clientX - readerDownX) : 0, dy = e ? Math.abs(e.clientY - readerDownY) : 0;
      if (dx <= 6 && dy <= 6) openEnrichment(app.book, app.chapter, String(readerDownVerse));
      readerDownVerse = null;
    }
  }
  function clearReaderSelection() {
    readerDownVerse = null;
    document.getElementById("reader-chapter")?.querySelectorAll(".verse-row").forEach((r) => r.classList.remove("selected", "sel-first", "sel-last"));
    window.getSelection()?.removeAllRanges?.();
  }

  // ── READER TEXT HIGHLIGHT (sub-verse ranges for the Highlights feature) ──
  // WIP: highlighting is disabled. Flip to true to re-enable the floating
  // highlight bar + storage (single-click enrichment still works either way).
  const HIGHLIGHTS_ENABLED = true;
  let hlRange = null;      // pending NEW highlight (a DOM selection range)
  let hlEditId = null;     // id of the highlight currently being edited

  function cleanTags(tags) { return (tags || []).map((t) => String(t).trim()).filter(Boolean); }
  function hlById(id) { return app.highlights.find((h) => h.id === id); }

  function setMarkColor(id, color) {
    document.querySelectorAll(`.verse-body mark[data-hl-id="${id}"], .ilb-word[data-hl-id="${id}"], .iw-float[data-hl-id="${id}"], .nb-doc-preview mark[data-hl-id="${id}"], .nb-panel-note mark[data-hl-id="${id}"], .study-focus-content mark[data-hl-id="${id}"]`).forEach((m) => {
      m.classList.forEach((c) => { if (c.startsWith("hl-")) m.classList.remove(c); });
      m.classList.add("hl-" + color);
    });
  }

  function removeMark(id) {
    document.querySelectorAll(`.verse-body mark[data-hl-id="${id}"]`).forEach((m) => {
      const p = m.parentNode;
      if (p) { p.replaceChild(document.createTextNode(m.textContent), m); p.normalize(); }
    });
    document.querySelectorAll(`.ilb-word[data-hl-id="${id}"], .iw-float[data-hl-id="${id}"], .nb-doc-preview mark[data-hl-id="${id}"], .nb-panel-note mark[data-hl-id="${id}"], .study-focus-content mark[data-hl-id="${id}"]`).forEach((w) => {
      w.classList.forEach((c) => { if (c.startsWith("hl-")) w.classList.remove(c); });
      delete w.dataset.hlId;
    });
  }

  function verseAnchorAt(node, offset) {
    const el = node.nodeType === 3 ? node.parentElement : node;
    const row = el?.closest ? el.closest(".verse-row") : null;
    if (!row) return null;
    const body = row.querySelector(".verse-body");
    let charOffset = 0;
    if (body) {
      let n = node, o = offset;
      if (!body.contains(node)) { n = body; o = body.textContent.length; }
      try {
        const rr = document.createRange();
        rr.selectNodeContents(body);
        rr.setEnd(n, o);
        charOffset = rr.toString().length;
      } catch { charOffset = 0; }
    }
    return { verse: row.dataset.verse, offset: charOffset };
  }

  function describeSelection(range) {
    const start = verseAnchorAt(range.startContainer, range.startOffset);
    const end = verseAnchorAt(range.endContainer, range.endOffset);
    const text = range.toString();
    let ref = "";
    if (app.book && app.chapter && start) {
      ref = `${app.book} ${app.chapter}:${start.verse}` + (end && end.verse !== start.verse ? `-${end.verse}` : "");
    }
    return { start, end, text, ref };
  }

  // Selections inside the center interlinear are verse-anchored highlights.
  function selectionInIlb(range) {
    const list = document.getElementById("ilb-list");
    if (!list || !ilbRef) return null;
    const elOf = (n) => (n.nodeType === 3 ? n.parentElement : n);
    const sc = elOf(range.startContainer), ec = elOf(range.endContainer);
    if (!sc || !ec || !list.contains(sc) || !list.contains(ec)) return null;
    const verseEl = sc.closest(".ilb-verse");
    const vn = verseEl?.dataset.verse || verseEl?.querySelector(".ilb-vnum")?.textContent?.trim();
    if (!vn) return null;
    return { verse: vn, ref: `${ilbRef.book} ${ilbRef.chapter}:${vn}` };
  }

  // Selections inside a rendered study anchor to that study's title.
  function selectionInStudy(range) {
    const root = document.getElementById("study-focus-content");
    if (!root || !studies.active) return null;
    const elOf = (n) => (n.nodeType === 3 ? n.parentElement : n);
    const sc = elOf(range.startContainer), ec = elOf(range.endContainer);
    if (!sc || !ec || !root.contains(sc) || !root.contains(ec)) return null;
    return { ref: `Study: ${studies.active.title || studies.active.id}` };
  }

  // Selections inside a side-panel enrichment interlinear anchor to the verse
  // that panel is currently showing.
  function selectionInEnrich(range) {
    if (!enrichState.book || !enrichState.verse) return null;
    const elOf = (n) => (n.nodeType === 3 ? n.parentElement : n);
    const sc = elOf(range.startContainer), ec = elOf(range.endContainer);
    const wrapS = sc?.closest?.(".interlinear-words"), wrapE = ec?.closest?.(".interlinear-words");
    if (!wrapS || !wrapE) return null;
    const inPanel = wrapS.closest(".enrich-inner") && wrapE.closest(".enrich-inner");
    if (!inPanel) return null;
    return { verse: enrichState.verse, ref: `${enrichState.book} ${enrichState.chapter}:${enrichState.verse}` };
  }

  function tintIlbChip(btn, id, color) {
    btn.dataset.hlId = id;
    btn.classList.forEach((c) => { if (c.startsWith("hl-")) btn.classList.remove(c); });
    btn.classList.add("hl-" + color);
  }

  function tintIlbRange(range, id, color) {
    document.querySelectorAll("#ilb-list .ilb-word, .enrich-inner .iw-float").forEach((btn) => {
      let hit = false;
      try { hit = range.intersectsNode(btn); } catch {}
      if (hit) tintIlbChip(btn, id, color);
    });
  }

  // Re-tint side-panel enrichment chips for the verse currently on show.
  function tintEnrichmentChips() {
    if (!enrichState.book || !enrichState.verse) return;
    const ref = `${enrichState.book} ${enrichState.chapter}:${enrichState.verse}`;
    document.querySelectorAll(".enrich-inner .iw-float").forEach((fw) => {
      fw.classList.forEach((c) => { if (c.startsWith("hl-")) fw.classList.remove(c); });
      delete fw.dataset.hlId;
    });
    for (const h of app.highlights || []) {
      if (String(h.ref || h.targetRef || "") !== ref) continue;
      const txt = String(h.text || "").replace(/\s+/g, " ").trim();
      if (!txt) continue;
      document.querySelectorAll(".enrich-inner .iw-float").forEach((fw) => {
        const surface = fw.querySelector(".iw-original")?.textContent || "";
        if (surface && txt.includes(surface)) tintIlbChip(fw, h.id, h.color || "gold");
      });
    }
  }

  function applyIlbHighlight(range, info, color, tags) {
    const text = range.toString().replace(/\s+/g, " ").trim();
    if (!text) return;
    tags = cleanTags(tags);
    const id = (crypto.randomUUID ? crypto.randomUUID() : "hl-" + Date.now());
    const hl = { id, ref: info.ref, targetRef: info.ref, text, color, tags, createdAt: Date.now() };
    app.highlights.push(hl);
    if (window.RitualData?.ready) {
      window.RitualData.createHighlight({ id, ref: info.ref, text, color, tags }).catch(() => {});
    }
    tintIlbRange(range, id, color);
    tintEnrichmentChips();
    window.getSelection()?.removeAllRanges?.();
    hlRange = null;
    hlEditId = id;
    renderHighlightBarState();
    renderRecallHighlights();
    toast(tags.length ? `Highlight added · ${tags.join(", ")}` : "Highlight added");
  }

  // Re-tint interlinear chips from stored highlights after each render. The
  // match is by word surface text (highlights store text, not offsets).
  function applyIlbHighlights() {
    if (!ilbRef) return;
    const list = document.getElementById("ilb-list");
    if (!list) return;
    for (const h of app.highlights || []) {
      const p = parseHighlightRef(h.ref || h.targetRef || "");
      if (!p || p.book !== ilbRef.book || String(p.chapter) !== String(ilbRef.chapter)) continue;
      const txt = String(h.text || "").replace(/\s+/g, " ").trim();
      if (!txt) continue;
      for (let v = p.vStart; v <= p.vEnd; v++) {
        const block = list.querySelector(`.ilb-verse[data-verse="${v}"]`);
        if (!block) continue;
        block.querySelectorAll(".ilb-word").forEach((btn) => {
          const surface = btn.querySelector(".ilb-surface")?.textContent || "";
          if (surface && txt.includes(surface)) tintIlbChip(btn, h.id, h.color || "gold");
        });
      }
    }
  }

  function applyStudyHighlight(range, info, color, tags) {
    const text = range.toString().replace(/\s+/g, " ").trim();
    if (!text) return;
    tags = cleanTags(tags);
    const id = (crypto.randomUUID ? crypto.randomUUID() : "hl-" + Date.now());
    const hl = { id, ref: info.ref, targetRef: info.ref, text, color, tags, note: "", createdAt: Date.now() };
    app.highlights.push(hl);
    if (window.RitualData?.ready) {
      window.RitualData.createHighlight({ id, ref: info.ref, text, color, tags }).catch(() => {});
    }
    try {
      const mark = document.createElement("mark");
      mark.className = "hl-" + color;
      mark.dataset.hlId = id;
      const frag = range.extractContents();
      mark.appendChild(frag);
      range.insertNode(mark);
    } catch {}
    window.getSelection()?.removeAllRanges?.();
    hlRange = null;
    hlEditId = id;
    renderHighlightBarState();
    renderRecallHighlights();
    toast(tags.length ? `Highlight added · ${tags.join(", ")}` : "Highlight added");
  }

  function applyHighlight(range, color, tags) {
    const ilb = selectionInIlb(range);
    if (ilb) { applyIlbHighlight(range, ilb, color, tags); return; }
    const enr = selectionInEnrich(range);
    if (enr) { applyIlbHighlight(range, enr, color, tags); return; }
    const sty = selectionInStudy(range);
    if (sty) { applyStudyHighlight(range, sty, color, tags); return; }
    const desc = describeSelection(range);
    if (!desc.text.trim()) return;
    tags = cleanTags(tags);
    const id = (crypto.randomUUID ? crypto.randomUUID() : "hl-" + Date.now());
    const hl = {
      id, ref: desc.ref, targetRef: desc.ref, text: desc.text, color, tags,
      start: desc.start, end: desc.end, createdAt: Date.now(),
    };
    app.highlights.push(hl);
    if (window.RitualData?.ready) {
      window.RitualData.createHighlight({ id, ref: desc.ref, text: desc.text, color, tags }).catch(() => {});
    }
    // Wrap the overlap inside each verse-body (handles cross-verse ranges).
    // Use absolute character offsets from the verse list's start so each
    // body's boundary is unambiguous, and marks don't shift later offsets
    // (wrapping preserves text length + order).
    const doc = range.startContainer.ownerDocument || document;
    const verseList = document.getElementById("verse-list");
    if (verseList) {
      const absOff = (node, offset) => {
        const probe = doc.createRange();
        probe.setStart(verseList, 0);
        probe.setEnd(node, offset);
        return probe.toString().length;
      };
      const rangeStart = absOff(range.startContainer, range.startOffset);
      const rangeEnd = absOff(range.endContainer, range.endOffset);
      verseList.querySelectorAll(".verse-row").forEach((row) => {
        const body = row.querySelector(".verse-body");
        if (!body) return;
        const bodyStart = absOff(body, 0);
        const bodyEnd = bodyStart + body.textContent.length;
        const s = Math.max(rangeStart, bodyStart), e = Math.min(rangeEnd, bodyEnd);
        if (e <= s) return;
        const localStart = s - bodyStart, localEnd = e - bodyStart;
        const txt = body.textContent;
        const mark = doc.createElement("mark");
        mark.className = "hl-" + color;
        mark.dataset.hlId = id;
        mark.textContent = txt.slice(localStart, localEnd);
        body.textContent = "";
        body.appendChild(doc.createTextNode(txt.slice(0, localStart)));
        body.appendChild(mark);
        body.appendChild(doc.createTextNode(txt.slice(localEnd)));
      });
    }
    window.getSelection()?.removeAllRanges?.();
    hlRange = null;
    hlEditId = id;
    renderHighlightBarState();
    renderRecallHighlights();
    toast(tags.length ? `Highlight added · ${tags.join(", ")}` : "Highlight added");
  }

  function renderHighlightBarState() {
    const bar = document.getElementById("highlight-bar");
    if (!bar) return;
    const hl = hlEditId ? hlById(hlEditId) : null;
    bar.querySelectorAll(".hl-swatch").forEach((s) => s.classList.toggle("active", !!hl && s.dataset.color === hl.color));
    document.getElementById("hl-delete")?.classList.toggle("hidden", !hl);
    document.getElementById("hl-embed")?.classList.toggle("hidden", !hl);
    const tagsInp = document.getElementById("hl-tags");
    if (hl && tagsInp.dataset.editing !== hl.id) {
      tagsInp.value = (hl.tags || []).join(", ");
      tagsInp.dataset.editing = hl.id;
    } else if (!hl && tagsInp.dataset.editing) {
      tagsInp.value = "";
      tagsInp.dataset.editing = "";
    }
    // The highlight's note expands here — clicking a mark reopens it.
    const note = document.getElementById("hl-note");
    if (note) {
      note.classList.toggle("hidden", !hl);
      if (hl && note.dataset.editing !== hl.id) { note.value = hl.note || ""; note.dataset.editing = hl.id; }
      else if (!hl) { note.value = ""; note.dataset.editing = ""; }
    }
  }

  function positionBarNear(el) {
    const bar = document.getElementById("highlight-bar");
    if (!bar || !el) return;
    const rect = el.getBoundingClientRect();
    const bw = bar.offsetWidth, bh = bar.offsetHeight;
    let left = rect.left + (rect.width - bw) / 2;
    left = Math.max(8, Math.min(left, window.innerWidth - bw - 8));
    let top = rect.top - bh - 8;
    if (top < 8) top = rect.bottom + 8;
    bar.style.left = left + "px";
    bar.style.top = top + "px";
  }

  function showHighlightBar(range) {
    if (!HIGHLIGHTS_ENABLED) return;
    hlRange = range;
    hlEditId = null;
    const bar = document.getElementById("highlight-bar");
    if (!bar) return;
    const tagsInp = document.getElementById("hl-tags");
    if (tagsInp) { tagsInp.value = ""; tagsInp.dataset.editing = ""; }
    const noteInp = document.getElementById("hl-note");
    if (noteInp) { noteInp.value = ""; noteInp.dataset.editing = ""; noteInp.classList.add("hidden"); }
    bar.querySelectorAll(".hl-swatch").forEach((s) => s.classList.remove("active"));
    document.getElementById("hl-delete")?.classList.add("hidden");
    bar.style.visibility = "hidden";
    bar.classList.remove("hidden");
    positionBarNear(range);
    bar.style.visibility = "";
  }

  function showHighlightEdit(hl) {
    if (!HIGHLIGHTS_ENABLED) return;
    hlRange = null;
    hlEditId = hl.id;
    const bar = document.getElementById("highlight-bar");
    if (!bar) return;
    bar.style.visibility = "hidden";
    bar.classList.remove("hidden");
    renderHighlightBarState();
    positionBarNear(document.querySelector(`.verse-body mark[data-hl-id="${hl.id}"], .nb-doc-preview mark[data-hl-id="${hl.id}"], .nb-panel-note mark[data-hl-id="${hl.id}"]`) || bar);
    bar.style.visibility = "";
  }

  function hideHighlightBar() {
    document.getElementById("highlight-bar")?.classList.add("hidden");
    hlRange = null;
    hlEditId = null;
    const tagsInp = document.getElementById("hl-tags");
    if (tagsInp) tagsInp.dataset.editing = "";
    const noteInp = document.getElementById("hl-note");
    if (noteInp) { noteInp.value = ""; noteInp.dataset.editing = ""; noteInp.classList.add("hidden"); }
  }

  function bindHighlightBar() {
    const bar = document.getElementById("highlight-bar");
    if (!bar) return;
    function readTags() {
      const inp = document.getElementById("hl-tags");
      return inp ? inp.value.split(",").map((t) => t.trim()).filter(Boolean) : [];
    }
    // Color swatch: create (from a fresh selection) or recolor (while editing).
    // Either way the bar STAYS open so the user can keep editing.
    bar.querySelectorAll(".hl-swatch").forEach((s) => s.addEventListener("click", () => {
      const color = s.dataset.color;
      if (hlRange) {
        applyHighlight(hlRange, color, readTags());
      } else if (hlEditId) {
        const hl = hlById(hlEditId);
        if (hl) {
          hl.color = color;
          setMarkColor(hlEditId, color);
          if (window.RitualData?.ready) window.RitualData.updateHighlight(hlEditId, { color, tags: hl.tags, note: hl.note }).catch(() => {});
          renderHighlightBarState();
          renderRecallHighlights();
        }
      }
    }));
    // Ask Levi: works on a fresh selection OR the currently edited highlight.
    document.getElementById("hl-ask")?.addEventListener("click", () => {
      let ref = "", text = "";
      if (hlRange) { const d = describeSelection(hlRange); ref = d.ref; text = d.text; }
      else { const hl = hlEditId ? hlById(hlEditId) : null; if (hl) { ref = hl.ref; text = hl.text; } }
      if (text) {
        askLeviStream({
          endpoint: "/verse",
          payload: { ref, text, mode: app.leviMode },
          title: ref || "Highlighted passage",
          sub: text.slice(0, 110),
        });
      }
      hideHighlightBar();
    });
    document.getElementById("hl-copy")?.addEventListener("click", () => {
      let txt = "";
      if (hlRange) txt = hlRange.toString();
      else { const hl = hlEditId ? hlById(hlEditId) : null; if (hl) txt = hl.text; }
      if (txt) {
        if (navigator.clipboard?.writeText) navigator.clipboard.writeText(txt).then(() => toast("Copied")).catch(() => fallbackCopy(txt));
        else fallbackCopy(txt);
      }
      hideHighlightBar();
    });
    // Delete (edit mode only — the button is hidden while creating).
    document.getElementById("hl-delete")?.addEventListener("click", () => {
      if (!hlEditId) return;
      removeMark(hlEditId);
      app.highlights = app.highlights.filter((h) => h.id !== hlEditId);
      if (window.RitualData?.ready) window.RitualData.deleteHighlight(hlEditId).catch(() => {});
      renderRecallHighlights();
      if (app.activeNotebook && focus.type === "notebook" && !document.getElementById("nb-doc-preview")?.classList.contains("hidden")) renderNotebookPreview();
      toast("Highlight removed");
      hideHighlightBar();
    });
    // Tags persist on Enter / blur while editing.
    const tagsInp = document.getElementById("hl-tags");
    if (tagsInp) {
      const saveTags = () => {
        if (!hlEditId) return;
        const hl = hlById(hlEditId);
        if (!hl) return;
        hl.tags = readTags();
        if (window.RitualData?.ready) window.RitualData.updateHighlight(hlEditId, { color: hl.color, tags: hl.tags, note: hl.note }).catch(() => {});
        renderRecallHighlights();
      };
      tagsInp.addEventListener("keydown", (e) => { if (e.key === "Enter") { saveTags(); hideHighlightBar(); } });
      tagsInp.addEventListener("blur", saveTags);
    }
    document.getElementById("hl-embed")?.addEventListener("click", async () => {
      if (!hlEditId) return;
      const md = `[[highlight:${hlEditId}]]`;
      try { await navigator.clipboard.writeText(md); toast("Highlight embed copied"); }
      catch { fallbackCopy(md); toast("Highlight embed copied"); }
    });
    document.getElementById("hl-dismiss")?.addEventListener("click", hideHighlightBar);
    // Click an existing highlight mark to edit it. Delegated on document
    // because #verse-list is rebuilt on every chapter render (a listener on
    // the old node would die with it).
    document.addEventListener("click", (e) => {
      const mark = e.target.closest ? e.target.closest(".verse-body mark[data-hl-id]") : null;
      if (mark && mark.dataset.hlId) {
        const hl = hlById(mark.dataset.hlId);
        if (hl) { e.stopPropagation(); showHighlightEdit(hl); }
      }
    });
    document.addEventListener("pointerdown", (e) => {
      if (bar.classList.contains("hidden")) return;
      if (bar.contains(e.target)) return;
      hideHighlightBar();
    });
  }

  async function copyVerses(lo, hi) {
    const d = app.bible[app.book][app.chapter], lines = [];
    for (let i = lo; i <= hi; i++) if (d[String(i)]) lines.push(d[String(i)]);
    const ref = lo === hi ? `${app.book} ${app.chapter}:${lo}` : `${app.book} ${app.chapter}:${lo}-${hi}`;
    const out = `\u201c${lines.join(" ")}\u201d \u2014 ${ref}`;
    try { await navigator.clipboard.writeText(out); } catch { fallbackCopy(out); }
    toast(`Copied ${ref}`); setTimeout(() => clearReaderSelection(), 900);
  }

  function fallbackCopy(t) { const a = document.createElement("textarea"); a.value = t; a.style.position = "fixed"; a.style.opacity = "0"; document.body.appendChild(a); a.select(); document.execCommand("copy"); a.remove(); }
  function sortedNumberKeys(o) { return Object.keys(o || {}).sort((a, b) => Number(a) - Number(b)); }

  // ── ENRICHMENT ──────────────────────────────────────────────
  let enrichState = { book: null, chapter: null, verse: null };

  // Both side panels host the same enrichment view. Sync the left copy from
  // the right (canonical render target) after each update.
  function syncEnrichment() {
    const pairs = [["ref","ref"],["text","text"],["interlinear","interlinear"],["extra","extra"],["response","response"]];
    for (const [s, d] of pairs) {
      const src = document.getElementById("enrich-" + s), dst = document.getElementById("lenrich-" + d);
      if (src && dst) dst.innerHTML = src.innerHTML;
    }
    const ss = document.getElementById("enrich-status"), ds = document.getElementById("lenrich-status");
    if (ss && ds) { ds.textContent = ss.textContent; ds.className = ss.className; }
    wireInterlinear(document.getElementById("lenrich-interlinear"));
    tintEnrichmentChips();
  }

  function setAskButtons(fn) {
    ["enrich-ask", "lenrich-ask"].forEach((id) => { const b = document.getElementById(id); if (b) fn(b); });
  }

  function openEnrichment(book, chapter, verse, preferredSide) {
    enrichState = { book, chapter, verse };
    const right = document.getElementById("read-right"), vs = app.bible[book][chapter], vt = vs[verse] || "", ref = `${book} ${chapter}:${verse}`;
    document.getElementById("enrich-ref").textContent = ref;
    document.getElementById("enrich-text").textContent = vt;
    document.getElementById("enrich-interlinear").innerHTML = '<div class="interlinear-loading">Loading...</div>';
    document.querySelectorAll(".word-detail").forEach((el) => { el.innerHTML = ""; el.style.display = "none"; });
    document.getElementById("enrich-extra").innerHTML = "";
    document.getElementById("enrich-response").innerHTML = "";
    document.getElementById("enrich-status").textContent = "";
    document.getElementById("enrich-status").className = "enrich-status";
    document.querySelectorAll("#reader-chapter .verse-row").forEach((r) => r.classList.toggle("selected", r.dataset.verse === verse));
    setAskButtons((b) => {
      if (!app.online) { b.disabled = true; b.textContent = "Levi offline"; }
      else { b.disabled = false; b.textContent = "Ask Levi about this verse"; }
    });
    // Populate both hosts. Where it becomes visible: a left-panel verse click
    // pins it to the left panel in place; otherwise the left panel's Enrichment
    // tab wins if it is already selected; only then does the right panel open.
    const leftPanel = document.querySelector('.left-panel');
    const leftTab = leftPanel?.querySelector('.panel-tab[data-panel="enrichment"]');
    const leftOnEnrich = leftTab?.classList.contains("active");
    const wantLeft = preferredSide === "left" || (preferredSide !== "right" && leftOnEnrich);
    if (wantLeft) {
      if (!leftOnEnrich) {
        leftPanel?.querySelectorAll(".panel-tab").forEach((x) => x.classList.toggle("active", x.dataset.panel === "enrichment"));
        leftPanel?.querySelectorAll(":scope > .panel-content").forEach((c) => c.classList.toggle("active", c.dataset.panel === "enrichment"));
      }
    } else {
      right.classList.remove("hidden"); right.scrollTop = 0;
      right.querySelectorAll(".panel-tab").forEach((x) => x.classList.toggle("active", x.dataset.panel === "enrichment"));
      right.querySelectorAll(":scope > .panel-content").forEach((x) => x.classList.toggle("active", x.dataset.panel === "enrichment"));
      updateEnrichToggle();
    }
    syncEnrichment();
    updateEnrichmentNavButtons();
    fetchEnrichment(book, chapter, verse);
  }

  function closeEnrichment() {
    document.getElementById("read-right").classList.add("hidden");
    document.querySelectorAll("#reader-chapter .verse-row.selected").forEach((r) => r.classList.remove("selected"));
    enrichState = { book: null, chapter: null, verse: null }; updateEnrichmentNavButtons(); updateEnrichToggle();
  }

  // ── Enrichment pane pull-tab ─────────────────────────────────
  function bindEnrichToggle() {
    const et = document.getElementById("enrich-toggle");
    if (!et) return;
    et.addEventListener("click", () => {
      const right = document.getElementById("read-right");
      if (!right.classList.contains("hidden")) {
        closeEnrichment();
      } else if (enrichState.book) {
        openEnrichment(enrichState.book, enrichState.chapter, enrichState.verse);
      } else if (app.bible && typeof app.bible.then !== "function" && app.books.length) {
        // No chapter open (book-grid mode) — default to the head of the canon.
        openEnrichment(app.book || app.books[0], app.chapter || "1", "1");
      }
    });
    updateEnrichToggle();
  }

  function updateEnrichToggle() {
    const et = document.getElementById("enrich-toggle");
    if (!et) return;
    const open = !document.getElementById("read-right").classList.contains("hidden");
    // The arrow shows the direction the pane will move on the next click.
    et.textContent = open ? "\u276F" : "\u276E";
    et.setAttribute("aria-label", open ? "Close study pane" : "Open study pane");
    document.body.classList.toggle("enrich-open", open);
  }

  function getAdjacentVerse(dir) {
    if (!enrichState.book || !enrichState.chapter || !enrichState.verse) return null;
    const bi = app.books.indexOf(enrichState.book), chs = sortedNumberKeys(app.bible[enrichState.book]), ci = chs.indexOf(String(enrichState.chapter)), vs = sortedNumberKeys(app.bible[enrichState.book]?.[enrichState.chapter]), vi = vs.indexOf(String(enrichState.verse));
    if (bi < 0 || ci < 0 || vi < 0) return null;
    const same = vs[vi + dir]; if (same) return { book: enrichState.book, chapter: String(enrichState.chapter), verse: same };
    const nc = chs[ci + dir];
    if (nc) { const nvs = sortedNumberKeys(app.bible[enrichState.book][nc]); return { book: enrichState.book, chapter: nc, verse: dir > 0 ? nvs[0] : nvs[nvs.length - 1] }; }
    const nb = app.books[bi + dir]; if (!nb) return null;
    const nchs = sortedNumberKeys(app.bible[nb]), nch = dir > 0 ? nchs[0] : nchs[nchs.length - 1], nvs = sortedNumberKeys(app.bible[nb][nch]);
    return { book: nb, chapter: nch, verse: dir > 0 ? nvs[0] : nvs[nvs.length - 1] };
  }

  function updateEnrichmentNavButtons() {
    const disPrev = !getAdjacentVerse(-1), disNext = !getAdjacentVerse(1);
    [["enrich-prev","lenrich-prev"],["enrich-next","lenrich-next"]].forEach(([a,b]) => {
      const x = document.getElementById(a), y = document.getElementById(b);
      const dis = a.includes("prev") ? disPrev : disNext;
      if (x) x.disabled = dis; if (y) y.disabled = dis;
    });
  }

  function moveEnrichmentVerse(dir) {
    const t = getAdjacentVerse(dir); if (!t) return;
    const changed = t.book !== app.book || t.chapter !== app.chapter;
    if (t.book !== app.book) app.book = t.book;
    if (changed) openReaderChapter(t.chapter);
    openEnrichment(t.book, t.chapter, t.verse);
    const row = document.getElementById(`v-${t.verse}`); if (row) row.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  async function fetchEnrichment(book, chapter, verse) {
    const il = document.getElementById("enrich-interlinear");
    try {
      const res = await apiFetch(`/api/enrich?book=${encodeURIComponent(book)}&chapter=${chapter}&verse=${verse}`);
      if (!res.ok) { il.innerHTML = '<div class="interlinear-loading">Unable to load verse data.</div>'; return; }
      const data = await res.json(); renderInterlinear(data); renderExtraEnrichment(data); syncEnrichment();
    } catch { il.innerHTML = '<div class="interlinear-loading">Verse data API unavailable.</div>'; syncEnrichment(); }
  }

  const tooltipPortal = document.createElement("div"); tooltipPortal.id = "iw-tooltip-portal"; document.body.appendChild(tooltipPortal);
  let tooltipHideTimer = null;

  function cleanDef(s) {
    if (!s) return "";
    s = s.replace(/\{L:([^<}]*)<[^}]*>\}/g, "$1").replace(/\{L:?([^<}]*)<[^}]*\}?/g, "$1").replace(/<SDBH:[^>]*>/g, "").replace(/^[HG]\d+\s*=\s*/, "").replace(/[\u2022\u25BA]/g, "\u2014").replace(/\s+/g, " ").trim();
    return s;
  }

  // Lexicon outlines ("1) land, earth 1a) earth 1a1) whole earth") are a tree
  // in disguise: the numeric/alpha prefix is the indentation. Parse at render
  // time — no DB rewrite — into human-readable, indented lines.
  function parseLexicon(text) {
    let s = String(text || "").replace(/\s+/g, " ").trim();
    if (!s) return [];
    s = s.replace(/^[:;\u2014-]\s*/, "");
    const marks = [];
    const re = /(?:^|\s)(\d+(?:[a-z]+\d*)*\))/g;
    let m;
    while ((m = re.exec(s))) {
      const marker = m[1];
      const start = m.index + m[0].lastIndexOf(marker);
      marks.push({ start, end: start + marker.length, marker });
    }
    if (!marks.length) return [{ depth: 0, marker: "", text: s }];
    const out = [];
    const lead = s.slice(0, marks[0].start).trim();
    if (lead) out.push({ depth: 0, marker: "", text: lead });
    marks.forEach((mk, i) => {
      const body = s.slice(mk.end, i + 1 < marks.length ? marks[i + 1].start : s.length).trim();
      if (!body) return;
      const digits = (mk.marker.match(/\d/g) || []).length;
      const letters = (mk.marker.match(/[a-z]/g) || []).length;
      out.push({ depth: Math.max(0, Math.min(8, digits - 1 + letters)), marker: mk.marker, text: body });
    });
    return out;
  }

  function lexiconHtml(text) {
    const lines = parseLexicon(text);
    if (!lines.length) return "";
    if (lines.length === 1 && !lines[0].marker) return esc(lines[0].text);
    return lines.map((l) => `<div class="lex-line" style="--lex-depth:${l.depth}">` +
      (l.marker ? `<span class="lex-marker">${esc(l.marker)}</span>` : "") +
      `<span class="lex-text">${esc(l.text)}</span></div>`).join("");
  }

  function showTooltip(w) {
    const d = w.dataset; if (!d.strongs && !d.meaning && !d.kjv && !d.domains) return;
    let h = ""; if (d.strongs) h += `<div class="tt-strongs">${esc(d.strongs)}</div>`; if (d.meaning) h += `<div class="tt-meaning">${esc(d.meaning)}</div>`; if (d.glosses) h += `<div class="tt-gloss">${esc(d.glosses)}</div>`; if (d.kjv) h += `<div class="tt-kjv">KJV: ${esc(d.kjv)}</div>`; if (d.domains) h += `<div class="tt-domain">${esc(d.domains)}</div>`;
    tooltipPortal.innerHTML = h; tooltipPortal.classList.add("visible");
    const r = w.getBoundingClientRect(); tooltipPortal.style.left = "0px"; tooltipPortal.style.top = "0px";
    const tw = tooltipPortal.offsetWidth, th = tooltipPortal.offsetHeight;
    let x = r.left + r.width / 2 - tw / 2, y = r.top - th - 8;
    if (x + tw > innerWidth - 8) x = innerWidth - tw - 8; if (x < 8) x = 8; if (y < 8) y = r.bottom + 8; if (y + th > innerHeight - 8) y = innerHeight - th - 8;
    tooltipPortal.style.left = x + "px"; tooltipPortal.style.top = y + "px";
  }
  function hideTooltip() { tooltipPortal.classList.remove("visible"); }

  function renderInterlinear(data) {
    const el = document.getElementById("enrich-interlinear");
    if (!data.words?.length) { el.innerHTML = ""; return; }
    const lang = data.lang === "Hebrew" ? "Hebrew (OT)" : "Greek (NT)";
    let h = `<div class="interlinear-header">${esc(lang)}</div><div class="interlinear-words">`;
    for (const w of data.words) {
      const def = w.defs?.[0], sdbh = w.sdbh, sn = w.strongs?.[0] || "", xl = def?.xlit || def?.translit || "", mg = cleanDef(sdbh?.definition || def?.def || ""), kj = cleanDef(def?.kjv || ""), gl = cleanDef(sdbh?.glosses?.join(", ") || ""), dm = sdbh?.domains?.join(", ") || "";
      const a = []; if (sn) a.push(`data-strongs="${esc(sn)}"`); if (mg) a.push(`data-meaning="${esc(mg)}"`); if (gl) a.push(`data-glosses="${esc(gl)}"`); if (kj) a.push(`data-kjv="${esc(kj)}"`); if (dm) a.push(`data-domains="${esc(dm)}"`);
      h += `<div class="iw-float" ${a.join(" ")}><span class="iw-original">${esc(w.text)}</span>${xl ? `<span class="iw-translit">${esc(xl)}</span>` : ""}</div>`;
    }
    h += `</div>`; el.innerHTML = h;
    wireInterlinear(el);
  }

  function wireInterlinear(el) {
    if (!el) return;
    for (const fw of el.querySelectorAll(".iw-float")) {
      fw.addEventListener("mouseenter", () => { clearTimeout(tooltipHideTimer); showTooltip(fw); });
      fw.addEventListener("mouseleave", () => { tooltipHideTimer = setTimeout(hideTooltip, 80); });
      fw.addEventListener("click", () => { hideTooltip(); openWordDetail(fw); });
    }
  }

  let wordHost = "right";
  function wdIdHost(base) { return (wordHost === "left" ? "lenrich-" : "") + base; }
  function getWordDetail(host) {
    const detailId = host === "left" ? "lenrich-word-detail" : "word-detail";
    let c = document.getElementById(detailId);
    if (!c) {
      c = document.createElement("div");
      c.id = detailId;
      c.className = "word-detail";
      const il = document.getElementById(host === "left" ? "lenrich-interlinear" : "enrich-interlinear");
      if (il?.parentNode) il.parentNode.insertBefore(c, il.nextSibling);
    }
    return c;
  }

  function openWordDetail(w) {
    // The detail opens IN the panel the word was tapped in — no cross-routing.
    wordHost = w.closest(".left-panel") ? "left" : "right";
    const d = w.dataset, sn = d.strongs || "", orig = w.querySelector(".iw-original")?.textContent || "", xl = w.querySelector(".iw-translit")?.textContent || "";
    const sr = enrichState.book ? `${enrichState.book} ${enrichState.chapter}:${enrichState.verse}` : "";
    app.activeWord = { original: orig, translit: xl, strongs: sn, meaning: d.meaning || "", glosses: d.glosses || "", kjv: d.kjv || "", domains: d.domains || "", sourceRef: sr };
    document.querySelectorAll(".iw-float.active-word").forEach((e) => e.classList.remove("active-word")); w.classList.add("active-word");
    document.querySelectorAll(".word-detail").forEach((el) => { el.style.display = "none"; });
    const c = getWordDetail(wordHost);
    const P = wordHost === "left" ? "lenrich-" : "";
    let h = '<div class="wd-header">';
    h += `<span class="wd-original">${esc(orig)}</span>`; if (xl) h += `<span class="wd-translit">${esc(xl)}</span>`; if (sn) h += `<span class="wd-strongs">${esc(sn)}</span>`;
    h += '</div>'; if (d.meaning) h += `<div class="wd-meaning lex-outline">${lexiconHtml(d.meaning)}</div>`; if (d.glosses) h += `<div class="wd-glosses">${esc(d.glosses)}</div>`; if (d.kjv) h += `<div class="wd-kjv">KJV: ${esc(d.kjv)}</div>`; if (d.domains) h += `<div class="wd-domains">${esc(d.domains)}</div>`;
    h += `<div class="wd-actions"><button id="${P}wd-add-card" type="button" class="wd-btn">Add Word Card</button><button id="${P}wd-ask-levi" type="button" class="wd-btn wd-btn-gold">Ask Levi about this word</button></div>`;
    h += `<div id="${P}wd-related" class="wd-related"></div>`; c.innerHTML = h; c.style.display = "block";
    document.getElementById(P + "wd-add-card")?.addEventListener("click", addActiveWordCard);
    document.getElementById(P + "wd-ask-levi")?.addEventListener("click", askEnrichWord);
    if (sn) fetchRelated(sn);
  }

  async function addActiveWordCard() {
    const w = app.activeWord; if (!w?.original) return;
    const front = `${w.original}${w.translit ? ` (${w.translit})` : ""}`;
    const bp = [w.meaning || w.glosses, w.strongs, w.sourceRef].filter(Boolean);
    const lexical = { original: w.original, transliteration: w.translit, strongs: w.strongs, meaning: w.meaning, glosses: w.glosses, kjv: w.kjv, domains: w.domains, sourceRef: w.sourceRef, hidden: false };
    const rec = await window.RitualData.createFlashcard({ kind: "word", front, back: bp.join(" - "), lexical, extra: { hideLexicalPayload: false }, sourceRef: w.sourceRef, tags: ["word"] });
    if (rec) { app.flashcards.unshift(rec); renderRecallWords(); toast("Word card saved"); }
  }

  async function fetchRelated(sn) {
    const el = document.getElementById(wdIdHost("wd-related")); if (!el) return;
    el.innerHTML = '<div class="wd-related-loading">Loading...</div>';
    try { const r = await apiFetch(`/api/related?strongs=${encodeURIComponent(sn)}`); if (!r.ok) { el.innerHTML = ""; return; } const d = await r.json(); renderRelated(d.related || [], el); } catch { el.innerHTML = ""; }
  }

  function renderRelated(words, container) {
    if (!words.length) { container.innerHTML = ""; return; }
    let h = '<div class="wd-related-header">Related by Root</div><div class="wd-related-words">';
    for (const w of words) {
      const def = cleanDef(w.def || ""), kj = cleanDef(w.kjv || ""), gl = (w.glosses || []).join(", "), xl = w.xlit || w.translit || "";
      h += '<div class="wd-related-word"'; if (w.strongs) h += ` data-strongs="${esc(w.strongs)}"`; if (def) h += ` data-meaning="${esc(def)}"`; if (kj) h += ` data-kjv="${esc(kj)}"`; if (gl) h += ` data-glosses="${esc(gl)}"`; h += '>';
      h += `<span class="wd-rw-lemma">${esc(w.lemma || "")}</span>`; if (xl) h += ` <span class="wd-rw-translit">${esc(xl)}</span>`; if (w.strongs) h += ` <span class="wd-rw-strongs">${esc(w.strongs)}</span>`;
      if (def) h += `<div class="wd-rw-def">${esc(def)}</div>`; if (gl) h += `<div class="wd-rw-glosses">${esc(gl)}</div>`; h += '</div>';
    }
    h += '</div>'; container.innerHTML = h;
    for (const rw of container.querySelectorAll(".wd-related-word[data-strongs]")) {
      rw.addEventListener("click", () => {
        const sn = rw.dataset.strength; let det = document.getElementById(wdIdHost("word-detail")); if (!det) return;
        const orig = rw.querySelector(".wd-rw-lemma")?.textContent || "", xl = rw.querySelector(".wd-rw-translit")?.textContent || "";
        let h = '<div class="wd-header">'; h += `<span class="wd-original">${esc(orig)}</span>`; if (xl) h += `<span class="wd-translit">${esc(xl)}</span>`; h += `<span class="wd-strongs">${esc(sn)}</span></div>`;
        if (rw.dataset.meaning) h += `<div class="wd-meaning">${esc(rw.dataset.meaning)}</div>`; if (rw.dataset.glosses) h += `<div class="wd-glosses">${esc(rw.dataset.glosses)}</div>`; if (rw.dataset.kjv) h += `<div class="wd-kjv">KJV: ${esc(rw.dataset.kjv)}</div>`;
        h += `<div id="${wdIdHost('wd-related')}" class="wd-related"></div>`; det.innerHTML = h; fetchRelated(sn);
      });
    }
  }

  function renderExtraEnrichment(data) {
    const el = document.getElementById("enrich-extra"); let h = "";
    if (data.sahd?.length) for (const s of data.sahd) {
      h += '<div class="enrich-extra-section">'; h += `<div class="enrich-extra-label">${esc(s.word)} \u2014 ${esc(s.english)}</div>`;
      if (s.conclusion) h += `<div class="enrich-extra-text">${esc(s.conclusion)}</div>`;
      if (s.cultural) h += `<div class="enrich-extra-text" style="margin-top:8px;color:rgba(160,175,210,0.55)"><em>Cultural:</em> ${esc(s.cultural)}</div>`;
      if (s.ane_function) h += `<div class="enrich-extra-text" style="margin-top:6px;color:rgba(160,175,210,0.5)"><em>ANE function:</em> ${esc(s.ane_function)}</div>`;
      if (s.fields?.length) { h += '<div class="enrich-extra-fields">'; for (const f of s.fields) h += `<span class="enrich-field-tag">${esc(f)}</span>`; h += '</div>'; }
      if (s.cognates?.length) { h += '<div class="enrich-extra-text" style="margin-top:8px;font-size:12px;color:rgba(140,155,190,0.5)">' + s.cognates.map((c) => `${esc(c.language)}: <em>${esc(c.word)}</em> "${esc(c.meaning || "")}"`).join(" \u00B7 ") + '</div>'; }
      h += '</div>';
    }
    el.innerHTML = h;
  }

  async function askLeviVerse() {
    if (!enrichState.book || !enrichState.verse) return;
    if (!app.online) { toast("Levi offline."); return; }
    const ref = `${enrichState.book} ${enrichState.chapter}:${enrichState.verse}`, text = app.bible[enrichState.book][enrichState.chapter][enrichState.verse];
    const status = document.getElementById("enrich-status"), resp = document.getElementById("enrich-response");
    setAskButtons((b) => { b.disabled = true; b.textContent = "Levi is studying..."; b.classList.add("generating"); });
    status.textContent = "This takes 30-60 seconds"; status.className = "enrich-status generating"; resp.innerHTML = ""; syncEnrichment();
    try {
      let res = await relayFetch("/verse", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ref, text, mode: app.leviMode }) });
      // Relay hasn't picked up /verse yet (or is down) — fall back to Vercel.
      if (res.status === 404 || res.status === 503) {
        res = await apiFetch("/api/verse", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ref, text }) });
      }
      if (res.status === 503) { app.online = false; status.textContent = ""; setAskButtons((b) => { b.classList.remove("generating"); b.textContent = "Levi offline"; }); syncEnrichment(); toast("Levi offline."); return; }
      if (!res.ok) { const err = await res.json().catch(() => ({})); status.textContent = err.error || "failed"; setAskButtons((b) => { b.classList.remove("generating"); b.disabled = false; b.textContent = "Ask Levi about this verse"; }); syncEnrichment(); setTimeout(() => { status.textContent = ""; syncEnrichment(); }, 4000); return; }
      status.textContent = ""; status.className = "enrich-status"; setAskButtons((b) => b.classList.remove("generating"));
      resp.innerHTML = "";
      let md = "";
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        md += dec.decode(value, { stream: true });
        resp.innerHTML = renderMarkdownWithStudyCards(md); syncEnrichment();
      }
      hydrateStudyCards(resp); syncEnrichment();
      setAskButtons((b) => { b.disabled = false; b.textContent = "Ask Levi about this verse"; }); syncEnrichment();
    } catch { status.textContent = "connection failed"; setAskButtons((b) => { b.classList.remove("generating"); b.disabled = false; b.textContent = "Ask Levi about this verse"; }); syncEnrichment(); setTimeout(() => { status.textContent = ""; syncEnrichment(); }, 4000); }
  }

  async function askEnrichWord() {
    const w = app.activeWord;
    if (!w || (!w.strongs && !w.original)) return;
    const ref = w.sourceRef || (enrichState.book ? `${enrichState.book} ${enrichState.chapter}:${enrichState.verse}` : "");
    const status = document.getElementById("enrich-status"), resp = document.getElementById("enrich-response");
    if (!resp) return;
    status.textContent = "Levi is studying this word…"; status.className = "enrich-status generating"; resp.innerHTML = ""; syncEnrichment();
    try {
      const res = await relayFetch("/word", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ surface: w.original, translit: w.translit, strongs: w.strongs, gloss: w.kjv || w.glosses || "", definition: w.meaning || "", domains: (w.domains || "").split(",").map((s) => s.trim()).filter(Boolean), ref, mode: app.leviMode }) });
      if (res.status === 503) { app.online = false; status.textContent = ""; status.className = "enrich-status"; toast("Levi offline."); return; }
      if (!res.ok) { const e = await res.json().catch(() => ({})); status.textContent = e.error || "failed"; status.className = "enrich-status"; syncEnrichment(); setTimeout(() => { status.textContent = ""; syncEnrichment(); }, 4000); return; }
      status.textContent = ""; status.className = "enrich-status";
      const reader = res.body.getReader(); const dec = new TextDecoder(); let md = "";
      for (;;) { const { done, value } = await reader.read(); if (done) break; md += dec.decode(value, { stream: true }); resp.innerHTML = renderMarkdownWithStudyCards(md); syncEnrichment(); }
      hydrateStudyCards(resp); syncEnrichment();
    } catch { status.textContent = "connection failed"; status.className = "enrich-status"; syncEnrichment(); }
  }

  // ── MOTION / AUDIO / VIZ ────────────────────────────────────
  function bindMotion() {
    window.addEventListener("deviceorientation", (e) => { if (e.beta == null || e.gamma == null) return; app.gyro.tx = clamp(e.gamma / 35, -1, 1); app.gyro.ty = clamp(e.beta / 45, -1, 1); app.gyro.tz = clamp((e.alpha || 0) / 180 - 1, -1, 1); }, true);
    window.addEventListener("pointermove", (e) => { app.gyro.tx = (e.clientX / Math.max(1, innerWidth) - 0.5) * 2; app.gyro.ty = (e.clientY / Math.max(1, innerHeight) - 0.5) * 2; }, { passive: true });
  }
  function tickGyro() { app.gyro.x += (app.gyro.tx - app.gyro.x) * 0.06; app.gyro.y += (app.gyro.ty - app.gyro.y) * 0.06; app.gyro.z += (app.gyro.tz - app.gyro.z) * 0.04; }
  function makeLayers() { return Array.from({ length: 2 + Math.floor(Math.random() * 3) }, () => [Math.random() * 20 - 10, Math.random() * 20 - 10, 0.15 + Math.random() * 0.5]); }

  function startVideoBackground() {
    const video = document.getElementById("bg-video"), ambient = document.getElementById("ambient-canvas"), viz = document.getElementById("viz-canvas");
    if (ambient) ambient.style.display = "none"; if (viz) viz.style.display = "none"; if (!video) return;
    if (!video.querySelector("source")) { const s = document.createElement("source"); s.src = "media/ritual-bg-placeholder.mp4"; s.type = "video/mp4"; video.appendChild(s); video.load(); }
    video.muted = true; video.play().catch(() => {});
    requestAnimationFrame(function loop() { tickGyro(); video.style.transform = `translate3d(${app.gyro.x * 16}px, ${app.gyro.y * 10}px, 0) scale(1.06)`; requestAnimationFrame(loop); });
  }

  function startWebGL() {
    const canvas = document.getElementById("ambient-canvas"), video = document.getElementById("bg-video");
    if (video) video.style.display = "none"; if (canvas) { canvas.hidden = false; canvas.style.display = "block"; }
    const gl = canvas.getContext("webgl2", { alpha: false, antialias: true, powerPreference: "high-performance" }); if (!gl) return;
    const program = makeProgram(gl, VS, FS), buffer = gl.createBuffer();
    const pos = gl.getAttribLocation(program, "a_position");
    const loc = ["u_resolution","u_time","u_gyro","u_seed","u_warmth","u_tendrils","u_particles","u_count"].reduce((a, n) => (a[n] = gl.getUniformLocation(program, n), a), {});
    loc.u_layers = gl.getUniformLocation(program, "u_layers[0]");
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,1,-1,-1,1,1,1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(pos); gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 0, 0);
    requestAnimationFrame(function frame(ms) {
      const dpr = Math.min(2, devicePixelRatio || 1), w = Math.floor(innerWidth * dpr), h = Math.floor(innerHeight * dpr);
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      tickGyro(); const v = gardenVisual(), layers = new Float32Array(12); app.layers.forEach((l, i) => layers.set(l, i * 3));
      gl.viewport(0, 0, w, h); gl.useProgram(program);
      gl.uniform2f(loc.u_resolution, w, h); gl.uniform1f(loc.u_time, ms * 0.001); gl.uniform3f(loc.u_gyro, app.gyro.x, app.gyro.y, app.gyro.z); gl.uniform1f(loc.u_seed, app.seed);
      gl.uniform1f(loc.u_warmth, v.warmth); gl.uniform1f(loc.u_tendrils, v.tendrils); gl.uniform1f(loc.u_particles, v.particles); gl.uniform1i(loc.u_count, app.layers.length); gl.uniform3fv(loc.u_layers, layers);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); requestAnimationFrame(frame);
    });
  }

  const VS = `#version 300 es\nin vec2 a_position; out vec2 v_uv; void main(){v_uv=a_position*.5+.5;gl_Position=vec4(a_position,0,1);}`;
  const FS = `#version 300 es\nprecision highp float;\nin vec2 v_uv; out vec4 outColor;\nuniform vec2 u_resolution; uniform float u_time; uniform vec3 u_gyro;\nuniform float u_seed,u_warmth,u_tendrils,u_particles; uniform int u_count; uniform vec3 u_layers[4];\n#define TAU 6.28318530718\nfloat hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}\nfloat noise(vec2 p){vec2 i=floor(p),f=fract(p),u=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),u.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),u.x),u.y);}\nfloat fbm(vec2 p){float v=0.,a=.5;for(int i=0;i<6;i++){v+=noise(p)*a;p=mat2(1.6,1.2,-1.2,1.6)*p;a*=.5;}return v;}\nfloat sdBox(vec2 p,vec2 b){vec2 d=abs(p)-b;return length(max(d,0.))+min(max(d.x,d.y),0.);}\nfloat armDist(float wa,float na){return acos(cos(wa*na))/3.14159;}\nvoid main(){\nfloat asp=u_resolution.x/max(u_resolution.y,1.);vec2 uv=v_uv;vec2 p=(uv-.5)*vec2(asp,1.);\nvec2 ep=u_gyro.xy*vec2(.09,-.07);vec2 q=p-ep;float r=length(q);float theta=atan(q.y,q.x);float t=u_time*.32;\nvec3 col=mix(vec3(.002,.004,.012),vec3(.004,.009,.022),smoothstep(0.,.9,r));\nfloat w1=fbm(q*2.8+vec2(-t*.7,t*.18)+u_seed*.07);float w2=fbm(q*4.2+vec2(w1*1.2,-t*.32+w1*.8));\nfloat wt=theta+(w1-.47)*3.2*(r*.55+.45);float arms=floor(mix(2.,14.,clamp(u_warmth,0.,1.)));float arc=TAU/arms;\nfloat ad=armDist(wt,arms);float width=mix(12.,45.,w2);float primary=exp(-ad*ad*width)*smoothstep(.92,.02,r)*smoothstep(0.,.05,r);\nprimary*=.55+.45*sin(t*2.6+r*13.-w1*4.8);\nfloat arms2=floor(arms*2.6);float wt2=theta+(w2-.48)*4.2*(r*.45+.3);float ad2=armDist(wt2,arms2);\nfloat secondary=exp(-ad2*ad2*55.)*smoothstep(.55,.0,r)*.6;secondary*=.3+.7*sin(t*5.2+r*24.+w2*9.);\nfloat micro=exp(-ad*ad*200.)*smoothstep(.42,.0,r)*.4;micro*=smoothstep(.955,1.,noise(q*16.+t*2.2));\nfloat allT=primary+secondary+micro;\nvec3 tc=mix(vec3(.04,.28,.82),vec3(.35,.88,1.),clamp(primary*2.5,0.,1.));tc=mix(tc,vec3(.92,.97,1.),clamp(primary*6.,0.,1.));\ncol+=tc*allT*u_warmth*2.6;\nfloat haze=exp(-ad*ad*1.5)*smoothstep(.62,.0,r)*.09;col+=vec3(.02,.14,.52)*haze*u_warmth;\nfloat burst=exp(-r*6.5)*(.55+.45*sin(t*3.4));col+=vec3(.6,.92,1.)*burst*u_warmth*2.;col+=vec3(1.)*exp(-r*28.)*u_warmth;\nvec2 lc=vec2(noise(vec2(t*.045,u_seed))-.5,noise(vec2(u_seed+7.,t*.04))-.5)*.22+ep;\nfloat ld=length((uv-.5)*vec2(asp,1.)-lc);col+=mix(vec3(.01,.1,.35),vec3(.05,.25,.65),u_warmth)*exp(-ld*ld*3.2)*.3;\nvec2 cp=q+u_gyro.xy*.045;float cx=min(sdBox(cp,vec2(.03,.38)),sdBox(cp-vec2(0.,.075),vec2(.19,.03)));\ncol+=vec3(.2,.58,.98)*exp(-abs(cx)*38.)*(.07+u_warmth*.11);\ncol*=.88+.12*sin(t*1.5+r*2.2);col*=smoothstep(1.08,.15,length(p))*.75+.25;\noutColor=vec4(col,1.);}`;

  function makeProgram(gl, vs, fs) { const p = gl.createProgram(), v = shader(gl, gl.VERTEX_SHADER, vs), f = shader(gl, gl.FRAGMENT_SHADER, fs); gl.attachShader(p, v); gl.attachShader(p, f); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)); return p; }
  function shader(gl, type, source) { const s = gl.createShader(type); gl.shaderSource(s, source); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; }

  function startViz() {
    // Butterchurn is benched (operator: custom shader only). The ambient
    // WebGL canvas is the one true background; this hook stays dormant for
    // the day audio-reactive visuals return.
    if (!useVideoBg && isProducer) startWebGLOnly();
  }

  function startWebGLOnly() {
    // The custom shader path (ambient-canvas) is already started in init();
    // nothing to do here — kept as the explicit "shader-only" seam.
  }

  function startBgProducer() {
    if (app.bgProducerStarted) return; app.bgProducerStarted = true;
    const ambient = document.getElementById("ambient-canvas"), viz = document.getElementById("viz-canvas"); if (!ambient) return;
    const comp = document.createElement("canvas"), ctx = comp.getContext("2d"); let pushing = false, bgFails = 0;
    setInterval(() => {
      if (pushing || bgFails > 8 || !ambient.width || !ambient.height) return;
      const scale = Math.min(1, 960 / ambient.width, 540 / ambient.height);
      comp.width = Math.max(1, Math.floor(ambient.width * scale)); comp.height = Math.max(1, Math.floor(ambient.height * scale));
      ctx.drawImage(ambient, 0, 0, comp.width, comp.height);
      if (viz?.width > 0 && viz?.height > 0 && app.viz) { ctx.globalCompositeOperation = "screen"; ctx.globalAlpha = 0.35; ctx.drawImage(viz, 0, 0, comp.width, comp.height); ctx.globalCompositeOperation = "source-over"; ctx.globalAlpha = 1.0; }
      pushing = true; comp.toBlob((blob) => {
        if (blob) fetch("/api/bg/push", { method: "POST", body: blob }).then(r => { if (!r.ok) bgFails++; }).catch(() => bgFails++);
        pushing = false;
      }, "image/jpeg", 0.65);
    }, 150);
  }

  function startBgConsumer() {
    const ambient = document.getElementById("ambient-canvas"), vizCanvas = document.getElementById("viz-canvas");
    if (ambient) ambient.style.display = "none"; if (vizCanvas) vizCanvas.style.display = "none";
    const img = document.createElement("img"); img.id = "bg-stream"; img.alt = ""; document.body.insertBefore(img, document.body.firstChild);
    img.src = apiUrl(`/api/bg/stream?ts=${Date.now()}`);
    let polling = false, fallbackTimer = null;
    let fails = 0;
    function startFallback() { if (fallbackTimer) return; fallbackTimer = setInterval(poll, 250); poll(); }
    async function poll() {
      if (polling) return; polling = true;
      try {
        const r = await apiFetch(`/api/bg/frame?ts=${Date.now()}`, { cache: "no-store" });
        if (r.ok && r.status === 200) {
          fails = 0;
          const b = await r.blob(), u = URL.createObjectURL(b), prev = img.src;
          img.src = u;
          if (prev?.startsWith("blob:")) URL.revokeObjectURL(prev);
        } else fails++;
      } catch { fails++; }
      polling = false;
      if (fails > 24 && fallbackTimer) { clearInterval(fallbackTimer); fallbackTimer = null; }
    }
    img.onerror = startFallback; setTimeout(() => { if (!img.complete || !img.naturalWidth) startFallback(); }, 2500);
    requestAnimationFrame(function loop() { tickGyro(); img.style.transform = `translate3d(${app.gyro.x * 18}px, ${app.gyro.y * 12}px, 0) scale(1.06)`; requestAnimationFrame(loop); });
  }

  function gardenVisual() { return FIXED_VISUAL; }
  function todayKey() { const d = new Date(); return `${d.getUTCFullYear()}-${String(d.getUTCMonth()+1).padStart(2,"0")}-${String(d.getUTCDate()).padStart(2,"0")}`; }
  function queryCount() { const s = JSON.parse(localStorage.getItem("levi.queries") || "{}"), k = todayKey(); return { count: s[k] || 0, k }; }
  function bumpQuery() { const { count, k } = queryCount(); const d = {}; d[k] = count + 1; localStorage.setItem("levi.queries", JSON.stringify(d)); }
  function queryLimitReached() { return queryCount().count >= DAILY_QUERY_LIMIT; }

  // ── STUDIES ─────────────────────────────────────────────────
  const studies = { list: [], active: null, notes: null, notesDirty: false };

  async function loadStudies() {
    try { const r = await apiFetch("/api/studies"); if (r.ok) studies.list = await r.json(); } catch {}
    renderRecallStudies();
  }

  function applyStudyHighlights(meta) {
    const root = document.getElementById("study-focus-content");
    if (!root) return;
    const ref = `Study: ${meta.title || meta.id}`;
    (app.highlights || []).filter((h) => h.ref === ref && (h.text || "").trim()).forEach((h) => {
      if (root.querySelector(`mark[data-hl-id="${h.id}"]`)) return;
      wrapTextInRoot(root, h.text.trim(), h.color || "gold", h.id);
    });
  }

  async function openStudy(meta) {
    const content = document.getElementById("study-focus-content"), title = document.getElementById("study-focus-title");
    if (!content || !title) return;
    let md; try { const r = await apiFetch(`/api/study/${meta.id}`); md = await r.text(); } catch { return; }
    studies.active = meta; studies.notes = null; studies.notesDirty = false;
    title.textContent = meta.title || meta.id;
    content.innerHTML = renderMarkdown(md);
    hydrateWordEmbeds(content);
    content.scrollTop = 0;
    applyStudyHighlights(meta);
    focus.setFocus("study", meta);
    await loadNotes(meta.id);
  }

  function isTableSep(t) {
    const cells = t.replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim()).filter(Boolean);
    return cells.length >= 1 && cells.every((c) => /^:?-{2,}:?$/.test(c));
  }
  function splitTableRow(t) {
    return t.replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
  }

  function renderMarkdown(md) {
    const lines = String(md || "").split("\n"); let html = "", inList = null;
    const closeList = () => { if (inList) { html += inList === "ul" ? "</ul>" : "</ol>"; inList = null; } };
    for (let i = 0; i < lines.length; i++) {
      const t = lines[i].trim();
      // Markdown table: a |header| row followed by a |---|---| separator.
      if (t.startsWith("|") && i + 1 < lines.length && isTableSep(lines[i + 1].trim())) {
        closeList();
        const head = splitTableRow(t);
        html += '<table class="md-table"><thead><tr>';
        for (const c of head) html += `<th>${inlineFormat(c)}</th>`;
        html += '</tr></thead><tbody>';
        i += 2;
        while (i < lines.length && lines[i].trim().startsWith("|")) {
          const cells = splitTableRow(lines[i].trim());
          html += '<tr>';
          for (const c of cells) html += `<td>${inlineFormat(c)}</td>`;
          html += '</tr>';
          i++;
        }
        html += '</tbody></table>';
        i--;
        continue;
      }
      if (!t) { closeList(); continue; }
      if (/^-{3,}$/.test(t)) { closeList(); continue; }
      if (t.startsWith("# ")) { closeList(); html += `<div class="study-title">${inlineFormat(t.slice(2))}</div>`; continue; }
      if (t.startsWith("## ")) { closeList(); html += `<div class="study-heading">${inlineFormat(t.slice(3))}</div>`; continue; }
      if (t.startsWith("### ")) { closeList(); html += `<div class="study-heading" style="font-size:15px">${inlineFormat(t.slice(4))}</div>`; continue; }
      if (t.startsWith("> ")) { closeList(); html += `<div class="study-query">${inlineFormat(t.slice(2))}</div>`; continue; }
      const lm = t.match(/^(\d+)\.\s+(.+)/);
      if (lm) { if (inList !== "ol") { closeList(); html += '<ol class="study-synth">'; inList = "ol"; } html += `<li class="study-synth-point">${inlineFormat(lm[2])}</li>`; continue; }
      const um = t.match(/^[-*]\s+(.+)/);
      if (um) { if (inList !== "ul") { closeList(); html += '<ul class="study-synth">'; inList = "ul"; } html += `<li class="study-synth-point">${inlineFormat(um[1])}</li>`; continue; }
      closeList();
      html += `<div class="study-body">${inlineFormat(t)}</div>`;
    }
    closeList();
    return decorateMdRefs(html);
  }

  // Scripture references inside generated content (studies, chat, enrichment)
  // become clickable; [[ref]] becomes a real verse embed. Operates outside
  // tags so it can never corrupt markup.
  function decorateMdRefs(html) {
    if (!app.books?.length) return html;
    const names = [...app.books].sort((a, b) => b.length - a.length).map((b) => b.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    const refRe = new RegExp(`\\b(${names.join("|")})\\s+(\\d{1,3}):(\\d{1,3})(?:-(\\d{1,3}))?\\b`, "gi");
    return html.split(/(<[^>]+>)/g).map((seg) => {
      if (seg.startsWith("<")) return seg;
      let out = seg.replace(/\[\[highlight:([^\]]{1,200})\]\]/gi, (m, key) => highlightEmbedHtml(key) || m);
      out = out.replace(/\[\[([HG]\d{1,4}[a-z]?)\]\]/g, (m, sn) =>
        `<span class="nb-word" data-word="${sn.toUpperCase()}" role="button" tabindex="0">${sn.toUpperCase()}</span>`);
      out = out.replace(/\[\[([^\]]{3,80})\]\]/g, (m, ref) => {
        const p = parseRef(ref);
        if (!p?.book) return m;
        const txt = verseTextForRef(ref);
        return `<span class="nb-embed md-embed" data-md-ref="${esc(ref.trim())}"><span class="nb-embed-ref">${esc(ref.trim())}</span>${txt ? `<span class="nb-embed-text">${esc(txt)}</span>` : ""}</span>`;
      });
      out = out.replace(refRe, (m) => `<span class="md-ref" data-md-ref="${esc(m)}">${m}</span>`);
      return out;
    }).join("");
  }

  function mdEsc(s) { return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
  // Escape FIRST, then add our own tags — model content can never inject HTML.
  function inlineFormat(t) { return mdEsc(t).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\*(.+?)\*/g, '<em>$1</em>').replace(/`(.+?)`/g, '<code>$1</code>'); }

  // Levi's saved studies arrive as [[study:UUID|Title]] markers — swap them for
  // expandable/copyable/downloadable cards after the markdown pass.
  function renderMarkdownWithStudyCards(md) {
    const cards = [];
    const text = String(md || "").replace(/\[\[study:([0-9a-fA-F-]{36})\|([^\]\n]*)\]\]/g, (_, id, title) => {
      cards.push({ id, title });
      return `\u0001SC${cards.length - 1}\u0001`;
    });
    return renderMarkdown(text).replace(/\u0001SC(\d+)\u0001/g, (_, i) => {
      const c = cards[Number(i)];
      return `<div class="study-link-card" data-study-id="${c.id}" data-study-title="${esc(c.title)}"></div>`;
    });
  }

  function hydrateStudyCards(root) {
    if (!root) return;
    root.querySelectorAll(".study-link-card").forEach((card) => {
      if (card.dataset.hydrated) return;
      card.dataset.hydrated = "1";
      const id = card.dataset.studyId, title = card.dataset.studyTitle || "Study";
      card.innerHTML = `<div class="slc-main"><div class="slc-doc" aria-hidden="true"><span class="slc-yod">י</span><span class="slc-lines"><i></i><i></i><i></i><i></i><i></i></span></div><div class="slc-actions"><button type="button" class="slc-btn" data-act="expand">Expand</button><button type="button" class="slc-btn" data-act="copy">Copy</button><button type="button" class="slc-btn" data-act="download">Download</button><button type="button" class="slc-btn" data-act="goto">Go to</button></div></div><div class="slc-title">${esc(title)}</div><div class="slc-body hidden"></div>`;
      const body = card.querySelector(".slc-body");
      card.querySelector('[data-act="expand"]').addEventListener("click", async () => {
        body.classList.toggle("hidden");
        card.classList.toggle("expanded", !body.classList.contains("hidden"));
        if (body.dataset.loaded || body.classList.contains("hidden")) return;
        body.dataset.loaded = "1";
        body.innerHTML = '<div class="levi-empty">Loading\u2026</div>';
        try {
          const r = await apiFetch(`/api/study/${id}`);
          body.innerHTML = renderMarkdown(await r.text());
        } catch { body.innerHTML = '<div class="levi-empty">Could not load this study.</div>'; }
      });
      card.querySelector('[data-act="copy"]').addEventListener("click", async () => {
        try {
          const r = await apiFetch(`/api/study/${id}`);
          const md = await r.text();
          if (navigator.clipboard?.writeText) navigator.clipboard.writeText(md).then(() => toast("Study copied")).catch(() => fallbackCopy(md));
          else fallbackCopy(md);
        } catch { toast("Could not copy"); }
      });
      card.querySelector('[data-act="download"]').addEventListener("click", async () => {
        try {
          const r = await apiFetch(`/api/study/${id}`);
          const md = await r.text();
          const name = String(title).replace(/[^\w-]+/g, "_").slice(0, 60) || "study";
          const blob = new Blob([md], { type: "text/markdown" });
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url; a.download = `${name}.md`; a.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        } catch { toast("Could not download"); }
      });
      card.querySelector('[data-act="goto"]').addEventListener("click", async () => {
        try {
          await loadStudies();
          const meta = studies.list.find((s) => s.id === id);
          if (!meta) { toast("Study not found in your list"); return; }
          document.querySelector('.panel-tab[data-panel="studies"]')?.click();
          openStudy(meta);
        } catch { toast("Could not open the study"); }
      });
    });
  }

  function closeStudy() { if (studies.notesDirty && studies.active) saveNotes(studies.active.id); focus.clearFocus(); studies.active = null; studies.notes = null; studies.notesDirty = false; }

  async function loadNotes(id) { try { const r = await apiFetch(`/api/study/${id}/notes`); studies.notes = await r.text(); renderNotes(studies.notes); } catch {} }

  function renderNotes(md) {
    const sections = md.split(/^## /m);
    for (const sec of sections) { const lines = sec.split("\n"), header = lines[0].trim().toLowerCase(), body = lines.slice(1).join("\n").trim();
      const map = { thoughts: "notes-thoughts", resources: "notes-resources", structure: "notes-structure", tangents: "notes-tangents" };
      const el = document.getElementById(map[header]); if (el) el.innerHTML = mdEsc(body);
    }
  }

  function collectNotes() {
    const g = (id) => document.getElementById(id)?.innerText || "";
    return `# Notes\n\n## Thoughts\n\n${g("notes-thoughts")}\n\n## Resources\n\n${g("notes-resources")}\n\n## Structure\n\n${g("notes-structure")}\n\n## Tangents\n\n${g("notes-tangents")}\n`;
  }

  async function saveNotes(id) {
    const md = collectNotes();
    try { await apiFetch(`/api/study/${id}/notes`, { method: "PUT", headers: { "Content-Type": "text/markdown" }, body: md }); studies.notes = md; studies.notesDirty = false;
      const ind = document.getElementById("notes-saved-indicator"); if (ind) { ind.textContent = "Saved"; ind.style.opacity = "1"; setTimeout(() => { if (ind) ind.style.opacity = "0"; }, 2000); }
    } catch {}
  }

  function bindStudyNotes() {
    // Notes toggle in study focus header
    const notesToggle = document.getElementById("study-focus-notes-toggle");
    const notesPanel = document.getElementById("study-focus-notes");
    const notesSave = document.getElementById("study-notes-save");
    const notesHide = document.getElementById("study-notes-toggle");
    
    if (notesToggle && notesPanel) {
      notesToggle.addEventListener("click", () => {
        notesPanel.classList.toggle("hidden");
        const showing = !notesPanel.classList.contains("hidden");
        notesToggle.textContent = showing ? "Hide Notes" : "Notes";
      });
    }
    if (notesHide && notesPanel) {
      notesHide.addEventListener("click", () => {
        notesPanel.classList.add("hidden");
        if (notesToggle) notesToggle.textContent = "Notes";
      });
    }
    if (notesSave) {
      notesSave.addEventListener("click", () => { if (studies.active) saveNotes(studies.active.id); });
    }
    document.querySelectorAll(".notes-section-editor").forEach((el) => {
      el.addEventListener("input", () => {
        studies.notesDirty = true;
        const ind = document.getElementById("notes-saved-indicator");
        if (ind) ind.textContent = "Unsaved";
      });
    });
  }

  function bindQueryBar() {
    const input = document.getElementById("query-input"), status = document.getElementById("query-status");
    if (!input) return;
    input.addEventListener("keydown", async (e) => {
      if (e.key !== "Enter") return; const q = input.value.trim(); if (!q || status.classList.contains("generating")) return;
      if (!app.online) { toast("Levi offline."); return; }
      if (queryLimitReached()) { toast("Daily limit (6). Resets midnight UTC."); input.disabled = true; input.placeholder = "Daily limit reached."; return; }
      input.blur(); status.textContent = "generating"; status.classList.add("generating");
      try {
        const res = await apiFetch("/api/study", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ query: q }) });
        if (res.status === 503) { app.online = false; status.textContent = ""; status.classList.remove("generating"); toast("Levi offline."); return; }
        if (!res.ok) { const err = await res.json().catch(() => ({})); status.textContent = err.error || "failed"; status.classList.remove("generating"); setTimeout(() => { status.textContent = ""; }, 4000); return; }
        bumpQuery(); const meta = await res.json(); status.textContent = ""; status.classList.remove("generating"); input.value = "";
        studies.list.push({ id: meta.id, title: meta.title, date: meta.date, query: meta.query, file: meta.file, mtime: Date.now() / 1000 });
        renderRecallStudies(); openStudy(studies.list[studies.list.length - 1]);
      } catch { status.textContent = "connection failed"; status.classList.remove("generating"); setTimeout(() => { status.textContent = ""; }, 4000); }
    });
  }

  // ── UTILITIES ───────────────────────────────────────────────
  function toast(message, ms = 2200) { document.querySelector(".toast")?.remove(); const el = document.createElement("div"); el.className = "toast no-shimmer"; el.textContent = message; document.body.appendChild(el); requestAnimationFrame(() => el.classList.add("show")); setTimeout(() => { el.classList.remove("show"); setTimeout(() => el.remove(), 240); }, ms); }
  function registerServiceWorker() { if ("serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("sw.js").catch(() => {}); }
  function esc(v) { return String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]); }
  function clamp(v, min, max) { return Math.max(min, Math.min(max, Number(v) || 0)); }

  // Touch swipe between panels
  bindMotion();
  let swipeStartX = 0;
  window.addEventListener("touchstart", (e) => { swipeStartX = e.touches[0]?.clientX || 0; }, { passive: true });
  window.addEventListener("touchend", (e) => {
    const dx = (e.changedTouches[0]?.clientX || swipeStartX) - swipeStartX;
    if (Math.abs(dx) > 80) {
      const order = ["scripture", "studies", "notebook", "recall", "chat"];
      const tabs = document.querySelectorAll(".panel-tab");
      const activeIdx = order.findIndex((_, i) => tabs[i]?.classList.contains("active"));
      const next = clamp(activeIdx + (dx < 0 ? 1 : -1), 0, order.length - 1);
      if (tabs[next]) tabs[next].click();
    }
  }, { passive: true });

})();
