<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/img/logo-dark.png">
    <img src="docs/img/logo-light.png" alt="Antes" width="360">
  </picture>
</p>

<h3 align="center">Give before the earthquake. Help won't be late.<br>An earthquake relief pool on Stellar, for Türkiye and Chile.</h3>

<p align="center">
  <a href="https://antes-two.vercel.app"><b>Live demo</b></a> ·
  <a href="https://stellar.expert/explorer/testnet/contract/CB4RFHJBEVH36UDVR4D227YGMFFP6IYO3DHJRFIO576XCAKTACUVZB7D">Contract</a> ·
  <a href="#3-minute-jury-walkthrough">Jury walkthrough</a> ·
  <a href="#live-on-chain-proofs">On-chain proofs</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#quickstart">Quickstart</a> ·
  <a href="#resumen-en-español">Español</a> ·
  <a href="#türkçe-özet">Türkçe</a>
</p>

<p align="center">
  <img alt="Stellar testnet" src="https://img.shields.io/badge/Stellar-testnet-170f21">
  <img alt="Soroban SDK 30.1" src="https://img.shields.io/badge/Soroban%20SDK-30.1-d04480">
  <img alt="Rust" src="https://img.shields.io/badge/contract-Rust-b7410e">
  <img alt="Reflector" src="https://img.shields.io/badge/oracle-Reflector-f77f3f">
  <img alt="Tests" src="https://img.shields.io/badge/contract%20tests-16-0a7a4a">
  <img alt="Vercel" src="https://img.shields.io/badge/deployed-Vercel-000">
</p>

---

## Executive summary

After an earthquake people give fast, but the money arrives late: it still has to be collected, approved and moved. **Antes ("before" in Spanish) fills the pool before the ground shakes.** When two agencies measure the same earthquake, a Soroban contract splits the money by distance and pays pre-registered households. In our testnet replays, seven households were paid **20 seconds** after the first report.

| Who | What they get |
|---|---|
| **Families** | Money arrives without an application, a signature or a fee |
| **Donors** | Every donation and payment can be checked on Stellar, city by city |
| **Local organisations** | They register households in calm times, not in the middle of a crisis |
| **Türkiye and Chile** | One pool, two earthquake countries: someone in İzmir can stand ready for Concepción |

### The problem, with sources

| Country | What happened | Source |
|---|---|---|
| Türkiye, 2023 | 41 of the 115 billion lira pledged on a TV fundraiser were still not deposited on 14 March, a month later | [Haberler](https://www.haberler.com/ekonomi/turkiye-tek-yurek-kampanyasinda-soz-verilen-41-15696718-haberi/) |
| Türkiye, 2023 | The UN appeal was launched 10 days after the earthquakes | [Inter-agency evaluation](https://www.unhcr.org/sites/default/files/2025-08/iahe-evaluation-report-turkiye-and-syria-main-report-english.pdf) |
| Türkiye, 2023 | That appeal was 7.2% funded by 24 February | [OCHA](https://reliefweb.int/report/turkiye/turkiye-2023-earthquakes-situation-report-no-4-23-february-2023) |
| Chile, 2010 | The National Reconstruction Fund had received about 15 million dollars by May 2011. Its first-year goal was 150 million | [CIPER](https://www.ciperchile.cl/2011/05/12/el-primer-ano-de-la-reconstruccion-no-se-financio/) |
| Chile, 2010 | A 10 million dollar pledge for schools took about ten months to reach the fund | [CIPER](https://www.ciperchile.cl/2011/05/12/el-primer-ano-de-la-reconstruccion-no-se-financio/) |

### Evaluation matrix

| What the hackathon asks for | What Antes ships |
|---|---|
| **Payments & Remittances** | Donations from anywhere, paid out to households in two countries by rule |
| **A working demo** | Deployed contract, a site in three languages, real testnet transactions at every step |
| **A real problem for real users** | Sourced figures from 2010 and 2023, both replayed with the agencies' own measurements |
| **Built on Stellar** | Soroban contract in Rust, Stellar Asset Contract payments, sub-cent fees |
| **Ecosystem tools** | **Reflector** for lira and peso values, read from its mainnet oracle contracts |

## Interface preview

| | |
|---|---|
| ![Türkiye with faults and past earthquakes](docs/img/hero.jpg) | ![Chile with the subduction zone](docs/img/chile.jpg) |
| **Türkiye.** Active faults, and where earthquakes of magnitude 5+ happened since 1973 | **Chile.** The same map along the subduction zone |
| ![Payment zones after a replay](docs/img/zones.jpg) | ![Money received per city](docs/img/cities.jpg) |
| **Payment zones** of the replay listed under on-chain proofs | **Money per city**, read from the contract's storage |

<sub>Figures are the contract's values after the fourth replay.</sub>

## Architecture

```mermaid
flowchart LR
  subgraph Agencies["Earthquake agencies"]
    U[USGS]:::a
    E[EMSC]:::a
  end
  D[Donors] -- donate --> K[("Antes contract<br/>Soroban / Rust")]
  O[Local organisations] -- register --> K
  U -- measurement 1 --> S["Site server<br/>watch + replay"]
  E -- measurement 2 --> S
  S -- "report (source A)" --> K
  S -- "confirm (source B)" --> K
  S -- "pay (anyone can)" --> K
  K -- share by zone --> H[Registered households]
  R["Reflector<br/>mainnet oracles"]:::r --> S
  S --> W[Website EN / ES / TR]
  classDef a fill:#f77f3f,stroke:#170f21,color:#170f21
  classDef r fill:#ffe08a,stroke:#170f21,color:#170f21
```

```mermaid
sequenceDiagram
  participant D as Donor
  participant O as Local organisation
  participant C as Contract
  participant A as USGS
  participant B as EMSC
  participant H as Household
  D->>C: donate (final, nobody can withdraw it)
  O->>C: register household in a region
  Note over A,B: Earthquake, magnitude 6.0 or more
  A->>C: report(location, magnitude, time)
  Note over C: One source is not enough, nothing moves
  B->>C: confirm(own measurement)
  C->>C: same earthquake? zones, shares, 50% cap
  C->>H: pay (no signature needed from the family)
  Note over C: After 90 days unpaid shares return to the pool
```

### Earthquake data

| Source | What we take | When |
|---|---|---|
| [USGS](https://earthquake.usgs.gov/fdsnws/event/1/) | Location, magnitude, time | First report, fetched live |
| [EMSC](https://www.seismicportal.eu/) | Its own location, magnitude, time | Confirmation, fetched live |

The contract accepts the pair only if they are within **120 seconds, 100 km and 0.5 magnitude** of each other. It then uses the smaller magnitude. `GET /api/cron` runs the same steps for new earthquakes without anyone pressing a button.

### Payment zones

| Magnitude | Nearest, 3 parts | Middle, 2 parts | Outer, 1 part |
|---|---|---|---|
| 6.0 to 6.4 | 15 km | 30 km | 60 km |
| 6.5 to 6.9 | 30 km | 60 km | 110 km |
| 7.0 to 7.4 | 50 km | 100 km | 180 km |
| 7.5 to 7.9 | 80 km | 160 km | 280 km |
| 8.0 and above | 130 km | 260 km | 420 km |

Zones grow with magnitude for a reason: in 2023 Antakya was 137 km from the epicentre, so a fixed 100 km circle would have missed it.

`share = parts × min(free pool × 50% ÷ total parts, maximum payout ÷ 3)`

### Contract safety invariants

| Invariant | Enforced by |
|---|---|
| Nobody can withdraw the pool, the admin included | No such function exists; money leaves only through `pay` |
| One source alone cannot release money | `confirm` rejects the address that sent the first report |
| Two reports must describe the same earthquake | Time, distance and magnitude checks in `confirm` |
| The same earthquake cannot pay twice | Duplicate check in `report` and `confirm` |
| One earthquake cannot empty the pool | `cap_bps` (50%) and `max_payout` |
| A household is paid once per earthquake | `Paid(earthquake, household)` record in `pay` |
| Nobody can join after the earthquake | `registered_at` is compared with the earthquake's time |
| One organisation cannot register without limit | Quota per organisation in `register` |

## Live on-chain proofs

| Item | Address (Stellar testnet) |
|---|---|
| Contract | [`CB4RFHJBEVH36UDVR4D227YGMFFP6IYO3DHJRFIO576XCAKTACUVZB7D`](https://stellar.expert/explorer/testnet/contract/CB4RFHJBEVH36UDVR4D227YGMFFP6IYO3DHJRFIO576XCAKTACUVZB7D) |
| Pool token (test XLM) | [`CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`](https://stellar.expert/explorer/testnet/contract/CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC) |
| Source A | [`GDNNBISRJCW6O64YOXMIS2YKKJRQIUOBACKBYXB4JX2SB2T6WTUQ4VMF`](https://stellar.expert/explorer/testnet/account/GDNNBISRJCW6O64YOXMIS2YKKJRQIUOBACKBYXB4JX2SB2T6WTUQ4VMF) |
| Source B | [`GDFI5NNCG7B37JMOD5TTK2B55Q3NL4FQGQ2QI56UCSQTVBRYXUVHXM3A`](https://stellar.expert/explorer/testnet/account/GDFI5NNCG7B37JMOD5TTK2B55Q3NL4FQGQ2QI56UCSQTVBRYXUVHXM3A) |

**One full replay of 6 February 2023, with live USGS and EMSC data.** 20 seconds from the first report to the last payment, on 19 December 2026:

| Time (UTC) | Step | Transaction |
|---|---|---|
| 21:08:21 | USGS measurement reported (M 7.8) | [`e0e13888…901063`](https://stellar.expert/explorer/testnet/tx/e0e1388834a2648c04525c0578ea077c6f1cc817b21174849422a86858901063) |
| 21:08:26 | EMSC measurement confirmed, shares fixed | [`75007229…0a0cec`](https://stellar.expert/explorer/testnet/tx/75007229b53bbd68951ad0a386cd77a0d89a742c9412146aab2bf517ff0a0cec) |
| 21:08:31 | Kahramanmaraş paid, 225 XLM | [`5d4da94b…7ebf1d`](https://stellar.expert/explorer/testnet/tx/5d4da94b27d1730a4e7d723e6d6f158d90df1d4822f07a7ca62c81557e7ebf1d) |
| 21:08:31 | Gaziantep paid, 225 XLM | [`414fb2ac…dd99d4`](https://stellar.expert/explorer/testnet/tx/414fb2ac42b1537dae2f4ffbc2aae15105908359c30d271660afd2db2ddd99d4) |
| 21:08:31 | Antakya paid, 150 XLM | [`c29f068f…9ef782`](https://stellar.expert/explorer/testnet/tx/c29f068f12bded68e234883e964e7763b457e02f385ab535d70de6fda79ef782) |
| 21:08:36 | Adıyaman paid, 150 XLM | [`61c7c9bc…21f01e`](https://stellar.expert/explorer/testnet/tx/61c7c9bc725da8144542f817a1673dcf5a44456f62a8c00686abe0fd9521f01e) |
| 21:08:36 | Adana paid, 150 XLM | [`c07b51bf…842311`](https://stellar.expert/explorer/testnet/tx/c07b51bf657e4096b761ca624248bd4b9d14a7ad23217978639fd2816e842311) |
| 21:08:36 | Şanlıurfa paid, 150 XLM | [`85109880…773553`](https://stellar.expert/explorer/testnet/tx/85109880c6a466da9b029fe32dfc819d65c5afb977cf8723c6af84c92c773553) |
| 21:08:41 | Malatya paid, 75 XLM | [`7a63385a…6ee0c1`](https://stellar.expert/explorer/testnet/tx/7a63385a499a08e1ae26ee91f15f77d7e81e47e33e159caac2b22feadb6ee0c1) |

**Chile, 27 February 2010, replayed the same evening.** Again 20 seconds, with zones reaching Santiago and Valparaíso:

| Time (UTC) | Step | Transaction |
|---|---|---|
| 21:48:11 | USGS measurement reported (M 8.8) | [`c7227cf6…bad00f`](https://stellar.expert/explorer/testnet/tx/c7227cf62b5ef90108141fceb8f0cfeb08947e762fbe5de729e899bc35bad00f) |
| 21:48:16 | EMSC measurement confirmed, shares fixed | [`f2a79a2b…8cda0f`](https://stellar.expert/explorer/testnet/tx/f2a79a2bcb51dc2030fbab83afb7f814a1d76ef34499a53b8daebdcd988cda0f) |
| 21:48:21 | Concepción paid, 60.3 XLM | [`981c9ade…ebb161`](https://stellar.expert/explorer/testnet/tx/981c9adea5c370a3419576d0b9c9d8ded87366b3e0a1a8b9862f934f9eebb161) |
| 21:48:21 | Chillán paid, 60.3 XLM | [`1ada64e2…32c64b`](https://stellar.expert/explorer/testnet/tx/1ada64e2fff2fb53f721bec2446063c4d7b221a7a4a25137d32674f2b132c64b) |
| 21:48:21 | Constitución paid, 60.3 XLM | [`ba88c9c4…16c5d7`](https://stellar.expert/explorer/testnet/tx/ba88c9c4245f8c724e380f26fd9e50f37c6d4900373345e385c78d49bf16c5d7) |
| 21:48:26 | Talca paid, 40.2 XLM | [`18a39a6a…a16790`](https://stellar.expert/explorer/testnet/tx/18a39a6ac9b008d7a0de60836eccd47d666d9fbb3a25ad49c03d81e9e3a16790) |
| 21:48:26 | Temuco paid, 20.1 XLM | [`c462973e…61adac`](https://stellar.expert/explorer/testnet/tx/c462973e557428e4c66ba5a8686196b7f6fe430a7f08498a2f7971efbd61adac) |
| 21:48:26 | Santiago paid, 20.1 XLM | [`e42a7dad…5b2f2d`](https://stellar.expert/explorer/testnet/tx/e42a7dadc7b298dc733d628939dd63e2de72eea2ffc962e339d091a5055b2f2d) |
| 21:48:31 | Valparaíso paid, 20.1 XLM | [`b9db61a0…b42669`](https://stellar.expert/explorer/testnet/tx/b9db61a0cc88ee78cb0f4abf29a7fc66e0441397c61c1c68aa5c2eb6adb42669) |

## 3-minute jury walkthrough

| Time | Do this | What you see |
|---|---|---|
| 0:00 | Open **https://antes-two.vercel.app** | The pool, its value in lira, the strongest earthquake of the last 7 days, faults and past earthquakes |
| 0:20 | Scroll to **Add to the pool**, donate 1,000 XLM | A throwaway test account is made in your browser and signs the donation. No wallet needed |
| 0:50 | Scroll up, press **Replay the earthquake** | USGS reports, the contract waits, EMSC confirms, zones open on the map, seven cities are paid |
| 1:20 | Click any **View** link | That payment on Stellar Expert |
| 1:40 | Switch to **Chile**, then replay after 45 seconds | The 2010 Maule earthquake, with zones reaching Santiago |
| 2:20 | Scroll to **How much each city has received** | Totals per city, read from the contract |
| 2:40 | Switch to **Español** or **Türkçe** | The whole site in the families' languages |

## Repository structure

```
contracts/relief-pool/  Soroban contract (Rust)
  src/lib.rs            pool, registration, reports, payments
  src/geo.rs            integer distance and zone maths
  src/test.rs           16 tests, including both real earthquakes
scripts/
  demo.sh               deploy to testnet and run a full replay
  web-setup.sh          demo households in both countries, website keys
  deploy.sh             publish the website to Vercel
web/                    Next.js site
  app/api/replay        report, confirm and pay, one real transaction per step
  app/api/cron          automatic watch for new earthquakes
  app/api/watch         strongest earthquake of the last 7 days
  app/api/cities        money received per city, from contract storage
  app/api/state         pool, regions and Reflector rates
  lib/sources.ts        USGS and EMSC clients
  lib/chain.ts          contract calls, Reflector prices, payment records
  lib/text.ts           English, Spanish and Turkish texts
  scripts/              map and heat layer builders
```

## Quickstart

Requires Rust 1.91+, the [Stellar CLI](https://developers.stellar.org/docs/tools/cli) and Node 22.12+.

```bash
rustup target add wasm32v1-none
cargo test                    # 16 contract tests
./scripts/demo.sh             # deploy + full replay on testnet
```

Website:

```bash
./scripts/web-setup.sh        # add a contract id to use your own deployment
cd web && npm install && npm run dev
```

Deploy `web/` to Vercel. Env: `SOURCE_A_SECRET`, `SOURCE_B_SECRET`, `PAYER_SECRET` (testnet keys) and `CRON_SECRET`. `vercel.json` runs the watch once a day; any scheduler can call `/api/cron` more often with the `CRON_SECRET` bearer token.

## Roadmap

| Today (hackathon build) | Next |
|---|---|
| Stellar testnet, test XLM, demo households | USDC on mainnet after an audit, with licensed relief organisations |
| Zones by distance and magnitude | Zones from ShakeMap shaking intensity |
| Our server signs both agencies' measurements | Independent reporters for each source |
| Payments to Stellar accounts | Passkey accounts and cash-out in lira and pesos through anchors |

## Resumen en español

**Antes** es un fondo de ayuda para terremotos en Stellar, pensado para Türkiye y Chile.

- La gente dona **antes**. Nadie puede retirar el fondo, ni siquiera nosotros.
- Cuando **USGS y EMSC** miden el mismo terremoto, el contrato reparte el dinero por zonas y paga a los hogares registrados.
- En nuestras repeticiones en la red de prueba, siete hogares recibieron su parte **20 segundos** después del primer informe.
- Se puede repetir el terremoto del **27 de febrero de 2010** y ver cuánto recibe cada ciudad.
- No hace falta billetera para probarlo.

## Türkçe özet

**Antes**, Türkiye ve Şili için Stellar üzerinde çalışan bir deprem yardım havuzudur.

- Bağış depremden **önce** toplanır. Havuzdaki parayı biz dahil kimse çekemez.
- **USGS ve EMSC** aynı depremi ölçünce kontrat parayı bölgelere göre böler ve kayıtlı hanelere gönderir.
- Test ağındaki canlandırmalarda yedi hane, ilk bildirimden **20 saniye** sonra payını aldı.
- 6 Şubat 2023 ve 27 Şubat 2010 depremleri yeniden canlandırılabilir, hangi şehre ne kadar gittiği görülebilir.
- Denemek için cüzdan gerekmez.

## Verifier checklist

- [ ] The site loads and shows the pool and its value in lira or pesos
- [ ] A donation without a wallet increases the pool
- [ ] A replay shows two reports and seven payments, each with a Stellar Expert link
- [ ] The city table grows after the replay
- [ ] `cargo test` passes 16 tests
- [ ] The contract and transactions above exist on testnet

## Data and credits

- Active faults: [GEM Global Active Faults](https://github.com/GEMScienceTools/gem-global-active-faults) (Styron and Pagani, 2020), CC BY-SA 4.0. The fault paths in `web/lib/map.json` keep that licence.
- Past earthquakes: USGS ComCat. Borders: Natural Earth, public domain. Typeface: Archivo, SIL Open Font License.
- Measurements in the tests: [USGS](https://earthquake.usgs.gov/earthquakes/eventpage/us6000jllz) and [AFAD](https://deprem.afad.gov.tr) for 2023, [USGS](https://earthquake.usgs.gov/earthquakes/eventpage/official20100227063411530_30) and [University of Chile](https://www.cec.uchile.cl/~renadic/red_archivos/RENAMAULE2010R2.pdf) for 2010.

## Team

| Name | GitHub | Focus |
|---|---|---|
| Rojin Işık | [@rojinisik](https://github.com/rojinisik) | Product, Soroban contract, website |

<sub>Built for Build Your Bridge (Stellar Chile, Stellar Türkiye, Rise In). Stellar testnet, test XLM. Not audited.</sub>
