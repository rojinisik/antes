"use client";
import { geoCircle, geoMercator, geoPath } from "d3-geo";
import { useEffect, useMemo, useState } from "react";
import map from "@/lib/map.json";
import { QUAKES, type Country } from "@/lib/quakes";
import { CITIES } from "@/lib/text";

export type Region = { code: string; lat: number; lon: number };
export type Phase = "idle" | "reported" | "confirmed";
type Props = { country: Country; regions: Region[]; phase: Phase; paid: Record<string, number>; alt: string };

// Where each label sits, so neighbouring cities do not collide.
const SIDE: Record<string, [number, number, "start" | "end" | "middle"]> = {
  MARAS: [-10, -8, "end"], GAZIANTEP: [2, 24, "middle"], HATAY: [-11, 12, "end"], ADANA: [-11, 2, "end"],
  MALATYA: [11, -5, "start"], CONCEPCION: [-11, 12, "end"], CONSTITUCION: [-11, -4, "end"], VALPARAISO: [-11, -2, "end"],
};

export default function QuakeMap({ country, regions, phase, paid, alt }: Props) {
  const m = map[country];
  const { epicentre: centre, radii, regions: codes } = QUAKES[country];
  const { project, circle, epicentre } = useMemo(() => {
    const projection = geoMercator().scale(m.scale).translate(m.translate as [number, number]);
    const path = geoPath(projection).digits(1);
    const at: [number, number] = [centre[0], centre[1]];
    return {
      project: projection,
      epicentre: projection(at)!,
      circle: (km: number) => path(geoCircle().center(at).radius(km / 111.195)()) ?? "",
    };
  }, [m, centre]);

  const [reach, setReach] = useState(0);
  useEffect(() => {
    if (phase !== "confirmed") return setReach(0);
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return setReach(radii[2]);
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min((now - start) / 1800, 1);
      setReach(radii[2] * (1 - (1 - t) ** 3));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [phase, radii]);

  const [hx, hy, hw, hh] = m.heat;
  return (
    <svg className={`map ${country} ${phase}`} viewBox={`0 0 ${map.width} ${map.height}`} preserveAspectRatio="xMidYMid slice" role="img" aria-label={alt}>
      <path d={m.others} className="neighbours" />
      <path d={m.country} className="country" />
      <image href={`/heat-${country}.png`} x={hx} y={hy} width={hw} height={hh} preserveAspectRatio="none" className="heat" />
      <path d={m.country} className="border" />
      <path d={m.faults} className="faults" />
      <path d={m.plates} className="plates" />
      {reach > 1 && (
        <g className="rings">
          {[2, 1, 0].map((i) => <path key={i} d={circle(Math.min(reach, radii[i]))} className={`ring ${["near", "middle", "far"][i]}`} />)}
        </g>
      )}
      {phase !== "idle" && (
        <g transform={`translate(${epicentre[0]} ${epicentre[1]})`} className="epicentre">
          {phase === "reported" && <circle r="16" className="pulse" />}
          <path d="M-8-8 8 8M8-8-8 8" className="halo" /><path d="M-8-8 8 8M8-8-8 8" />
        </g>
      )}
      {regions.filter((r) => (codes as readonly string[]).includes(r.code)).map((r) => {
        const [x, y] = project([r.lon, r.lat])!;
        const [dx, dy, anchor] = SIDE[r.code] ?? [11, 4, "start"];
        const amount = paid[r.code];
        return (
          <g key={r.code} transform={`translate(${x} ${y})`} className={amount ? "city paid" : "city"}>
            <circle r={amount ? 6 : 4.5} />
            <text x={dx} y={dy} textAnchor={anchor}>
              {CITIES[r.code] ?? r.code}
              {amount ? <tspan x={dx} dy="15" className="amount">+{Math.round(amount)} XLM</tspan> : null}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
