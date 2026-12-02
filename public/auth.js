/* auth.js — Ritual auth: email + password, confirmation link on signup.
   Supabase stores the session in localStorage; RitualAuth.token() feeds
   the Authorization header for /api calls. */

/* ── Curated release notes (shown in the Account card when signed in) ──
   Edit the markdown between the backticks. It appears on next open.
   Avoid backticks and ${ } inside the text (template-literal delimiters). */
window.RITUAL_RELEASE_NOTES = `
# Release Notes

_Curated by the operator — edit the block at the top of auth.js._

## Latest

- **Highlights** — select any range of verses and mark it with a color.
- **Tags** — attach comma-separated tags to any highlight; they ride with it.
- **Ask Levi** — from any highlighted passage, send the whole range to Levi.
- **Brain** — no more depth fog, and the verse web no longer vanishes when you drag.
- **Account** — opening Account while signed in now shows these notes.

## Coming soon

- More on the way.
`;

(function () {
  "use strict";

  const cfg = window.RITUAL_SUPABASE;
  const isLocalStack = ["localhost", "127.0.0.1"].includes(location.hostname) &&
    !new URLSearchParams(location.search).has("prod");
  const client = cfg && cfg.key !== "LOCAL_ANON_KEY_PLACEHOLDER"
    ? window.supabase.createClient(cfg.url, cfg.key)
    : null;

  let session = null;
  let busy = false;

  function token() { return session?.access_token || ""; }
  function esc(s) { return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
  async function api(path, opts = {}) {
    const res = await fetch(path, {
      ...opts,
      headers: { Authorization: `Bearer ${token()}`, ...(opts.headers || {}) },
    });
    if (!res.ok) {
      let msg = `Request failed (${res.status})`;
      try { const j = await res.json(); msg = j.error || j.message || msg; } catch {}
      throw new Error(msg);
    }
    return res.json();
  }

  // ── UI ───────────────────────────────────────────────────────

  function buildUI() {
    const btn = document.getElementById("auth-button");
    if (btn) btn.addEventListener("click", open);

    const chrome = document.querySelector(".chrome-actions");
    if (chrome && !document.getElementById("credits-chip")) {
      const chip = document.createElement("span");
      chip.id = "credits-chip";
      chip.className = "credits-chip hidden";
      chip.title = "Levi balance — millicredits of compute, portable across Levi apps";
      chip.addEventListener("click", open);
      chrome.appendChild(chip);
    }

    const modal = document.createElement("div");
    modal.id = "auth-modal";
    modal.className = "auth-modal hidden";
    modal.innerHTML = `
      <div class="auth-card">
        <div class="auth-head">
          <span class="auth-title">Account</span>
          <button id="auth-close" class="auth-close" type="button" aria-label="Close">&times;</button>
        </div>
        <div id="auth-body" class="auth-body"></div>
      </div>`;
    document.body.appendChild(modal);
    document.getElementById("auth-close")?.addEventListener("click", close);
    // Only the × closes the card. Clicking the backdrop (or Esc) must NOT
    // dismiss it — otherwise the email/password a user has typed is silently
    // wiped when the form re-renders on the next open.
    refresh();
  }

  function open() { const m = document.getElementById("auth-modal"); if (m) m.classList.remove("hidden"); refresh(); }
  function close() { const m = document.getElementById("auth-modal"); if (m) m.classList.add("hidden"); }

  function renderForm(mode) {
    const body = document.getElementById("auth-body");
    if (!body) return;
    const isSignup = mode === "signup";
    body.innerHTML = `
      <div class="auth-section">
        <input id="auth-email" class="auth-input" type="email" placeholder="Email" autocomplete="email" spellcheck="false">
        <input id="auth-password" class="auth-input" type="password" placeholder="Password (min 6 chars)" autocomplete="${isSignup ? "new-password" : "current-password"}">
        <button id="auth-submit" class="auth-btn primary" type="button">${isSignup ? "Sign up" : "Sign in"}</button>
        <div class="auth-divider"><span>or</span></div>
        <button id="auth-google" class="auth-btn" type="button">Sign in with Google</button>
        <div id="auth-status" class="auth-status"></div>
        <div class="auth-footer-row">
          <button id="auth-toggle" class="auth-link" type="button">${isSignup ? "Already have an account? Sign in" : "New here? Create an account"}</button>
        </div>
      </div>`;

    const status = (msg, ok) => { const el = document.getElementById("auth-status"); el.textContent = msg; el.style.color = ok ? "rgba(150,220,180,0.85)" : "rgba(255,150,150,0.9)"; };

    document.getElementById("auth-submit").addEventListener("click", async () => {
      if (busy) return;
      const email = document.getElementById("auth-email").value.trim();
      const password = document.getElementById("auth-password").value;
      if (!email || !password) { status("Fill in both fields.", false); return; }
      busy = true;
      try {
        if (isSignup) {
          // Default mode is "Sign up", but if the account already exists
          // (same email + password), don't error on a duplicate signup —
          // just sign them straight in.
          const si = await client.auth.signInWithPassword({ email, password });
          if (!si.error) { session = si.data.session; notify(); refresh(); return; }
          const { data, error } = await client.auth.signUp({ email, password });
          if (error) throw error;
          if (data.session) { session = data.session; notify(); refresh(); }
          // Local stack sends a magic LINK (mailpit); production sends the branded CODE.
          else if (isLocalStack) renderLinkNotice(email);
          else renderCode(email);
        } else {
          const { data, error } = await client.auth.signInWithPassword({ email, password });
          if (error) throw error;
          session = data.session; notify(); refresh();
        }
      } catch (err) {
        status(err.message || "Failed", false);
      } finally { busy = false; }
    });

    document.getElementById("auth-google").addEventListener("click", async () => {
      if (busy) return;
      busy = true;
      try {
        const { error } = await client.auth.signInWithOAuth({
          provider: "google",
          options: { redirectTo: location.origin },
        });
        if (error) throw error;
      } catch (err) {
        status(err.message || "Google sign-in failed", false);
      } finally { busy = false; }
    });

    document.getElementById("auth-toggle").addEventListener("click", () => renderForm(isSignup ? "signin" : "signup"));
    document.getElementById("auth-password").addEventListener("keydown", (e) => { if (e.key === "Enter") document.getElementById("auth-submit").click(); });
  }

  function renderLinkNotice(email) {
    const body = document.getElementById("auth-body");
    if (!body) return;
    body.innerHTML = `
      <div class="auth-section">
        <div class="auth-info">Confirmation sent to <strong>${esc(email)}</strong></div>
        <div class="auth-hint">Open the email and click the link (local dev: Mailpit at localhost:54324). You'll land back here signed in.</div>
        <div class="auth-footer-row">
          <button id="auth-link-back" class="auth-link" type="button">Use a different email</button>
        </div>
      </div>`;
    document.getElementById("auth-link-back").addEventListener("click", () => renderForm("signup"));
  }

  function renderCode(email) {
    const body = document.getElementById("auth-body");
    if (!body) return;
    body.innerHTML = `
      <div class="auth-section">
        <div class="auth-info">Code sent to <strong>${esc(email)}</strong></div>
        <input id="auth-code" class="auth-input code" type="text" inputmode="numeric" maxlength="8" placeholder="Confirmation code" autocomplete="one-time-code" spellcheck="false">
        <button id="auth-code-submit" class="auth-btn primary" type="button">Confirm code</button>
        <div class="auth-footer-row">
          <button id="auth-code-resend" class="auth-link" type="button">Resend code</button>
          <button id="auth-code-back" class="auth-link" type="button">Use a different email</button>
        </div>
        <div id="auth-status" class="auth-status"></div>
      </div>`;

    const status = (msg, ok) => { const el = document.getElementById("auth-status"); el.textContent = msg; el.style.color = ok ? "rgba(150,220,180,0.85)" : "rgba(255,150,150,0.9)"; };
    const input = document.getElementById("auth-code");
    input.focus();

    document.getElementById("auth-code-submit").addEventListener("click", async () => {
      if (busy) return;
      const token = input.value.trim();
      if (!token) { status("Enter the code from the email.", false); return; }
      busy = true;
      try {
        const { data, error } = await client.auth.verifyOtp({ email, token, type: "signup" });
        if (error) throw error;
        if (data.session) { session = data.session; notify(); refresh(); }
        else { status("Code accepted — sign in.", true); renderForm("signin"); }
      } catch (err) {
        status(err.message || "Invalid code", false);
      } finally { busy = false; }
    });

    document.getElementById("auth-code-resend").addEventListener("click", async () => {
      if (busy) return;
      busy = true;
      try {
        const { error } = await client.auth.resend({ type: "signup", email });
        if (error) throw error;
        status("Code re-sent.", true);
      } catch (err) { status(err.message || "Resend failed", false); }
      finally { busy = false; }
    });

    document.getElementById("auth-code-back").addEventListener("click", () => renderForm("signup"));
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") document.getElementById("auth-code-submit").click(); });
  }

  function renderUser() {
    const body = document.getElementById("auth-body");
    if (!body) return;
    body.innerHTML = `
      <div class="auth-section">
        <div class="auth-userbar">
          <div class="auth-info">Signed in as <strong>${esc(session.user.email)}</strong></div>
          <div class="auth-balance" id="auth-balance">Levi balance: —</div>
        </div>
        <div id="auth-notes" class="auth-notes"><div class="auth-hint">Loading release notes…</div></div>
        <div class="auth-footer-row">
          <button id="auth-logout" class="auth-btn" type="button">Log out</button>
        </div>
      </div>`;
    document.getElementById("auth-logout").addEventListener("click", async () => {
      try { await client.auth.signOut(); } catch {}
      session = null; clearAccountGlobals(); notify(); refresh();
    });
    loadBalance();
    loadReleaseNotes();
  }

  function loadReleaseNotes() {
    const el = document.getElementById("auth-notes");
    if (!el) return;
    const md = window.RITUAL_RELEASE_NOTES || "";
    el.innerHTML = renderNotesMarkdown(md) || '<div class="auth-hint">No release notes yet.</div>';
  }

  function renderNotesMarkdown(md) {
    // tiny md -> html (headings, bold/italic, unordered + ordered lists, paragraphs)
    const inlineMd = (s) => esc(s)
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/(^|[^*])\*([^*]+)\*/g, "$1<em>$2</em>")
      .replace(/`([^`]+)`/g, "<code>$1</code>");
    const lines = String(md || "").split("\n");
    let html = "", list = null;
    const flush = () => { if (list) { html += `</${list}>`; list = null; } };
    for (let ln of lines) {
      const t = ln.trimEnd();
      if (/^###\s+/.test(t)) { flush(); html += `<h4>${inlineMd(t.slice(4))}</h4>`; }
      else if (/^##\s+/.test(t)) { flush(); html += `<h3>${inlineMd(t.slice(3))}</h3>`; }
      else if (/^#\s+/.test(t)) { flush(); html += `<h2>${inlineMd(t.slice(2))}</h2>`; }
      else if (/^[-*]\s+/.test(t)) { if (list !== "ul") { flush(); html += "<ul>"; list = "ul"; } html += `<li>${inlineMd(t.replace(/^[-*]\s+/, ""))}</li>`; }
      else if (/^\d+\.\s+/.test(t)) { if (list !== "ol") { flush(); html += "<ol>"; list = "ol"; } html += `<li>${inlineMd(t.replace(/^\d+\.\s+/, ""))}</li>`; }
      else if (t.trim() === "") { flush(); }
      else { flush(); html += `<p>${inlineMd(t)}</p>`; }
    }
    flush();
    return html;
  }

  function clearAccountGlobals() {
    window.__ritual_pro_credits = 0;
    window.__ritual_pro_total = 3;
    window.__ritual_pro_active = false;
    window.__ritual_subscribed = false;
    const btxt = document.getElementById("private-status-text");
    if (btxt) btxt.textContent = "Ritual";
    if (window.__ritual_render_usage) window.__ritual_render_usage();
  }

  async function loadBalance() {
    const el = document.getElementById("auth-balance");
    const chip = document.getElementById("credits-chip");
    await ensureFreshSession();
    if (!session) { if (chip) chip.classList.add("hidden"); clearAccountGlobals(); return; }
    try {
      const d = await api("/api/credits");
      const lc = d.balance_mc / 1000;
      const label = `${Number(lc.toFixed(lc % 1 === 0 ? 0 : 1)).toLocaleString()} LC`;
      let balTxt = `Levi balance: ${label}`;
      if (d.subscription) {
        balTxt += " · Pro subscriber";
      } else if (d.pro_credits_active && (d.pro_credits ?? 0) > 0) {
        balTxt += ` · Pro credits: ${d.pro_credits} (December offer)`;
      } else {
        balTxt += " · free plan";
      }
      if (el) el.textContent = balTxt;
      if (chip) {
        chip.textContent = label;
        chip.classList.toggle("hidden", d.balance_mc <= 0 && !d.subscription);
      }
      // December Pro-studies offer banner (reuses the original status bar)
      window.__ritual_pro_credits = d.pro_credits ?? 0;
      window.__ritual_pro_total = 3;
      window.__ritual_pro_active = !!d.pro_credits_active;
      window.__ritual_subscribed = !!d.subscription;
      if (window.__ritual_render_usage) window.__ritual_render_usage();
      const banner = document.getElementById("private-status");
      const btxt = document.getElementById("private-status-text");
      if (banner) {
        if (!d.subscription && d.pro_credits_active && (d.pro_credits ?? 0) > 0) {
          if (btxt) btxt.textContent = `December offer — ${d.pro_credits} Pro credits included`;
          banner.classList.add("offer-active");
        } else if (d.subscription) {
          if (btxt) btxt.textContent = "Ritual · Pro";
          banner.classList.remove("offer-active");
        } else {
          if (btxt) btxt.textContent = "Ritual";
          banner.classList.remove("offer-active");
        }
      }
    } catch {
      if (el) el.textContent = "Levi balance: unavailable";
    }
  }

  function refreshButton() {
    const btn = document.getElementById("auth-button");
    if (!btn) return;
    btn.textContent = session ? "Account" : "Sign up";
  }

  function refresh() {
    if (!client) { const b = document.getElementById("auth-body"); if (b) b.innerHTML = `<div class="auth-error">Supabase config missing — set the local anon key in supabase-config.js.</div>`; return; }
    refreshButton();
    if (session) renderUser();
    else renderForm("signup");
  }

  function notify() {
    document.dispatchEvent(new CustomEvent("ritual-auth-changed", { detail: { session } }));
  }

  async function ensureFreshSession() {
    if (!client) return;
    const { data } = await client.auth.getSession();
    const now = Math.floor(Date.now() / 1000);
    if (data.session && (!data.session.expires_at || data.session.expires_at <= now + 10)) {
      try {
        const r = await client.auth.refreshSession(data.session);
        if (r.data.session) session = r.data.session;
        return;
      } catch {}
    }
    session = data.session;
  }

  async function boot() {
    buildUI();
    if (!client) return;
    await ensureFreshSession();
    notify();
    refresh();
    client.auth.onAuthStateChange((_event, newSession) => {
      session = newSession;
      notify();
      if (!document.getElementById("auth-modal").classList.contains("hidden")) refresh();
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();

  window.RitualAuth = { client, token, open, refreshBalance: loadBalance, get session() { return session; } };
})();
