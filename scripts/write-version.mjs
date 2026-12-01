// write-version.mjs — stamps public/version.json with the commit Vercel
// (or anyone) is about to build from, so the UI can display which deploy is live.
import { execSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let sha = "unknown";
try {
  sha = execSync("git rev-parse HEAD", { cwd: root }).toString().trim();
} catch {}

const payload = {
  sha,
  short: sha.slice(0, 7),
  builtAt: new Date().toISOString(),
};

writeFileSync(join(root, "public", "version.json"), JSON.stringify(payload));
console.log(`[version] ${payload.short} @ ${payload.builtAt}`);
