// chat.js — Levi chat. Exact parity with the Ritual web chat surface:
// same relay, same payload, same stream, same markdown, same modes and
// account math. The only difference is the screen it renders on.
(() => {
  "use strict";

  const RELAY_BASE = "https://relay.ritual-levi.com";
  const $ = (id) => document.getElementById(String(id).replace(/^#/, ""));

  const app = {
    chatMessages: [],      // {role: 'user'|'assistant'|'error', text}
    chatLoading: false,
    leviMode: "free",
    freeTurns: 0,
    copyIdx: 0,
  };

  // ── relay call (web-app parity) ──
  function relayFetch(path, options) {
    const headers = { ...(options?.headers || {}) };
    const user = window.LeviAuth && window.LeviAuth.session && window.LeviAuth.session.user;
    if (user) headers["X-User-Id"] = user.id;
    if (window.LeviAuth && window.LeviAuth.token()) {
      headers.Authorization = "Bearer " + window.LeviAuth.token();
    }
    return fetch(RELAY_BASE + path, { ...options, headers });
  }

  // ── markdown renderer (ported 1:1 from the Ritual web app) ──
  function mdEsc(s) { return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
  function inlineFormat(t) { return mdEsc(t).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/\*(.+?)\*/g, "<em>$1</em>").replace(/`(.+?)`/g, "<code>$1</code>"); }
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
    return html;
  }

  // ── message list ──
  function renderMessages() {
    const log = $("log");
    if (!app.chatMessages.length) {
      log.innerHTML = '<div class="empty">Ask Levi a question — he answers with the Word itself.</div>';
      return;
    }
    log.innerHTML = "";
    const frag = document.createDocumentFragment();
    app.chatMessages.forEach((m, i) => {
      const d = document.createElement("div");
      d.className = "msg " + m.role + (m.role === "assistant" ? " html" : "");
      if (m.role === "assistant") {
        d.innerHTML = renderMarkdown(m.text);
        const copy = document.createElement("button");
        copy.className = "msg-copy";
        copy.textContent = "Copy";
        copy.dataset.copyIdx = String(i);
        d.appendChild(copy);
      } else if (m.role === "user") {
        d.textContent = m.text;
      } else {
        d.textContent = m.text;
      }
      frag.appendChild(d);
    });
    log.appendChild(frag);
    log.scrollTop = log.scrollHeight;
  }

  // Copy button handler (delegated).
  $("log").addEventListener("click", async (ev) => {
    const btn = ev.target.closest ? ev.target.closest(".msg-copy") : null;
    if (!btn) return;
    const m = app.chatMessages[Number(btn.dataset.copyIdx)];
    if (!m) return;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(m.text);
      } else {
        const ta = document.createElement("textarea");
        ta.value = m.text; document.body.appendChild(ta);
        ta.select(); document.execCommand("copy"); ta.remove();
      }
      btn.textContent = "Copied";
      setTimeout(() => { btn.textContent = "Copy"; }, 1200);
    } catch (e) { /* nothing to do */ }
  });

  // ── usage line (web-app parity) ──
  function renderUsage() {
    const el = $("usage");
    if (!el) return;
    const subscribed = !!window.__ritual_subscribed;
    if (app.leviMode === "pro") {
      if (subscribed) {
        el.textContent = "Pro · subscriber";
      } else {
        const credits = Number(window.__ritual_pro_credits ?? 0);
        const total = Number(window.__ritual_pro_total ?? 3);
        const pct = total > 0 ? Math.round((credits / total) * 100) : 0;
        el.textContent = credits > 0
          ? `Pro · ${credits.toFixed(1)} credits · ${pct}% left`
          : "Pro · no pro credits";
      }
    } else {
      el.textContent = `Free · unlimited · ${app.freeTurns} turns this session`;
    }
  }

  // ── chat send (web-app parity: same payload, same stream, same errors) ──
  async function sendChat(text) {
    if (!text || app.chatLoading) return;

    const isStudy = /^\/study\s+/i.test(text);
    const query = isStudy ? text.replace(/^\/study\s+/i, "").trim() : text;
    if (!query) return;

    app.chatMessages.push({ role: "user", text });
    renderMessages();
    const input = $("ask-input");
    if (input) { input.value = ""; autosize(input); }
    app.chatLoading = true;
    const sendBtn = $("ask-btn");
    if (sendBtn) sendBtn.disabled = true;
    if (app.leviMode === "free") { app.freeTurns += 1; renderUsage(); }

    const think = document.createElement("div");
    think.className = "msg thinking";
    think.textContent = "Levi is studying...";
    $("log").appendChild(think);
    $("log").scrollTop = $("log").scrollHeight;

    // Keep the screen awake while Levi thinks (native bridge).
    try { if (window.LeviNative) window.LeviNative.wake(true); } catch (e) { /* not on Android */ }

    try {
      const payload = isStudy
        ? { query }
        : {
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
        let e = {};
        try { e = await res.json(); } catch (err) { /* non-json body */ }
        throw new Error(e.error || "Generation failed (" + res.status + ")");
      }

      let md = "";
      try {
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
            think.textContent = md + " …";
            $("log").scrollTop = $("log").scrollHeight;
          }
        }
      } catch (streamErr) {
        // Some WebView builds buffer the body — fall back to a plain read.
        md = await res.text();
      }

      think.remove();
      app.chatMessages.push({
        role: "assistant",
        text: md.trim() ? md : isStudy ? "Done." : "Levi drew a blank — ask again.",
      });
    } catch (err) {
      think.remove();
      const msg = err && err.message ? String(err.message) : "Connection failed";
      if (String(msg).includes("Login required")) {
        // Session expired mid-chat — force re-auth.
        window.LeviAuth && window.LeviAuth.client.auth.refreshSession().catch(() => {});
      }
      app.chatMessages.push({ role: "error", text: msg });
    } finally {
      try { if (window.LeviNative) window.LeviNative.wake(false); } catch (e) { /* not on Android */ }
      app.chatLoading = false;
      if (sendBtn) sendBtn.disabled = false;
      renderMessages();
      window.LeviAuth && window.LeviAuth.refreshBalance();
    }
  }

  // ── composer ──
  function autosize(ta) {
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = Math.min(ta.scrollHeight, 120) + "px";
  }

  function bindComposer() {
    const form = $("composer");
    const input = $("ask-input");
    form.addEventListener("submit", (ev) => {
      ev.preventDefault();
      sendChat(input.value.trim()).catch((err) => {
        app.chatMessages.push({ role: "error", text: "Error: " + (err && err.message || String(err)) });
        renderMessages();
      });
    });
    input.addEventListener("input", () => autosize(input));
    input.addEventListener("keydown", (e) => {
      // Enter = send; Shift+Enter = newline (mobile IMEs send Enter as newline intent)
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        form.requestSubmit();
      }
    });
  }

  function bindMode() {
    $("mode").addEventListener("change", (ev) => {
      app.leviMode = ev.target.value;
      renderUsage();
    });
  }

  function bindAuthReset() {
    document.addEventListener("ritual-auth-changed", (e) => {
      if (!e.detail || !e.detail.session) {
        // Account switch/sign-out: reset every in-memory surface.
        app.chatMessages = [];
        app.freeTurns = 0;
        app.leviMode = "free";
        const mode = $("mode");
        if (mode) mode.value = "free";
        renderMessages();
        renderUsage();
      } else {
        renderUsage();
      }
    });
  }

  // ── relay health dot ──
  async function pingRelay() {
    const chip = $("relay");
    try {
      const r = await fetch(RELAY_BASE + "/health", { method: "GET" });
      const ok = r.ok;
      chip.textContent = ok ? "● relay" : "○ relay";
      chip.style.color = ok ? "rgba(120,255,170,.75)" : "rgba(255,140,140,.8)";
    } catch (e) {
      chip.textContent = "○ relay";
      chip.style.color = "rgba(255,140,140,.8)";
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    try {
      console.log("[chat-boot] DCL fired | readyState=" + document.readyState +
        " | mode=" + !!document.getElementById("mode") +
        " | composer=" + !!document.getElementById("composer") +
        " | log=" + !!document.getElementById("log") +
        " | bodyKids=" + document.body.children.length);
    } catch (e) {}
    bindComposer();
    bindMode();
    bindAuthReset();
    renderUsage();
    pingRelay();
    setInterval(pingRelay, 30000);

    // If a session is already live at boot, make sure the balance line is right.
    if (window.LeviAuth && window.LeviAuth.session) window.LeviAuth.refreshBalance();
  });

  window.LeviChat = { renderUsage };
})();
