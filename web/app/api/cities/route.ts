import demo from "@/demo.json";
import { payments, read } from "@/lib/chain";

export const dynamic = "force-dynamic";

/** Total received and number of payments per region. */
export async function GET() {
  try {
    const homes = demo.households as { region: string; address: string }[];
    const region = new Map(homes.map((h) => [h.address, h.region]));
    const { quakes } = await read<{ quakes: number }>("get_pool");
    const cities = Object.fromEntries(homes.map((h) => [h.region, { received: 0, payments: 0 }]));
    for (const p of await payments(quakes, homes.map((h) => h.address))) {
      const city = cities[region.get(p.address)!];
      city.received += p.amount;
      city.payments += 1;
    }
    return Response.json(cities);
  } catch (e) {
    console.error(e);
    return Response.json({ error: "network" }, { status: 502 });
  }
}
