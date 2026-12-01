// app/api/status/route.ts — health beacon for the frontend's checkStatus()
// (fixes "Levi offline" in the enrichment panel, which expects /api/status).
export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json({
    online: true,
    generationAvailable: true,
    mode: "next",
  });
}

export async function POST() {
  return Response.json({ online: true });
}
