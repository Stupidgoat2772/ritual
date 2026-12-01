// app/api/lib/levi.ts — the Levi door for generation routes.
// Chat, study, and verse teaching are grounded in the live levi.db when it is
// reachable. Every helper fails closed: on timeout or error it returns "",
// and the caller answers from model weights exactly as before.
export const LEVI_BASE = (process.env.LEVI_API_URL || "http://127.0.0.1:8777").replace(/\/+$/, "");
const LEVI_HEADERS: Record<string, string> = process.env.LEVI_API_KEY
  ? { Authorization: `Bearer ${process.env.LEVI_API_KEY}` }
  : {};

export async function leviFetch(path: string, timeoutMs = 12000): Promise<Response | null> {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const res = await fetch(`${LEVI_BASE}${path}`, { headers: LEVI_HEADERS, signal: ctrl.signal });
    clearTimeout(timer);
    return res.ok ? res : null;
  } catch {
    return null;
  }
}

// KJV canon in canonical form + the short forms users actually type.
const REF_RE =
  /\b(?:[1-3]\s*)?(?:Genesis|Gen|Ge|Exodus|Exod|Exo|Ex|Leviticus|Lev|Le|Numbers|Num|Nu|Deuteronomy|Deut|Dt|Deu|Joshua|Josh|Jos|Judges|Judg|Jdg|Jgs|Ruth|1\s*Samuel|2\s*Samuel|1\s*Sam|2\s*Sam|1\s*Kings|2\s*Kings|1\s*Kgs|2\s*Kgs|1\s*Chronicles|2\s*Chronicles|1\s*Chr|2\s*Chr|Ezra|Nehemiah|Neh|Esther|Est|Job|Psalms?|Ps|Psa|Psalm|Proverbs|Prov|Prv|Pro|Ecclesiastes|Eccl|Ecc|Song\s*of\s*(?:Solomon|Songs)|Song|Canticles|Isaiah|Isa|Is|Jeremiah|Jer|Lamentations|Lam|La|Ezekiel|Ezek|Eze|Daniel|Dan|Dn|Da|Hosea|Hos|Ho|Joel|Jl|Joe|Amos|Amo|Obadiah|Obad|Oba|Jonah|Jon|Jnh|Micah|Mic|Mi|Nahum|Nah|Na|Habakkuk|Hab|Hb|Zephaniah|Zeph|Zep|Zp|Haggai|Hag|Hg|Zechariah|Zech|Zec|Malachi|Mal|Ml|Matthew|Matt|Mt|Mat|Mark|Mk|Mr|Luke|Lk|Lu|John|Jn|Jhn|Joh|Acts?|Ac|Act|Romans|Rom|Ro|Rm|1\s*Corinthians|2\s*Corinthians|1\s*Cor|2\s*Cor|Galatians|Gal|Ga|Ephesians|Eph|Ep|Philippians|Phil|Php|Colossians|Col|1\s*Thessalonians|2\s*Thessalonians|1\s*Thess|2\s*Thess|1\s*Thes|2\s*Thes|1\s*Timothy|2\s*Timothy|1\s*Tim|2\s*Tim|Titus|Tit|Philemon|Phlm|Philem|Hebrews|Heb|James|Jas|Jam|1\s*Peter|2\s*Peter|1\s*Pet|2\s*Pet|1\s*John|2\s*John|3\s*John|1\s*Jn|2\s*Jn|3\s*Jn|Jude|Jd|Jud|Revelation|Rev|Rv|The\s*Revelation|Apocalypse)[.\s]+\d{1,3}(?::\d{1,3}(?:\s*[-–—]\s*\d{1,3})?)?/gi;

export function extractRefs(message: string, max = 2): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  for (const m of message.matchAll(REF_RE)) {
    const ref = m[0].replace(/\s+/g, " ").trim();
    const key = ref.toLowerCase().replace(/[.\s]/g, "");
    if (!seen.has(key)) {
      seen.add(key);
      found.push(ref);
      if (found.length >= max) break;
    }
  }
  return found;
}

function refLabel(v: any): string {
  return `${v.book} ${v.chapter}:${v.verse}`;
}

function clamp(text: string, max: number): string {
  if (!text) return "";
  return text.length > max ? text.slice(0, max).trimEnd() + "…" : text;
}

/**
 * One verse, compressed to the evidence a model can actually use:
 * text, original-language tokens, top cross-refs, topics. Bounded.
 */
export async function compactVerse(ref: string, maxTokens = 3000): Promise<string> {
  const res = await leviFetch(`/verse?ref=${encodeURIComponent(ref)}`);
  if (!res) return "";
  let v: any;
  try {
    v = await res.json();
  } catch {
    return "";
  }
  if (!v?.id) return "";

  const out: string[] = [];
  out.push(
    `**${refLabel(v)}** (${v.lang === "grc" ? "Greek NT" : v.lang === "heb" ? "Hebrew OT" : v.testament === "NT" ? "NT" : "OT"}) — "${clamp(String(v.kjv_text || ""), 600)}"`
  );

  const words = (v.words || []).filter((w: any) => w.surface && w.gloss);
  if (words.length) {
    const wl = words.slice(0, 14).map((w: any) => {
      const parts = [`${w.surface}`, w.translit ? `(${w.translit})` : "", `“${w.gloss}”`, w.strongs || ""];
      return parts.filter(Boolean).join(" ");
    });
    out.push(`Original language: ${wl.join("; ")}`);
  }

  const cross = (v.cross_refs || []).slice(0, 8);
  if (cross.length) {
    out.push(
      `Cross-references: ${cross
        .map((c: any) => `${refLabel(c)} — “${clamp(String(c.kjv_text || ""), 90)}”`)
        .join("; ")}`
    );
  }

  const topics = (v.topics || []).map((t: any) => t.topic).filter(Boolean).slice(0, 6);
  if (topics.length) out.push(`Topics: ${topics.join(", ")}`);

  const commentary = (v.commentary || []).filter((c: any) => c.author && c.text).slice(0, 2);
  if (commentary.length) {
    out.push(
      `Commentary: ${commentary.map((c: any) => `${c.author}: ${clamp(String(c.text).replace(/\n+/g, " "), 240)}`).join(" | ")}`
    );
  }

  return clamp(out.join("\n"), maxTokens);
}

/**
 * Grounding block for CHAT: scripture references in the message win;
 * otherwise a short-search fallback. Always bounded, always optional.
 */
export async function chatGround(message: string): Promise<string> {
  const refs = extractRefs(message, 2);
  const sources: string[] = [];

  if (refs.length) {
    for (const ref of refs) {
      const block = await compactVerse(ref);
      if (block) sources.push(block);
    }
  } else if (message.length <= 300) {
    const res = await leviFetch(`/search?q=${encodeURIComponent(message)}&limit=2`);
    if (res) {
      try {
        const hits: any[] = await res.json();
        for (const h of Array.isArray(hits) ? hits.slice(0, 2) : []) {
          if (!h?.book) continue;
          const block = await compactVerse(refLabel(h));
          if (block) sources.push(block);
        }
      } catch {
        /* fail closed */
      }
    }
  }

  if (!sources.length) return "";
  return "LEVI DATABASE EVIDENCE (verbatim scripture data; cite these references exactly, do not alter wording):\n" +
    sources.map((s) => `\`\`\`\n${s}\n\`\`\``).join("\n");
}

/**
 * Grounding block for STUDY generation: the layered context bundle Levi
 * assembles for the query, passed as the passages the study must be built on.
 */
export async function studyGround(query: string, limit = 5): Promise<string> {
  const res = await leviFetch(`/study?q=${encodeURIComponent(query)}&limit=${limit}`, 25000);
  if (!res) return "";
  let d: any;
  try {
    d = await res.json();
  } catch {
    return "";
  }
  const sources: any[] = d?.sources;
  if (!Array.isArray(sources) || !sources.length) return "";
  const blocks = sources.slice(0, limit).map((s: any) => `PASSAGE ${s.ref}:\n${clamp(String(s.context || ""), 9000)}`);
  return (
    "SOURCES — passages from the Levi scripture database (verbatim). Build the study on these passages; " +
    "cite only these references. Where a passage shows Hebrew/Greek tokens, use them in the analysis.\n\n" +
    blocks.join("\n\n---\n\n")
  );
}
