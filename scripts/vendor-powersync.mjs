// Vendor build: bundles @powersync/web (ESM) into a single IIFE for the
// framework-free static workbench. Global: window.PowerSync
// Run: npm run vendor
import { build } from "esbuild";

await build({
  entryPoints: ["scripts/powersync-entry.js"],
  bundle: true,
  format: "iife",
  globalName: "PowerSync",
  minify: true,
  target: ["es2020"],
  outfile: "public/vendor/powersync.min.js",
});

console.log("[vendor] public/vendor/powersync.min.js built");
