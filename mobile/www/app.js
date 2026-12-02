// app.js — Levi mobile bootstrap. Native shell glue: deep links, status bar,
// splash, and the screen-wake bridge (LeviNative.wake, set by MainActivity).
(() => {
  "use strict";

  window.__levi_error = null;
  window.onerror = function (msg, src, line, col, err) {
    window.__levi_error = { msg, src, line, col, err };
    console.error("[LEVI ERROR]", msg, src, line, col, err);
  };

  // Deep link schemes.
  // - Custom scheme (magic links): always opens the app directly.
  // - App Link (Google OAuth): https://ritual-levi.com/auth/callback —
  //   Google rejects custom schemes on Web OAuth clients, so the code rides
  //   an https URL that Android verifies (assetlinks.json) and routes here.
  window.LEVI_SCHEME = "com.flowforge.levi";
  window.LEVI_SCHEME_REDIRECT = window.LEVI_SCHEME + "://auth/callback";
  // Flat .html path: `next start` serves public/* files directly but does not
  // map directory-index URLs (/auth/callback 404s), so the redirect targets
  // the concrete file. The intent filter matches on the /auth/callback prefix.
  window.LEVI_OAUTH_REDIRECT = "https://ritual-levi.com/auth/callback/index.html";
  const Cap = window.Capacitor;

  const isOurs = (url) => {
    const s = String(url || "");
    return s.startsWith(window.LEVI_SCHEME + "://") ||
           s.startsWith(window.LEVI_OAUTH_REDIRECT);
  };

  async function hideSplash() {
    try {
      if (Cap && Cap.Plugins && Cap.Plugins.SplashScreen) await Cap.Plugins.SplashScreen.hide();
    } catch (e) { /* headless / browser context */ }
  }

  async function styleStatusBar() {
    try {
      if (Cap && Cap.Plugins && Cap.Plugins.StatusBar) {
        await Cap.Plugins.StatusBar.setOverlaysWebView({ overlay: false });
        await Cap.Plugins.StatusBar.setBackgroundColor({ color: "#05080f" });
        await Cap.Plugins.StatusBar.setStyle({ style: "DARK" });
      }
    } catch (e) { /* headless */ }
  }

  // Inbound deep links: Google OAuth callback, magic-link tokens.
  async function onDeepLink(url) {
    console.log("[levi] deep link:", url);
    if (!isOurs(url)) return;
    try {
      if (Cap && Cap.Plugins && Cap.Plugins.Browser) await Cap.Plugins.Browser.close();
    } catch (e) { /* not open */ }
    if (window.LeviAuth && window.LeviAuth.handleDeepLink) {
      window.LeviAuth.handleDeepLink(url);
    }
  }

  function watchNativeDeepLinks() {
    if (!Cap) return;
    try { Cap.addListener("appUrlOpen", (event) => onDeepLink(event.url)); } catch (e) { /* no app plugin */ }
    // Cold start with a deep link.
    try { Cap.Plugins.App.getLaunchUrl().then((u) => { if (u && u.url) onDeepLink(u.url); }); } catch (e) { /* no app plugin */ }
  }

  // In-browser (dev preview) case: tokens may arrive on window.location hash.
  function watchWebDeepLinks() {
    if (!Cap) return; // only meaningful in a plain browser, not the app shell
  }

  document.addEventListener("DOMContentLoaded", () => {
    styleStatusBar();
    hideSplash();
    watchNativeDeepLinks();

    const input = document.getElementById("ask-input");
    if (input) input.focus();

    // Account sheet
    const sheet = document.getElementById("account-sheet");
    const openSheet = () => { sheet.classList.remove("hidden"); window.LeviAuth.open(); };
    const closeSheet = () => sheet.classList.add("hidden");
    document.getElementById("account-btn").addEventListener("click", openSheet);
    document.getElementById("sheet-close").addEventListener("click", closeSheet);
    sheet.querySelector(".sheet-scrim").addEventListener("click", closeSheet);
    document.getElementById("sheet-signout").addEventListener("click", async () => {
      closeSheet();
      if (window.LeviAuth) await window.LeviAuth.signOut();
    });
  });
})();
