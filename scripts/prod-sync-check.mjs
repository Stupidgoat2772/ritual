// prod-sync-check — headless prod flow: navigate to Ritual, sign in with the
// test account, and capture the PowerSync verdict from the console.
// Usage: RITUAL_TEST_EMAIL=... RITUAL_TEST_PASSWORD=... node scripts/prod-sync-check.mjs
import puppeteer from "puppeteer-core";

const email = process.env.RITUAL_TEST_EMAIL;
const password = process.env.RITUAL_TEST_PASSWORD;
const sessionFile = process.env.RITUAL_SESSION_FILE || "/tmp/opencode/prod-session.json";
const url = "http://localhost:7475/?prod";

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || "/usr/bin/google-chrome",
  headless: "new",
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
const page = await browser.newPage();

// Carry the operator's existing prod session into the fresh profile.
import { readFileSync, existsSync } from "node:fs";
if (existsSync(sessionFile)) {
  const session = readFileSync(sessionFile, "utf8");
  await page.evaluateOnNewDocument((s) => {
    localStorage.setItem("sb-ytdqqnhvcxqgtrllmimo-auth-token", s);
  }, session);
}

const logs = [];
const push = (t, x) => logs.push({ t, x });
page.on("console", (m) => push("console." + m.type(), m.text()));
page.on("pageerror", (e) => push("pageerror", String(e)));
page.on("requestfailed", (r) => push("requestfailed", `${r.url()} :: ${r.failure()?.errorText}`));
page.on("response", (r) => {
  const s = r.status();
  if (s >= 400 && /powersync\.journeyapps|supabase\.co\/auth/.test(r.url())) {
    push("http", `${s} ${r.request().method()} ${r.url()}`);
  }
});

await page.goto(url, { waitUntil: "networkidle2", timeout: 45000 }).catch((e) => push("nav", String(e)));
await new Promise((r) => setTimeout(r, 2500));

// Sign in only if needed.
const signedIn = await page.evaluate(() => !!window.RitualAuth?.session);
if (!signedIn && email && password) {
  await page.evaluate(() => document.getElementById("auth-button")?.click());
  await new Promise((r) => setTimeout(r, 800));
  await page.type("#auth-email", email);
  await page.type("#auth-password", password);
  await page.click("#auth-submit");
  push("action", "signed in as test account");
}

// Let the sync connect + stream (or fail) and settle.
await new Promise((r) => setTimeout(r, 14000));

const state = await page.evaluate(() => ({
  hasAuth: !!window.RitualAuth,
  sessionEmail: window.RitualAuth?.session?.user?.email || null,
  psStatus: window.RitualPowerSync?.status || null,
}));
push("state", JSON.stringify(state));

const noise = [/bg\/push/, /favicon/, /^\[DOM\]/, /WebGL/, /Failed to load resource/, /^Failed to load resource/];
const clean = logs.filter((l) => !noise.some((re) => re.test(l.x)));
console.log("=== prod sync check ===");
for (const l of clean) console.log(`[${l.t}] ${l.x}`);
await browser.close();
