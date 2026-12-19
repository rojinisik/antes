import { Keypair } from "@stellar/stellar-sdk";
import demo from "@/demo.json";
import { arg, read, send } from "@/lib/chain";
import { agree, query, type Report } from "@/lib/sources";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Quake = { report: Omit<Report, "occurred_at"> & { occurred_at: bigint }; first_source: string; status: number };
const homes = demo.households as { region: string; address: string }[];

/**
 * Looks for new earthquakes that both agencies report, then reports, confirms and pays.
 * Every step checks the contract first, so a run that stops halfway is finished by the next one.
 */
export async function GET(req: Request) {
  const { SOURCE_A_SECRET, SOURCE_B_SECRET, PAYER_SECRET, CRON_SECRET } = process.env;
  if (!CRON_SECRET || req.headers.get("authorization") !== `Bearer ${CRON_SECRET}`) return new Response("Unauthorized", { status: 401 });
  if (!SOURCE_A_SECRET || !SOURCE_B_SECRET || !PAYER_SECRET) return Response.json({ error: "setup" }, { status: 503 });
  const usgsKey = Keypair.fromSecret(SOURCE_A_SECRET), emscKey = Keypair.fromSecret(SOURCE_B_SECRET), payer = Keypair.fromSecret(PAYER_SECRET);

  const now = Math.floor(Date.now() / 1000);
  const [usgs, emsc] = await Promise.all((["USGS", "EMSC"] as const).map((a) => query(a, now - 2 * 86_400, now, 6)));
  const result: { magnitude: number; quakeId?: number; paid: number }[] = [];

  for (const first of usgs) {
    const second = emsc.find((e) => agree(first, e));
    if (!second) continue;
    const zones = await read<{ weight: number; households: number }[]>("preview", arg.i32(first.lat), arg.i32(first.lon), arg.u32(Math.min(first.mag_x10, second.mag_x10)));
    if (!zones.some((z) => z.weight > 0 && z.households > 0)) continue;

    let { quakes } = await read<{ quakes: number }>("get_pool");
    let id: number | undefined, quake: Quake | undefined;
    for (let i = quakes; i > 0 && i > quakes - 20; i--) {
      const q = await read<Quake>("get_quake", arg.u32(i));
      if (!q.report.replay && agree(first, { ...q.report, occurred_at: Number(q.report.occurred_at) })) { id = i; quake = q; break; }
    }
    if (!id) {
      await send(usgsKey, "report", arg.address(usgsKey.publicKey()), arg.report(first));
      ({ quakes } = await read<{ quakes: number }>("get_pool"));
      id = quakes;
    }
    if (!quake || quake.status === 0) await send(emscKey, "confirm", arg.address(emscKey.publicKey()), arg.u32(id), arg.report(second));

    let paid = 0;
    for (const { address } of homes) {
      if ((await read<bigint>("share_of", arg.u32(id), arg.address(address))) > 0n) {
        await send(payer, "pay", arg.u32(id), arg.address(address));
        paid++;
      }
    }
    result.push({ magnitude: first.mag_x10 / 10, quakeId: id, paid });
  }
  return Response.json({ checked: { usgs: usgs.length, emsc: emsc.length }, result });
}
