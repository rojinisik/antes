/** Earthquake measurements, read live from two independent agencies. */
export type Report = { lat: number; lon: number; mag_x10: number; occurred_at: number; replay: boolean };
export type Agency = "USGS" | "EMSC";

const URLS: Record<Agency, string> = {
  USGS: "https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson",
  EMSC: "https://www.seismicportal.eu/fdsnws/event/1/query?format=json",
};
type Feature = { geometry: { coordinates: number[] }; properties: { mag: number; time: number | string } };
const iso = (seconds: number) => new Date(seconds * 1000).toISOString().slice(0, 19);

export async function query(agency: Agency, from: number, to: number, minMagnitude: number, box?: number[]): Promise<Report[]> {
  const area = box ? `&minlongitude=${box[0]}&minlatitude=${box[1]}&maxlongitude=${box[2]}&maxlatitude=${box[3]}` : "";
  const res = await fetch(`${URLS[agency]}&starttime=${iso(from)}&endtime=${iso(to)}&minmagnitude=${minMagnitude}${area}`, {
    cache: "no-store", signal: AbortSignal.timeout(12_000),
  });
  if (res.status === 204) return []; // EMSC: nothing found
  if (!res.ok) throw new Error(`source: ${agency} ${res.status}`);
  const { features } = (await res.json()) as { features: Feature[] };
  return features.map(({ geometry: { coordinates: [lon, lat] }, properties: p }) => ({
    lat: Math.round(lat * 10_000), lon: Math.round(lon * 10_000),
    mag_x10: Math.round(p.mag * 10), occurred_at: Math.floor(new Date(p.time).getTime() / 1000), replay: false,
  }));
}

/** One agency's own measurement of a past earthquake, for a replay. */
export async function measure(agency: Agency, around: number): Promise<Report> {
  const found = await query(agency, around - 120, around + 120, 7);
  if (!found.length) throw new Error(`source: ${agency} has no match`);
  return { ...found.reduce((a, b) => (b.mag_x10 > a.mag_x10 ? b : a)), replay: true };
}

/** Roughly the contract's own test for "both agencies mean the same earthquake". */
export const agree = (a: Report, b: Report) =>
  Math.abs(a.occurred_at - b.occurred_at) <= 120 && Math.abs(a.mag_x10 - b.mag_x10) <= 5 &&
  Math.hypot(a.lat - b.lat, (a.lon - b.lon) * Math.cos((a.lat / 10_000) * (Math.PI / 180))) * 0.0111 <= 100;
