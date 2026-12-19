"use client";
import { useCallback, useEffect, useState } from "react";
import { CONTRACT_ID } from "@/lib/chain";
import { donate } from "@/lib/donate";
import { QUAKES, type Country } from "@/lib/quakes";
import { CITIES, LANGS, NAME, SOURCES, TEXT, type Lang } from "@/lib/text";
import QuakeMap, { type Phase, type Region } from "./QuakeMap";

type State = { rates: Record<string, number | null>; available: number; paid: number; households: number; regions: Region[] };
type Share = { home: number; region: string; amount: number; hash?: string };
type Run = { phase: Phase; busy: boolean; report?: string; confirm?: string; shares: Share[]; magnitudes: number[]; seconds?: number; error?: string };

const IDLE: Run = { phase: "idle", busy: false, shares: [], magnitudes: [] };
const EXPERT = "https://stellar.expert/explorer/testnet";
const COUNTRIES: Country[] = ["turkiye", "chile"];
const LOCALE = { en: "en-GB", es: "es-CL", tr: "tr-TR" };
const AMOUNTS = [100, 500, 1000];

async function step(body: object) {
  const res = await fetch("/api/replay", { method: "POST", body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: "network" }));
  if (!res.ok) throw new Error(data.error ?? "network");
  return data;
}

export default function Page() {
  const [lang, setLang] = useState<Lang>("en");
  const [country, setCountry] = useState<Country>("turkiye");
  const [state, setState] = useState<State | null>(null);
  const [cities, setCities] = useState<Record<string, { received: number; payments: number }> | null>(null);
  const [watch, setWatch] = useState<Record<Country, number | null> | null>(null);
  const [offline, setOffline] = useState(false);
  const [run, setRun] = useState<Run>(IDLE);
  const [amount, setAmount] = useState(500);
  const [gift, setGift] = useState<{ stage?: number; hash?: string; amount?: number; error?: string }>({});
  const t = TEXT[lang];
  const quake = QUAKES[country];
  const nf = new Intl.NumberFormat(LOCALE[lang], { maximumFractionDigits: 0 });
  const nf1 = new Intl.NumberFormat(LOCALE[lang], { maximumFractionDigits: 1 });

  const refresh = useCallback(async () => {
    fetch("/api/cities").then((r) => (r.ok ? r.json() : null)).then((c) => c && setCities(c)).catch(() => {});
    try {
      const res = await fetch("/api/state");
      if (!res.ok) throw new Error();
      setState(await res.json());
      setOffline(false);
    } catch { setOffline(true); }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    fetch("/api/watch").then((r) => (r.ok ? r.json() : null)).then(setWatch).catch(() => setWatch(null));
  }, []);
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);

  async function replay() {
    setRun({ ...IDLE, busy: true });
    const mag = (i: number) => new Intl.NumberFormat(LOCALE[lang], { minimumFractionDigits: 1 }).format(run.magnitudes[i]);
  const started = performance.now();
    try {
      const first = await step({ step: "report", country });
      setRun((r) => ({ ...r, phase: "reported", report: first.hash, magnitudes: [first.magnitude] }));
      const second = await step({ step: "confirm", country, quakeId: first.quakeId });
      const shares: Share[] = second.shares;
      setRun((r) => ({ ...r, phase: "confirmed", confirm: second.hash, shares, magnitudes: [...r.magnitudes, second.magnitude] }));
      // Three paying accounts work side by side; each sends one payment at a time.
      await Promise.all([0, 1, 2].map(async (lane) => {
        for (const s of shares.filter((x) => x.home % 3 === lane)) {
          const { hash } = await step({ step: "pay", country, quakeId: first.quakeId, home: s.home });
          setRun((r) => ({ ...r, shares: r.shares.map((x) => (x.home === s.home ? { ...x, hash } : x)) }));
        }
      }));
      setRun((r) => ({ ...r, busy: false, seconds: Math.round((performance.now() - started) / 1000) }));
    } catch (e) {
      setRun((r) => ({ ...r, busy: false, error: (e as Error).message }));
    }
    void refresh();
  }

  async function give(e: React.FormEvent) {
    e.preventDefault();
    setGift({ stage: 0 });
    try {
      const hash = await donate(amount, (stage) => setGift({ stage }));
      setGift({ hash, amount });
      void refresh();
    } catch (err) {
      setGift({ error: (err as Error).message === "friendbot" ? "friendbot" : "network" });
    }
  }

  const rate = state?.rates[quake.currency];
  const money = new Intl.NumberFormat(LOCALE[lang], { style: "currency", currency: quake.currency, currencyDisplay: "code", maximumFractionDigits: 0 });
  const paid = Object.fromEntries(run.shares.filter((s) => s.hash).map((s) => [s.region, s.amount]));
  const ranking = quake.regions.map((code) => ({ code, received: 0, payments: 0, ...cities?.[code] })).sort((a, b) => b.received - a.received);
  const top = Math.max(1, ...ranking.map((r) => r.received));
  const error = (code?: string) => code && <p className="error" role="alert">{t.errors[code] ?? t.errors.network}</p>;
  const tx = (hash?: string, text = t.view) => hash && <a href={`${EXPERT}/tx/${hash}`} target="_blank" rel="noreferrer" aria-label={t.view}>{text}</a>;
  const mag = (i: number) => new Intl.NumberFormat(LOCALE[lang], { minimumFractionDigits: 1 }).format(run.magnitudes[i]);
  const started = run.busy || run.phase !== "idle";

  return (
    <>
      <section className="stage">
        <div className={`sea ${country}-view`}>
          <QuakeMap country={country} regions={state?.regions ?? []} phase={run.phase} paid={paid} alt={t.mapAlt(t.countries[country])} />
          <header>
            <strong className="brand">{NAME}</strong>
            <span>{t.testnet}</span>
            <nav>{(Object.keys(LANGS) as Lang[]).map((l) => <button key={l} lang={l} aria-pressed={l === lang} onClick={() => setLang(l)}>{LANGS[l]}</button>)}</nav>
          </header>
          <div className="lead">
            <h1>{t.title}</h1>
            <p>{t.intro}</p>
          </div>
          <div className="legend">
            {run.phase === "confirmed" ? (
              <ul><li className="near">{t.near}</li><li className="middle">{t.middle}</li><li className="far">{t.far}</li></ul>
            ) : (
              <>
                <p>{t.heat}</p>
                <div className="ramp"><span>{t.few}</span><i /><span>{t.many}</span></div>
                <ul><li className="fault">{t.faults}</li><li className="plate">{t.plates}</li></ul>
              </>
            )}
          </div>
        </div>

        <aside>
          <div className="switch">
            {COUNTRIES.map((c) => (
              <button key={c} aria-pressed={c === country} disabled={run.busy} onClick={() => { setCountry(c); setRun(IDLE); }}>
                {t.countries[c]}<small>{t.dates[c]}</small>
              </button>
            ))}
          </div>
          <dl>
            <div className="big"><dt>{t.ready}</dt><dd>{state ? nf.format(state.available) : "–"} <small>XLM</small></dd>{rate && state ? <p>{t.worth(money.format(state.available * rate))}</p> : null}</div>
            <div><dt>{t.sent}</dt><dd>{state ? nf.format(state.paid) : "–"} XLM</dd></div>
            <div><dt>{t.homes}</dt><dd>{state ? state.households : "–"}</dd></div>
          </dl>
          {offline && error("network")}
          {watch && (
            <p className="watch">
              <b>{t.watch}</b> {watch[country] ? t.strongest(nf1.format(watch[country]!)) : t.quiet}
            </p>
          )}

          <div className="replay">
            {!started && <p>{t.replayIntro[country]}</p>}
            {started && (
              <ol aria-live="polite">
                <li className={run.report ? "ok" : "now"}>{run.report ? t.s1("USGS", mag(0)) : t.s1wait} {tx(run.report)}</li>
                {run.report && <li className={run.confirm ? "ok" : "now"}>{run.confirm ? t.s2("EMSC", mag(1)) : t.s2wait} {tx(run.confirm)}</li>}
                {run.confirm && (
                  <li className={run.seconds ? "ok" : "now"}>
                    {run.seconds ? t.done(run.shares.length, run.seconds) : t.s3}
                    <ul>
                      {run.shares.map((s) => (
                        <li key={s.home} className={s.hash ? "" : "wait"}>
                          <span>{CITIES[s.region] ?? s.region}</span><b>{nf1.format(s.amount)} XLM</b>{s.hash ? tx(s.hash, t.see) : <i />}
                        </li>
                      ))}
                    </ul>
                  </li>
                )}
              </ol>
            )}
            {error(run.error)}
            <button className="primary" onClick={replay} disabled={run.busy}>{run.busy ? t.running : started ? t.again : t.replay}</button>
          </div>
        </aside>
      </section>

      <main>
        <section className="problem">
          <h2>{t.problem}</h2>
          <p>{t.problemText}</p>
          <div className="evidence">
            {COUNTRIES.map((c) => (
              <div key={c}>
                <h3>{t.countries[c]}, {t.dates[c]}</h3>
                {t.facts[c].map((f) => (
                  <article key={f.big}>
                    <strong>{f.big}</strong>
                    <p>{f.text}</p>
                    {f.bar && <div className="meter" role="img" aria-label={f.of}><i style={{ width: `${(100 * f.bar[0]) / f.bar[1]}%` }} /></div>}
                    <small>{f.of && <span>{f.of}</span>}<a href={SOURCES[f.src]} target="_blank" rel="noreferrer">{t.source}</a></small>
                  </article>
                ))}
              </div>
            ))}
          </div>
        </section>

        {cities && (
          <section className="cities">
            <h2>{t.cities}</h2>
            <p>{t.citiesText}</p>
            <div className="switch">
              {COUNTRIES.map((c) => (
                <button key={c} aria-pressed={c === country} disabled={run.busy} onClick={() => { setCountry(c); setRun(IDLE); }}>{t.countries[c]}</button>
              ))}
            </div>
            <table>
              <thead><tr><th>{t.city}</th><th><span className="sr">{t.received}</span></th><th>{t.received}</th><th>{t.times}</th></tr></thead>
              <tbody>
                {ranking.map((r) => (
                  <tr key={r.code} className={r.received ? "" : "zero"}>
                    <th>{CITIES[r.code]}</th>
                    <td>{r.received ? <i style={{ width: `${(100 * r.received) / top}%` }} /> : <small>{t.none}</small>}</td>
                    <td><b>{nf1.format(r.received)} XLM</b>{rate && r.received ? <small>{money.format(r.received * rate)}</small> : null}</td>
                    <td>{r.payments}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        <section>
          <h2>{t.solve}</h2>
          <ul className="solve">{t.solveList.map(([h, x]) => <li key={h}><h3>{h}</h3><p>{x}</p></li>)}</ul>
        </section>

        <section className="split">
          <div>
            <h2>{t.how}</h2>
            <p>{t.howText[country]}</p>
            <h3>{t.safe}</h3>
            <ul className="lines">{t.safeList.map((x) => <li key={x}>{x}</li>)}</ul>
          </div>
          <table>
            <thead><tr><th>{t.zone}</th><th>{t.distance}</th><th>{t.part}</th></tr></thead>
            <tbody>
              {[[0, quake.radii[0]], [quake.radii[0], quake.radii[1]], [quake.radii[1], quake.radii[2]]].map(([a, b], i) => (
                <tr key={b} className={["near", "middle", "far"][i]}><th>{t.zoneNames[i]}</th><td>{t.upTo(a, b)}</td><td><span style={{ width: `${(3 - i) * 2.25}rem` }} />{t.parts[i]}</td></tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="give">
          <div>
            <h2>{t.giveTitle}</h2>
            <p>{t.giveText}</p>
          </div>
          <form onSubmit={give}>
            <fieldset disabled={gift.stage !== undefined}>
              <legend>{t.amount}</legend>
              {AMOUNTS.map((a) => (
                <label key={a}><input type="radio" name="amount" checked={amount === a} onChange={() => setAmount(a)} /><span>{nf.format(a)}</span></label>
              ))}
            </fieldset>
            <button className="primary" disabled={gift.stage !== undefined}>{gift.stage !== undefined ? t.giving[gift.stage] : t.give(nf.format(amount))}</button>
            <div aria-live="polite">{gift.hash && <p>{t.gave(nf.format(gift.amount!))} {tx(gift.hash)}</p>}{error(gift.error)}</div>
          </form>
        </section>

        <footer><a href={`${EXPERT}/contract/${CONTRACT_ID}`} target="_blank" rel="noreferrer">{t.contract}</a><p>{t.credits}</p></footer>
      </main>
    </>
  );
}
