/* dev.js — the developer pane behind the version chip.
   Holds build info + all captured JS errors, away from the user-facing top bar. */
(function () {
  "use strict";

  const errors = (window.__ritual_errors = window.__ritual_errors || []);

  function buildPanel() {
    const panel = document.createElement("div");
    panel.id = "dev-panel";
    panel.className = "dev-panel hidden";
    panel.innerHTML = `
      <div class="dev-card">
        <div class="dev-head">
          <span class="dev-title">Build</span>
          <button id="dev-close" class="dev-close" type="button">&times;</button>
        </div>
        <div id="dev-build" class="dev-build">loading…</div>
        <div class="dev-sub">captured errors</div>
        <div id="dev-errors" class="dev-errors"></div>
      </div>`;
    document.body.appendChild(panel);
    document.getElementById("dev-close").addEventListener("click", close);
    panel.addEventListener("click", (e) => { if (e.target === panel) close(); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
  }

  function open() {
    const p = document.getElementById("dev-panel");
    if (!p) return;
    p.classList.remove("hidden");
    fetch("/version.json", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((v) => {
        const b = document.getElementById("dev-build");
        if (!b || !v) return;
        b.innerHTML = `sha <span class="dev-mono">${v.short}</span> · built ${new Date(v.builtAt).toLocaleString()}`;
      })
      .catch(() => {});
    renderErrors();
  }

  function close() {
    document.getElementById("dev-panel")?.classList.add("hidden");
  }

  function renderErrors() {
    const el = document.getElementById("dev-errors");
    if (!el) return;
    if (!errors.length) {
      el.innerHTML = '<div class="dev-empty">No captured errors.</div>';
      return;
    }
    el.innerHTML = errors.slice(-20).reverse().map((e) => {
      const at = e.at ? ` · ${new Date(e.at).toLocaleTimeString()}` : "";
      return `<div class="dev-err">${String(e.msg).replace(/</g, "&lt;")}<span class="dev-err-meta">${at}</span></div>`;
    }).join("");
  }

  document.addEventListener("click", (e) => {
    if (e.target && e.target.id === "version-chip") open();
  });
  document.addEventListener("ritual-error", renderErrors);

  // Keep the log fed from anywhere: window.__ritualCaptureError(msg)
  window.__ritualCaptureError = (msg) => {
    errors.push({ msg, at: Date.now() });
    document.dispatchEvent(new CustomEvent("ritual-error"));
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", buildPanel);
  else buildPanel();
})();
