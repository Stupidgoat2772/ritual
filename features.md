# Ritual — Feature Ledger

Desired future state; ordered by leverage (2026-11-22).

## Revenue & operations

- **Stripe billing** — real $25/mo pro recurring charge; sets `subscription=ture` / `tier='paid'`.
- **Monthly grant job** — cron on the 1st: `grant_credits` +25,000 mLC to every `subscription=true` user (bank caps at 300,000 mLC).
- **Top-up packs** — buy LC lumps without subscribing (never lock out a gassed obsessor).
- **Cost ceiling + alerts** — spend spike emails/webhook, per-key OpenRouter limits, kill switch.
- **Domain → Resend SMTP** — real `ritual.*` domain, branded emails, deliverability, tunable limits (supersedes built-in mailer).

## Levi the product

- **Levi Client Pack — the crown jewel.** Export a read-only, pruned, versioned SQLite (verses, words, lexicon, domains, cross_refs, chunks, lang_tags — 221 MB raw, ~80–120 MB gzipped; +95 MB when embeddings ship) from `levi.db` in the Levi repo. Ritual downloads it to Cache/OPFS in the background, opens it with wa-sqlite in a worker, and runs every verse query client-side. First visit stays instant (4 MB text ships, chapters enrich lazily); the pack warms silently behind it. Server shrinks to inference + account + brain sync. No app download — it's still just a site, it just becomes warm.



- **Levi CLI** — same credits, same account: a terminal Levi for study, prep, and agent work (the "balance is portable" promise made real).
- **Levi API** — headless access for power users (RLS + credits + quotas apply).
- **Anti-abuse ring** — Redis rate limiting, per-user velocity, captcha on signup, double-send dedupe.
- **Pericope engine** — passage-boundary-aware reader chunks (Levite data): copy, study, compare.
- **Reasoning dials** — let users see/choose effort (free tier low, pro high) — transparency > magic.

## Study experience

- **Highlights** — intra-verse highlighting, colors, filters (table + UI done pending).
- **SRS recall** — spaced repetition columns (`flashcards.review_mc`-style), daily queue, hotkeys, stats.
- **Notebook v2** — typed entry objects, real tag columns, Levi diff/ask pipeline per notebook (bring back the original `[ask]`/`[cross ref]`/`[private]` inbox design on the new schema).
- **Verse-by-verse deep mode** — interlinear-grade panel sourced from the Levi MCP datasets (Hebrew/Greek, Strong's, domains).

## Craft

- Gold-color system rebuild
- Scrollbars + focus states + reduced-motion pass
- Empty states for every panel (they currently look broken)
- Mobile layout audit (touch targets, font scale, panel behavior)
- PWA polish: offline shell, install prompt, smarter SW precache

## Public/marketing

- Landing page (the workbench IS the product; a 60-second "why Ritual" fold above it)
- Shareable studies (read-only public links with credits attribution)
- Beta waitlist + launch email flow (with Resend)
- Usage/balance receipts in-app and via email
