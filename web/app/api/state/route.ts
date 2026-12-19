import { price, read, XLM } from "@/lib/chain";

export const dynamic = "force-dynamic";

type Pool = { available: bigint; total_donated: bigint; total_paid: bigint; households: number };
// Reflector publishes every five minutes, so its rates are kept for that long.
let cached: { at: number; rates: Record<string, number | null> } | undefined;
async function rates() {
  if (cached && Date.now() - cached.at < 300_000) return cached.rates;
  const [xlm, ...fiat] = await Promise.all([price("crypto", "XLM"), price("fiat", "TRY"), price("fiat", "CLP")].map((p) => p.catch(() => null)));
  const value = (usd: number | null) => (xlm && usd ? xlm / usd : null);
  const result = { TRY: value(fiat[0]), CLP: value(fiat[1]) };
  if (result.TRY && result.CLP) cached = { at: Date.now(), rates: result };
  return result;
}

type Region = { lat: number; lon: number; households: number };

export async function GET() {
  try {
    const [pool, regions, fx] = await Promise.all([
      read<Pool>("get_pool"),
      read<Record<string, Region>>("get_regions"),
      rates(),
    ]);
    return Response.json({
      rates: fx,
      available: Number(pool.available) / XLM,
      donated: Number(pool.total_donated) / XLM,
      paid: Number(pool.total_paid) / XLM,
      households: pool.households,
      regions: Object.entries(regions).map(([code, r]) => ({
        code, lat: r.lat / 10_000, lon: r.lon / 10_000, households: r.households,
      })),
    });
  } catch (e) {
    console.error(e);
    return Response.json({ error: "network" }, { status: 502 });
  }
}
