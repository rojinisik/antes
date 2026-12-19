// Builds lib/map.json. Needs the GEM Global Active Faults file (CC BY-SA 4.0):
// https://github.com/GEMScienceTools/gem-global-active-faults (geojson/gem_active_faults_harmonized.geojson)
// Usage: npm run map -- path/to/gem_active_faults_harmonized.geojson
import fs from "node:fs";
import { feature } from "topojson-client";
import { geoMercator, geoPath } from "d3-geo";

const W = 1000, H = 560, PAD = 420;
const topo = JSON.parse(fs.readFileSync("node_modules/world-atlas/countries-50m.json"));
const land = feature(topo, topo.objects.countries).features;
const faults = JSON.parse(fs.readFileSync(process.argv[2])).features.filter((f) => f.geometry);
const density = JSON.parse(fs.readFileSync("data/quake-density.json"));
const VIEW = {
  turkiye: { id: "792", fit: [[25.6, 35.8], [44.9, 42.2]] },
  chile: { id: "152", fit: [[-79, -41.6], [-64, -30.6]] },
};
const out = { width: W, height: H };
for (const [name, v] of Object.entries(VIEW)) {
  const p = geoMercator().fitExtent([[20, 20], [W - 20, H - 20]], { type: "MultiPoint", coordinates: v.fit });
  p.clipExtent([[-PAD, -PAD], [W + PAD, H + PAD]]);
  const path = geoPath(p).digits(1);
  const join = (fs_) => fs_.map((f) => path(f)).filter(Boolean).join("");
  const d = density[name];
  const [x0, y1] = p([d.west, d.south]), [x1, y0] = p([d.west + d.w / 2, d.south + d.h / 2]);
  const plate = (f) => f.properties.catalog_name === "Bird 2003" || /subduction/i.test(f.properties.slip_type ?? "");
  out[name] = {
    scale: p.scale(), translate: p.translate(),
    country: join(land.filter((f) => f.id === v.id)), others: join(land.filter((f) => f.id !== v.id)),
    faults: join(faults.filter((f) => !plate(f))), plates: join(faults.filter(plate)),
    heat: [x0, y0, x1 - x0, y1 - y0].map((n) => Math.round(n * 10) / 10),
  };
}
fs.writeFileSync("lib/map.json", JSON.stringify(out));
console.log("map bytes", fs.statSync("lib/map.json").size);
