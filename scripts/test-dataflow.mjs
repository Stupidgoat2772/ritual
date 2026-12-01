// test-dataflow — end-to-end: local SQLite write -> PowerSync upload ->
// RLS-guarded Postgres row visible via supabase-js -> cleanup.
// Uses the operator's Chrome session (prod-session.json must exist).
import puppeteer from "puppeteer-core";
import { readFileSync } from "node:fs";

const session = readFileSync("/tmp/opencode/prod-session.json", "utf8");
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || "/usr/bin/google-chrome",
  headless: "new",
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
const page = await browser.newPage();
page.on("pageerror", (e) => console.log("[pageerror]", String(e).slice(0, 300)));

await page.evaluateOnNewDocument((s) => {
  localStorage.setItem("sb-ytdqqnhvcxqgtrllmimo-auth-token", s);
}, session);

await page.goto("http://localhost:7475/?prod", { waitUntil: "networkidle2", timeout: 45000 });

// 1. wait for sync-ready
await page.waitForFunction(() => window.RitualPowerSync?.status === "synced", { timeout: 45000 });
console.log("1. sync ready (local SQLite live) ✓");

// 2. local write
const id = await page.evaluate(async () => {
  const rec = await window.RitualData.createNotebook({ title: "dataflow-smoke", description: "temp" });
  return rec.id;
});
console.log("2. local notebook created:", id.slice(0, 8), "✓");

// 3. let the upload queue flush to Supabase
await new Promise((r) => setTimeout(r, 8000));
const serverCount = await page.evaluate(() =>
  window.RitualAuth.client.from("notebooks")
    .select("id", { count: "exact", head: true })
    .eq("title", "dataflow-smoke")
    .then(({ count }) => count)
);
console.log("3. server-side rows visible via RLS:", serverCount, serverCount === 1 ? "✓" : "✗");

// 4. cleanup: local delete (also uploads)
await page.evaluate(async (nid) => {
  await window.RitualPowerSync.db.execute("DELETE FROM notebooks WHERE id = ?", [nid]);
}, id);
await new Promise((r) => setTimeout(r, 8000));
const after = await page.evaluate(() =>
  window.RitualAuth.client.from("notebooks")
    .select("id", { count: "exact", head: true })
    .eq("title", "dataflow-smoke")
    .then(({ count }) => count)
);
console.log("4. cleanup: server rows now", after, after === 0 ? "✓" : "✗");

await browser.close();
