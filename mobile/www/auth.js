// auth.js — Levi mobile identity. Supabase Auth + full Ritual parity:
// sign up (emailed code), sign in, magic link, Google OAuth, sign out.
// The account IS the Ritual account — same Supabase project, same session.
(() => {
  "use strict";

  const cfg = window.RITUAL_SUPABASE;
  const Cap = window.Capacitor;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // December Pro-studies offer — client mirror of the server's proOfferActive()
  // (Date.UTC year boundary) + the 1 credit = 30,000 output tokens constant.
  const PRO_OFFER_ACTIVE = Date.now() < Date.UTC(2027, 0, 1);
  const PRO_TOKENS_PER_CREDIT = 30000;

  if (!cfg || !cfg.url || !cfg.key) {
    document.addEventListener("DOMContentLoaded", () => {
      const b = $("auth-body");
      if (b) b.innerHTML = '<div class="auth-info">Supabase config missing.</div>';
    });
    return;
  }

  const client = window.supabase.createClient(cfg.url, cfg.key, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });

  let session = null;
  let currentForm = null;
  let busy = false;

  // ── account state (chat toolbar reads these, like the web app) ──
  function clearAccountGlobals() {
    window.__ritual_subscribed = false;
    window.__ritual_pro_credits = 0;
    window.__ritual_pro_total = 3;
    window.__ritual_pro_active = false;
  }
  clearAccountGlobals();

  function notify() {
    document.dispatchEvent(new CustomEvent("ritual-auth-changed", { detail: { session } }));
  }

  function logState(ev, hasSession) {
    console.log("[levi-auth] event=" + ev + " session=" + (hasSession ? "yes" : "no"));
  }

  function note(msg) { const n = $("auth-note"); if (n) n.textContent = msg || ""; }

  function setBusy(on) {
    busy = on;
    document.querySelectorAll("#auth-body button").forEach((b) => { b.disabled = on; });
  }

  // ── auth overlay ──
  function showAuth() { $("auth").classList.remove("hidden"); }
  function hideAuth() { $("auth").classList.add("hidden"); }

  function renderForm(mode, ctx) {
    currentForm = mode;
    const body = $("auth-body");
    if (!body) return;
    note("");
    setBusy(false);

    if (mode === "signin") {
      body.innerHTML = `
        <input id="a-email" type="email" placeholder="Email" autocomplete="email" spellcheck="false" autocapitalize="off">
        <input id="a-pass" type="password" placeholder="Password" autocomplete="current-password">
        <div class="row">
          <button class="auth-btn primary" id="a-submit">Sign in</button>
          <button class="auth-link" id="a-magic">Email me a magic link</button>
        </div>
        <div class="auth-divider">or</div>
        <button class="auth-btn ghost" id="a-google">Sign in with Google</button>
        <button class="auth-link" id="a-toggle">New here? Create an account</button>`;
      $("a-submit").onclick = () => doSignIn();
      $("a-magic").onclick = () => sendMagicLink();
      $("a-google").onclick = () => doGoogle();
      $("a-toggle").onclick = () => renderForm("signup");
      $("a-pass").addEventListener("keydown", (e) => { if (e.key === "Enter") doSignIn(); });
      $("a-email").addEventListener("keydown", (e) => { if (e.key === "Enter") $("a-pass").focus(); });
      $("a-email").focus();
    } else if (mode === "signup") {
      body.innerHTML = `
        <input id="a-email" type="email" placeholder="Email" autocomplete="email" spellcheck="false" autocapitalize="off">
        <input id="a-pass" type="password" placeholder="Password (6+ characters)" autocomplete="new-password">
        <div class="row">
          <button class="auth-btn primary" id="a-submit">Create account</button>
        </div>
        <div class="auth-divider">or</div>
        <button class="auth-btn ghost" id="a-google">Sign up with Google</button>
        <button class="auth-link" id="a-toggle">Already have an account? Sign in</button>`;
      $("a-submit").onclick = () => doSignUp();
      $("a-google").onclick = () => doGoogle();
      $("a-toggle").onclick = () => renderForm("signin");
      $("a-pass").addEventListener("keydown", (e) => { if (e.key === "Enter") doSignUp(); });
      $("a-email").addEventListener("keydown", (e) => { if (e.key === "Enter") $("a-pass").focus(); });
      $("a-email").focus();
    } else if (mode === "code") {
      body.innerHTML = `
        <div class="auth-info">A verification code was sent to <strong>${esc(ctx.email)}</strong>.</div>
        <div class="auth-code-row">
          <input id="a-code" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="8" placeholder="Code" autocomplete="one-time-code">
          <button class="auth-btn primary" id="a-verify">Verify</button>
        </div>
        <div class="row">
          <button class="auth-link" id="a-resend">Resend code</button>
          <button class="auth-link" id="a-back">Use a different email</button>
        </div>`;
      $("a-verify").onclick = () => doVerifyCode(ctx.email);
      $("a-resend").onclick = () => doResend(ctx.email);
      $("a-back").onclick = () => renderForm("signup");
      $("a-code").addEventListener("keydown", (e) => { if (e.key === "Enter") doVerifyCode(ctx.email); });
      $("a-code").focus();
    } else if (mode === "link") {
      body.innerHTML = `
        <div class="auth-info">Check your inbox — tap the link and come back. It opens Levi and signs you in.</div>
        <button class="auth-link" id="a-back">Use a different email</button>`;
      $("a-back").onclick = () => renderForm("signin");
    }
  }

  // ── actions ──
  async function doSignIn() {
    if (busy) return;
    const email = ($("a-email").value || "").trim();
    const password = $("a-pass").value;
    if (!email || !password) { note("Fill in both fields."); return; }
    setBusy(true); note("Signing in…");
    const { error } = await client.auth.signInWithPassword({ email, password });
    if (error) { note(error.message); setBusy(false); return; }
    // onAuthStateChange takes it from here
  }

  async function doSignUp() {
    if (busy) return;
    const email = ($("a-email").value || "").trim();
    const password = $("a-pass").value;
    if (!email || !password) { note("Fill in both fields."); return; }
    setBusy(true); note("Creating account…");
    const { data, error } = await client.auth.signUp({ email, password });
    if (error) { note(error.message); setBusy(false); return; }
    // Session immediately (confirmation off) — straight in.
    if (data.session) return;
    // Already registered: supabase returns a shadow user with zero identities.
    if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      note("That email is already registered — sign in instead.");
      renderForm("signin");
      return;
    }
    renderForm("code", { email });
  }

  async function doVerifyCode(email) {
    if (busy) return;
    const token = ($("a-code").value || "").trim();
    if (!token) { note("Enter the code from the email."); return; }
    setBusy(true); note("Verifying…");
    const { error } = await client.auth.verifyOtp({ email, token, type: "signup" });
    if (error) { note(error.message); setBusy(false); return; }
  }

  async function doResend(email) {
    if (busy) return;
    setBusy(true); note("Sending…");
    const { error } = await client.auth.resend({ type: "signup", email });
    note(error ? error.message : "Code sent again.");
    setBusy(false);
  }

  async function sendMagicLink() {
    if (busy) return;
    const email = ($("a-email").value || "").trim();
    if (!email) { note("Enter your email first."); return; }
    setBusy(true); note("Sending…");
    const { error } = await client.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: window.LEVI_SCHEME_REDIRECT },
    });
    setBusy(false);
    if (error) { note(error.message); return; }
    renderForm("link");
  }

  async function doGoogle() {
    if (busy) return;
    // Native Google identity first: Android Credential Manager bottom sheet,
    // zero browser. Falls back to the browser flow when the native layer is
    // unavailable or unconfigured.
    if (!window.LEVI_GOOGLE_WEB_CLIENT_ID) return doGoogleBrowser();

    setBusy(true); note("Choose your Google account…");
    const res = await new Promise((resolve) => {
      let done = false;
      const t = setTimeout(() => { if (!done) { done = true; resolve({ error: "timeout" }); } }, 60000);
      window.__leviGoogleResult = (r) => {
        if (done) return;
        done = true; clearTimeout(t);
        // Tolerate a JSON-string deliverable (bridge slips happen) — the
        // native contract is an object, but parse defensively either way.
        if (typeof r === "string") { try { r = JSON.parse(r); } catch (e) { r = { error: "bad_result" }; } }
        resolve(r || { error: "empty_result" });
      };
      try {
        window.LeviNative.signInWithGoogle(window.LEVI_GOOGLE_WEB_CLIENT_ID);
      } catch (e) {
        if (!done) { done = true; clearTimeout(t); resolve({ error: "bridge_error" }); }
      }
    });
    window.__leviGoogleResult = null;

    if (res.error) {
      setBusy(false);
      if (res.error === "no_accounts" || res.error === "credential_manager_unavailable" ||
          res.error === "bridge_error" || res.error === "bad_web_client_id") {
        return doGoogleBrowser();
      }
      if (res.error === "cancelled" || res.error === "timeout") { note(""); return; }
      note("Google sign-in: " + res.error);
      return;
    }

    note("Signing in…");
    const { error } = await client.auth.signInWithIdToken({ provider: "google", token: res.idToken });
    if (error) { note(error.message); setBusy(false); return; }
    // onAuthStateChange (SIGNED_IN) takes it from here
    setBusy(false);
  }

  async function doGoogleBrowser() {
    if (busy) return;
    setBusy(true); note("Opening Google…");
    const { data, error } = await client.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: window.LEVI_OAUTH_REDIRECT,
        skipBrowserRedirect: true,
      },
    });
    if (error || !data.url) { note(error ? error.message : "Could not start Google sign-in."); setBusy(false); return; }
    try {
      // Native bridge first: launches the browser from the visible activity.
      // (@capacitor/browser hangs forever on this device — Android 15
      // silently denies its invisible controller activity's launches.)
      if (window.LeviNative && window.LeviNative.openUrl) {
        window.LeviNative.openUrl(data.url);
      } else if (Cap && Cap.Plugins && Cap.Plugins.Browser) {
        await Cap.Plugins.Browser.open({ url: data.url, windowName: "_system" });
      } else {
        // Browser preview fallback: the webview/web page takes the redirect,
        // and detectSessionInUrl consumes the session.
        window.location.href = data.url;
      }
    } catch (e) {
      note("Could not open the browser: " + (e && e.message || e));
    }
    // The system browser takes over from here — the deep link brings the
    // session back into the app. The form must not stay locked meanwhile.
    note("");
    setBusy(false);
  }

  // ── deep links: Google callback + magic-link tokens ──
  async function handleDeepLink(urlStr) {
    let u;
    try { u = new URL(urlStr); } catch (e) { return; }
    const uErr = u.searchParams.get("error");
    if (uErr) { note("Sign-in problem: " + uErr.replace(/\+/g, " ")); setBusy(false); return; }

    const code = u.searchParams.get("code");
    const accessToken = u.hash.includes("access_token")
      ? new URLSearchParams(u.hash.slice(1)).get("access_token")
      : u.searchParams.get("access_token");

    if (code) {
      try { await client.auth.exchangeCodeForSession({ authCode: code }); } catch (e) { note("Google sign-in failed."); setBusy(false); }
      return;
    }
    if (accessToken) {
      const p = u.hash.includes("access_token") ? new URLSearchParams(u.hash.slice(1)) : u.searchParams;
      if (p.get("refresh_token")) {
        try { await client.auth.setSession({ access_token: accessToken, refresh_token: p.get("refresh_token") }); } catch (e) { note("Sign-in failed."); setBusy(false); }
      } else {
        // Implicit tokens without a refresh token: hand the URL to Supabase's
        // own parser (it knows how to build the session).
        try {
          const { data, error } = await client.auth.getSessionFromUrl ? await client.auth.getSessionFromUrl() : { data: null, error: null };
          if (!data || !data.session) note("Sign-in failed — tap the link in the email again.");
        } catch (e) { note("Sign-in failed."); }
        setBusy(false);
      }
      return;
    }
    setBusy(false);
  }

  // ── sign out ──
  async function signOut() {
    await client.auth.signOut({ scope: "local" });
  }

  // ── balance (header chip + account sheet, Ritual-parity strings) ──
  async function loadBalance() {
    const chip = $("balance");
    try {
      const { data: s } = await client.auth.getSession();
      if (!s.session) { clearAccountGlobals(); if (chip) chip.textContent = "—"; return; }
      const user = s.session.user;
      const { data } = await client
        .from("users")
        .select("credit_balance_mc, subscription, demo_credit_mc, pro_tokens, is_admin, email")
        .eq("id", user.id)
        .maybeSingle();

      if (data) {
        let lc;
        if (data.is_admin) {
          lc = Math.round(((data.pro_tokens || 0) / PRO_TOKENS_PER_CREDIT) * 10) / 10;
        } else if (data.subscription) {
          lc = (data.credit_balance_mc || data.demo_credit_mc || 0) / 1000;
        } else {
          lc = (data.demo_credit_mc || data.credit_balance_mc || 0) / 1000;
        }
        const tag = data.is_admin ? "Admin" : data.subscription ? "Pro" : "Free";
        const label = Number(lc.toFixed(lc % 1 === 0 ? 0 : 1)).toLocaleString();
        if (chip) chip.textContent = tag + " · " + label + " LC";

        window.__ritual_subscribed = !!data.subscription;
        window.__ritual_pro_credits = Math.round(((data.pro_tokens || 0) / PRO_TOKENS_PER_CREDIT) * 10) / 10;
        window.__ritual_pro_total = 3;
        window.__ritual_pro_active = PRO_OFFER_ACTIVE;

        // account sheet lines (web-app parity)
        const bal = $("sheet-balance");
        if (bal) {
          let txt = "Levi balance: " + label + " LC";
          if (data.subscription) txt += " · Pro subscriber";
          else if (PRO_OFFER_ACTIVE && ((data.pro_tokens || 0) > 0)) txt += " · Pro credits: " + window.__ritual_pro_credits + " (December offer)";
          else txt += " · free plan";
          bal.textContent = txt;
        }
        const em = $("sheet-email");
        if (em) em.textContent = data.email || user.email || "";
      }
    } catch (e) { /* balance is decorative */ }
    if (window.LeviChat && window.LeviChat.renderUsage) window.LeviChat.renderUsage();
  }

  // ── account sheet content ──
  function open() {
    const em = $("sheet-email");
    if (em) em.textContent = session && session.user ? (session.user.email || "") : "";
    loadBalance();
  }

  // ── session lifecycle ──
  client.auth.onAuthStateChange((event, s) => {
    session = s;
    logState(event, !!session);
    if (event === "INITIAL_SESSION") {
      if (session) { hideAuth(); notify(); loadBalance(); }
      else { showAuth(); notify(); }
      return;
    }
    if (event === "SIGNED_IN" || event === "TOKEN_REFRESHED") {
      hideAuth(); notify(); loadBalance();
    } else if (event === "SIGNED_OUT") {
      session = null;
      clearAccountGlobals();
      notify();
      showAuth();
      renderForm("signin");
      $("account-sheet").classList.add("hidden");
    }
  });

  // Boot: the overlay is visible from the first paint; the sign-in form is
  // ready immediately, and INITIAL_SESSION resolves whether to keep it.
  renderForm("signin");

  window.LeviAuth = {
    client,
    token: () => (session ? session.access_token : null),
    get session() { return session; },
    open,
    signOut,
    loadBalance,
    refreshBalance: loadBalance,
    handleDeepLink,
  };
})();
