// app/api/interlinear/route.ts — full-chapter interlinear for the center
// "Interlinear Bible". One Levi round-trip: /interlinear accepts a verse
// range ("Genesis 1:1-31"), so the whole chapter comes back at once.
export const dynamic = "force-dynamic";

const LEVI = (process.env.LEVI_API_URL || "http://127.0.0.1:8777").replace(/\/+$/, "");
const LEVI_HEADERS: Record<string, string> = process.env.LEVI_API_KEY
  ? { Authorization: `Bearer ${process.env.LEVI_API_KEY}` }
  : {};

export async function GET(request: Request) {
  const url = new URL(request.url);
  const book = url.searchParams.get("book") || "";
  const chapter = url.searchParams.get("chapter") || "";
  const last = parseInt(url.searchParams.get("last") || "0", 10);
  if (!book || !chapter || !last || last < 1) {
    return Response.json({ error: "book, chapter, last required" }, { status: 400 });
  }
  const ref = `${book} ${chapter}:1-${last}`;

  let data: any;
  try {
    const res = await fetch(`${LEVI}/interlinear?ref=${encodeURIComponent(ref)}`, { headers: LEVI_HEADERS });
    if (!res.ok) {
      return Response.json({ error: `Levi ${res.status}` }, { status: res.status === 404 ? 404 : 502 });
    }
    data = await res.json();
  } catch {
    return Response.json({ error: "Levi unreachable" }, { status: 502 });
  }

  const verses = (data?.verses || []).map((v: any) => ({
    verse: v.verse,
    lang: v.lang || "hbo",
    words: (v.words || []).map((w: any) => ({
      surface: w.surface || "",
      translit: w.translit || "",
      lemma: w.lemma || "",
      strongs: w.strongs || "",
      morph: w.morph || "",
      gloss: w.gloss || w.lexicon?.gloss || "",
      def: w.lexicon?.definition || "",
      domains: Array.isArray(w.domains) ? w.domains : [],
    })),
  }));

  return Response.json(
    { book, chapter, verses },
    {
      headers: {
        "Cache-Control": "public, max-age=86400, s-maxage=86400, stale-while-revalidate=604800",
      },
    }
  );
}