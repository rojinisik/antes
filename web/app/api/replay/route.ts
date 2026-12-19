import "server-only";
import { Keypair } from "@stellar/stellar-sdk";
import demo from "@/demo.json";
import { arg, read, send, XLM } from "@/lib/chain";
import { isCountry, QUAKES } from "@/lib/quakes";
import { measure } from "@/lib/sources";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const homes = demo.households as { region: string; address: string }[];
const COOLDOWN = 45; // seconds between replays, so visitors do not drain the demo pool
const fail = (error: string, status: number) => Response.json({ error }, { status });

/** One step per request, so the page can show each real transaction as it lands. */
export async function POST(req: Request) {
  const { SOURCE_A_SECRET, SOURCE_B_SECRET, PAYER_SECRET } = process.env;
  if (!SOURCE_A_SECRET || !SOURCE_B_SECRET || !PAYER_SECRET || !homes.length) return fail("setup", 503);
  const a = Keypair.fromSecret(SOURCE_A_SECRET);
  const b = Keypair.fromSecret(SOURCE_B_SECRET);
  const payer = Keypair.fromSecret(PAYER_SECRET);

  try {
    const { step, country, quakeId, home } = await req.json();
    if (!isCountry(country)) return fail("input", 400);
    const quake = QUAKES[country];

    if (step === "report") {
      const pool = await read<{ available: bigint; quakes: number }>("get_pool");
      if (pool.available < BigInt(20 * XLM)) return fail("empty", 409);
      if (pool.quakes > 0) {
        const last = await read<{ reported_at: bigint }>("get_quake", arg.u32(pool.quakes));
        if (Date.now() / 1000 - Number(last.reported_at) < COOLDOWN) return fail("busy", 429);
      }
      const seen = await measure("USGS", quake.at);
      const hash = await send(a, "report", arg.address(a.publicKey()), arg.report(seen));
      const { quakes } = await read<{ quakes: number }>("get_pool");
      return Response.json({ hash, quakeId: quakes, magnitude: seen.mag_x10 / 10 });
    }

    if (!Number.isInteger(quakeId) || quakeId < 1) return fail("input", 400);

    if (step === "confirm") {
      const seen = await measure("EMSC", quake.at);
      const hash = await send(b, "confirm", arg.address(b.publicKey()), arg.u32(quakeId), arg.report(seen));
      const local = homes.map((h, i) => ({ ...h, home: i })).filter((h) => (quake.regions as readonly string[]).includes(h.region));
      const shares = await Promise.all(local.map(async (h) => ({
        home: h.home,
        region: h.region,
        amount: Number(await read<bigint>("share_of", arg.u32(quakeId), arg.address(h.address))) / XLM,
      })));
      return Response.json({ hash, magnitude: seen.mag_x10 / 10, shares: shares.filter((s) => s.amount > 0) });
    }

    if (step === "pay") {
      if (!Number.isInteger(home) || !homes[home]) return fail("input", 400);
      // Anyone may trigger a payment, so three accounts share the work.
      const signer = [a, b, payer][home % 3];
      const hash = await send(signer, "pay", arg.u32(quakeId), arg.address(homes[home].address));
      return Response.json({ hash });
    }
    return fail("input", 400);
  } catch (e) {
    console.error(e);
    return fail(String(e).includes("source:") ? "source" : "network", 502);
  }
}
