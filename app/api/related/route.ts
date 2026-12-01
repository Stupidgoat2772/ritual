// app/api/related/route.ts — root-related words for the word-detail panel.
export const dynamic = "force-dynamic";

const LEVI = (process.env.LEVI_API_URL || "http://127.0.0.1:8777").replace(/\/+$/, "");
const LEVI_HEADERS: Record<string, string> = process.env.LEVI_API_KEY
  ? { Authorization: `Bearer ${process.env.LEVI_API_KEY}` }
  : {};

export async function GET(request: Request) {
  const url = new URL(request.url);
  const strongs = (url.searchParams.get("strongs") || "").trim();
  if (!strongs) {
    return Response.json({ error: "strongs required" }, { status: 400 });
  }

  let rows: any;
  try {
    const res = await fetch(`${LEVI}/word?q=${encodeURIComponent(strongs)}`, { headers: LEVI_HEADERS });
    if (!res.ok) return Response.json({ error: "not found" }, { status: 404 });
    const data = await res.json();
    rows = Array.isArray(data) ? data : data.lexicon || data.results || data.words || [];
  } catch {
    return Response.json({ error: "Levi unreachable" }, { status: 502 });
  }

  // Levi /word answers as { query, strongs[], lexicon[] }.
  const lexicon = Array.isArray(rows) ? rows : rows.lexicon || [];
  const related = lexicon.map((r: any) => ({
    lemma: r.lemma || "",
    xlit: r.translit || "",
    strongs: r.base || r.strongs || "",
    def: r.definition || r.gloss || "",
    kjv: r.kjv || r.gloss || "",
    glosses: r.gloss ? [r.gloss] : [],
  }));

  return Response.json(
    { related },
    {
      headers: {
        "Cache-Control": "public, max-age=86400, s-maxage=86400, stale-while-revalidate=604800",
      },
    }
  );
}
