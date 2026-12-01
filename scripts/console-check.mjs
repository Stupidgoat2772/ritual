// console-check — captures a page's console, page errors, failed requests,
// and 4xx/5xx responses so log-reading doesn't have to be manual.
// Usage: npm run console-check -- <url>   (default: http://localhost:7475/?prod)
import puppeteer from "puppeteer-core";

const url = process.argv[2] || "http://localhost:7475/?prod";
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || "/usr/bin/google-chrome",
  headless: "new",
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
const page = await browser.newPage();

const logs = [];
page.on("console", (m) => logs.push({ t: "console." + m.type(), x: m.text() }));
page.on("pageerror", (e) => logs.push({ t: "pageerror", x: String(e) }));
page.on("requestfailed", (r) => logs.push({ t: "requestfailed", x: `${r.url()} :: ${r.failure()?.errorText}` }));
page.on("response", (r) => {
  const s = r.status();
  if (s >= 400) logs.push({ t: "http", x: `${s} ${r.request().method()} ${r.url()}` });
});

await page.goto(url, { waitUntil: "networkidle2", timeout: 30000 }).catch((e) => logs.push({ t: "nav", x: String(e) }));
await new Promise((r) => setTimeout(r, 4000));

const noise = [/bg\/push/, /supabase\.co\/auth\/v1\/token?/, /favicon/];
const clean = logs.filter((l) => !noise.some((re) => re.test(l.x)));
console.log(`=== captured ${clean.length} events at ${url} ===`);
for (const l of clean) console.log(`[${l.t}] ${l.x}`);
await browser.close();
