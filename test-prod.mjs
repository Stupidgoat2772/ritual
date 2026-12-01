// puppeteer test: full Ritual user flow against prod, with a fresh session.
// Usage: node test-prod.mjs [mode]
//   mode = "smoke"  (default): banner, usage, credits, free chat
//   mode = "full": + pro study (slow, max reasoning)
import puppeteer from "puppeteer-core";
import { readFileSync } from "node:fs";

const MODE = process.argv[2] || "smoke";
const SESSION = readFileSync("/tmp/opencode/prod-session.json", "utf8").trim();
const BASE = "https://ritual-nu.vercel.app";

const b = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", headless: "new", args: ["--no-sandbox", "--disable-dev-shm-usage"] });
const p = await b.newPage();
const errs = [];
p.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
p.on("console", (m) => { if (m.type() === "error") errs.push(m.text().slice(0, 200)); });

await p.evaluateOnNewDocument((s, relay) => {
  localStorage.setItem("sb-ytdqqnhvcxqgtrllmimo-auth-token", s);
  if (relay) window.RITUAL_RELAY_BASE = relay;
}, SESSION, process.env.RELAY_OVERRIDE || "");
await p.goto(BASE, { waitUntil: "networkidle2", timeout: 45000 });
await new Promise((r) => setTimeout(r, 6000));

const out = {};
out.sessionEmail = await p.evaluate(() => window.RitualAuth?.session?.user?.email || null);
out.banner = await p.evaluate(() => ({
  text: document.getElementById("private-status")?.textContent,
  cls: document.getElementById("private-status")?.className,
}));
out.proCredits = await p.evaluate(() => window.__ritual_pro_credits);
out.proActive = await p.evaluate(() => window.__ritual_pro_active);
out.usageFree = await p.evaluate(() => document.getElementById("levi-usage")?.textContent);

// ── free chat ─────────────────────────────────────────────────
await p.evaluate(() => {
  const tab = document.querySelector('.panel-tab[data-panel="chat"]') || document.getElementById("tab-chat");
  if (tab) tab.click();
});
await new Promise((r) => setTimeout(r, 800));
await p.evaluate(() => {
  const input = document.getElementById("levi-input");
  if (input) { input.value = "What does Romans 5:1 mean by justified by faith?"; }
  const btn = document.getElementById("levi-send");
  if (btn) btn.click();
});
// watch up to 120s for the answer to appear
out.chatAnswer = await p.waitForFunction(
  () => {
    const msgs = document.querySelectorAll(".levi-msg");
    const last = [...msgs].filter((m) => !m.classList.contains("thinking")).pop();
    return last && last.textContent && last.textContent.length > 80 ? last.textContent.slice(0, 300) : false;
  },
  { timeout: 150000 }
).then((h) => h.jsonValue()).catch(() => "TIMEOUT/no answer");
out.chatUsageAfter = await p.evaluate(() => document.getElementById("levi-usage")?.textContent);

// ── pro switch + usage ────────────────────────────────────────
await p.evaluate(() => document.getElementById("levi-mode-pro")?.click());
await new Promise((r) => setTimeout(r, 600));
out.usagePro = await p.evaluate(() => document.getElementById("levi-usage")?.textContent);
out.proActiveCls = await p.evaluate(() => document.getElementById("levi-mode-pro")?.classList.contains("active"));

// ── credits modal ─────────────────────────────────────────────
await p.evaluate(() => document.getElementById("auth-button")?.click());
await new Promise((r) => setTimeout(r, 3000));
out.balanceText = await p.evaluate(() => document.getElementById("auth-balance")?.textContent);
await p.evaluate(() => document.getElementById("auth-modal")?.click());
await new Promise((r) => setTimeout(r, 400));

// ── full: pro study ───────────────────────────────────────────
if (MODE === "full") {
  await p.evaluate(() => {
    const input = document.getElementById("levi-input");
    if (input) input.value = "/study The doctrine of justification by faith";
    const btn = document.getElementById("levi-send");
    if (btn) btn.click();
  });
  out.study = await p.waitForFunction(
    () => {
      const msgs = document.querySelectorAll(".levi-msg");
      const last = [...msgs].filter((m) => !m.classList.contains("thinking")).pop();
      return last && last.textContent && (last.querySelector("h1, h2, h3") || last.textContent.length > 800) ? last.textContent.slice(0, 200) : false;
    },
    { timeout: 300000 }
  ).then((h) => h.jsonValue()).catch(() => "TIMEOUT/no study");
  out.studyUsageAfter = await p.evaluate(() => document.getElementById("levi-usage")?.textContent);
}

out.errors = errs.slice(0, 6);
console.log(JSON.stringify(out, null, 1));
await b.close();