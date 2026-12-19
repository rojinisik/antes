import { QUAKES } from "@/lib/quakes";
import { query } from "@/lib/sources";

export const dynamic = "force-dynamic";

/** Strongest earthquake of the last 7 days in each country's area, from both agencies. */
export async function GET() {
  const now = Math.floor(Date.now() / 1000);
  const strongest = async (box: readonly number[]) => {
    const lists = await Promise.all((["USGS", "EMSC"] as const).map((a) => query(a, now - 7 * 86_400, now, 4, [...box])));
    const all = lists.flat().map((r) => r.mag_x10 / 10);
    return all.length ? Math.max(...all) : null;
  };
  try {
    const [turkiye, chile] = await Promise.all([strongest(QUAKES.turkiye.box), strongest(QUAKES.chile.box)]);
    return Response.json({ turkiye, chile }, { headers: { "cache-control": "public, max-age=300, s-maxage=300" } });
  } catch (e) {
    console.error(e);
    return Response.json({ error: "source" }, { status: 502 });
  }
}
