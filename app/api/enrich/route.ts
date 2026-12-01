// app/api/enrich/route.ts — right-panel enrichment, reshaped from the Levi door.
// Levi is a separate repo/service: one API, everything Ritual asks of it.
// Ref results are immutable -> cache hard so the browser packs chapter slices.
export const dynamic = "force-dynamic";

const LEVI = (process.env.LEVI_API_URL || "http://127.0.0.1:8777").replace(/\/+$/, "");
const LEVI_HEADERS: Record<string, string> = process.env.LEVI_API_KEY
  ? { Authorization: `Bearer ${process.env.LEVI_API_KEY}` }
  : {};

export async function GET(request: Request) {
  const url = new URL(request.url);
  const book = url.searchParams.get("book") || "";
  const chapter = url.searchParams.get("chapter") || "";
  const verse = url.searchParams.get("verse") || "";
  if (!book || !chapter || !verse) {
    return Response.json({ error: "book, chapter, verse required" }, { status: 400 });
  }
  const ref = `${book} ${chapter}:${verse}`;

  let il: any, ctx: any;
  try {
    const [ilRes, ctxRes] = await Promise.all([
      fetch(`${LEVI}/interlinear?ref=${encodeURIComponent(ref)}`, { headers: LEVI_HEADERS }),
      fetch(`${LEVI}/context?ref=${encodeURIComponent(ref)}`, { headers: LEVI_HEADERS }),
    ]);
    il = ilRes.ok ? await ilRes.json() : null;
    ctx = ctxRes.ok ? await ctxRes.json() : null;
  } catch {
    return Response.json({ error: "Levi unreachable" }, { status: 502 });
  }
  if (!il?.verses?.length) {
    return Response.json({ error: "Verse not found in Levi" }, { status: 404 });
  }

  // Reshape the new Levi word shape into the panel's established contract.
  const ilVerse = il.verses[0];
  const words = (ilVerse.words || []).map((w: any) => ({
    text: w.surface || w.original || "",
    strongs: w.strongs ? [w.strongs] : [],
    defs: [
      {
        xlit: w.translit || "",
        def: w.lexicon?.definition || w.gloss || "",
        kjv: w.lexicon?.gloss || w.gloss || "",
      },
    ],
    sdbh: {
      definition: w.lexicon?.definition || "",
      glosses: w.gloss ? [w.gloss] : [],
      domains: w.domains || [],
    },
  }));

  const lang = ilVerse.lang === "grc" ? "Greek" : "Hebrew";

  return Response.json(
    {
      lang,
      words,
      ref,
      context: ctx || {},
      sahd: [],
    },
    {
      headers: {
        "Cache-Control": "public, max-age=86400, s-maxage=86400, stale-while-revalidate=604800",
      },
    }
  );
}
