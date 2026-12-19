# Antes

*Antes* is Spanish for "before". An earthquake relief pool on Stellar for Türkiye and Chile.

**Give before the earthquake. Help won't be late.**

Donors fill a pool on Stellar. Local organisations register households in advance.
When two separate sources agree on an earthquake, a Soroban contract splits the
money by region: nearer regions get more. Anyone can trigger the payments, and
they can only go to registered households.

Built for the Build Your Bridge hackathon. Runs on Stellar testnet with demo households.

## The problem

People give fast, but the money arrives late.

- Türkiye, 2023: by 14 March, 74.1 of the 115.1 billion lira pledged on a TV
  fundraiser had been deposited. ([source](https://www.haberler.com/ekonomi/turkiye-tek-yurek-kampanyasinda-soz-verilen-41-15696718-haberi/))
- Türkiye, 2023: the UN appeal came 10 days after the earthquakes
  ([source](https://www.unhcr.org/sites/default/files/2025-08/iahe-evaluation-report-turkiye-and-syria-main-report-english.pdf))
  and was 7.2% funded by 24 February ([source](https://reliefweb.int/report/turkiye/turkiye-2023-earthquakes-situation-report-no-4-23-february-2023)).
- Chile, 2010: the National Reconstruction Fund had received about 15.2 million
  dollars by May 2011, against a first-year goal of 150 million. One 10 million
  dollar pledge took about ten months to arrive. ([source](https://www.ciperchile.cl/2011/05/12/el-primer-ano-de-la-reconstruccion-no-se-financio/))

Antes collects the money before the earthquake and replaces the approval steps with a rule.

## How it works

1. `donate`: a donor adds money. Donations are final.
2. `register`: an approved local organisation adds a household to a region.
3. `report`: the first source reports an earthquake of magnitude 6.0 or more.
4. `confirm`: the second source sends its own measurement. It must match within
   120 seconds, 100 km and 0.5 magnitude. The smaller magnitude is used.
5. `pay`: each household gets its regional share.
6. `close`: after 90 days, unpaid shares return to the pool.

Zones grow with magnitude. In the replay of 6 February 2023, Antakya was about
137 km from the epicentre, so a fixed 100 km circle would have missed it.

| Magnitude | Near (x3) | Middle (x2) | Far (x1) |
|---|---|---|---|
| 6.0-6.4 | 15 km | 30 km | 60 km |
| 6.5-6.9 | 30 km | 60 km | 110 km |
| 7.0-7.4 | 50 km | 100 km | 180 km |
| 7.5-7.9 | 80 km | 160 km | 280 km |
| 8.0+ | 130 km | 260 km | 420 km |

## Safeguards

- No function lets the admin, an organisation or a source withdraw pool money.
- One source alone cannot release anything.
- One earthquake can use a limited share of the pool (50% in the demo).
- A household has a maximum payout, and each organisation has a household quota.
- Households registered after the earthquake are not paid for it.

## Earthquake data

Earthquake values used in the tests: [USGS](https://earthquake.usgs.gov/earthquakes/eventpage/us6000jllz)
(M7.8) and [AFAD](https://deprem.afad.gov.tr) preliminary report (Mw 7.7) for 2023;
[USGS](https://earthquake.usgs.gov/earthquakes/eventpage/official20100227063411530_30) (M8.8) and
[University of Chile](https://www.cec.uchile.cl/~renadic/red_archivos/RENAMAULE2010R2.pdf) (Mw 8.8) for 2010.

## Run it

Needs Rust 1.91+, the [Stellar CLI](https://developers.stellar.org/docs/tools/cli)
and `rustup target add wasm32v1-none`.

```bash
cargo test            # 16 tests
./scripts/demo.sh     # deploy + full replay on testnet
```

### Website

Needs Node 22.12+. It uses the deployed testnet contract in `web/demo.json`.

```bash
./scripts/web-setup.sh     # adds fictional households in both countries, writes web/.env.local
cd web && npm install && npm run dev
```

The setup script needs the test keys that `demo.sh` made. After deploying a new
contract, run `./scripts/web-setup.sh NEW_CONTRACT_ID`.

Each replay fetches the measurements live: the first report comes from
[USGS](https://earthquake.usgs.gov/fdsnws/event/1/), the confirmation from
[EMSC](https://www.seismicportal.eu/). The contract compares them on chain.

`GET /api/cron` watches both agencies for new earthquakes of magnitude 6 or more and
pays without anyone pressing a button. It needs the `CRON_SECRET` bearer token.
`web/vercel.json` runs it once a day, which is what the free Vercel plan allows;
any scheduler can call it more often.

The table of money received per city is read directly from the payment records in
the contract's storage.

## Stellar tools used

- **Soroban**: the pool, zone and payment rules.
- **Reflector**: XLM, Turkish lira and Chilean peso rates, read from its mainnet
  oracle contracts to show what the pool is worth locally.
- **Stellar Asset Contract, RPC and Friendbot**: payments, reads and one-click test donors.

The site signs reports on the server with testnet keys. Donations are signed in
the visitor's browser by a throwaway test account.

Map data: active faults from [GEM Global Active Faults](https://github.com/GEMScienceTools/gem-global-active-faults)
(Styron and Pagani, 2020), CC BY-SA 4.0, so the fault paths in `web/lib/map.json` keep that licence.
Past earthquakes from USGS ComCat. Borders from Natural Earth, public domain. Typeface: Archivo, SIL Open Font License.
