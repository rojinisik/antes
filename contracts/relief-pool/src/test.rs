use super::*;
use crate::geo::{distance_km, radii, weight};
use soroban_sdk::{symbol_short, testutils::{Address as _, Ledger as _}, Address, Env};
use token::{StellarAssetClient, TokenClient};

const USDC: i128 = 10_000_000; // 7 decimals
const QUAKE_TIME: u64 = 1_675_646_254; // 6 Feb 2023, 01:17:34 UTC

struct Setup {
    env: Env,
    pool: ReliefPoolClient<'static>,
    token: TokenClient<'static>,
    mint: StellarAssetClient<'static>,
    usgs: Address,
    afad: Address,
    verifier: Address,
}

fn setup(allow_replay: bool) -> Setup {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(QUAKE_TIME - DAY);
    let admin = Address::generate(&env);
    let asset = env.register_stellar_asset_contract_v2(Address::generate(&env)).address();
    let (usgs, afad, verifier) =
        (Address::generate(&env), Address::generate(&env), Address::generate(&env));
    let id = env.register(
        ReliefPool,
        (Config {
            admin,
            token: asset.clone(),
            source_a: usgs.clone(),
            source_b: afad.clone(),
            cap_bps: 5_000,
            max_payout: 500 * USDC,
            allow_replay,
        },),
    );
    let pool = ReliefPoolClient::new(&env, &id);
    pool.add_region(&symbol_short!("MARAS"), &375_800, &369_300);
    pool.add_region(&symbol_short!("HATAY"), &362_000, &361_600);
    pool.add_region(&symbol_short!("ADANA"), &370_000, &353_200);
    pool.add_region(&symbol_short!("IZMIR"), &384_200, &271_400);
    pool.set_verifier(&verifier, &200);
    let token = TokenClient::new(&env, &asset);
    let mint = StellarAssetClient::new(&env, &asset);
    Setup { env, pool, token, mint, usgs, afad, verifier }
}

impl Setup {
    fn donate(&self, usdc: i128) {
        let donor = Address::generate(&self.env);
        self.mint.mint(&donor, &(usdc * USDC));
        self.pool.donate(&donor, &(usdc * USDC));
    }
    fn home(&self, region: &str) -> Address {
        let a = Address::generate(&self.env);
        self.pool.register(&self.verifier, &a, &Symbol::new(&self.env, region));
        a
    }
    fn quake(&self) -> u32 {
        self.env.ledger().set_timestamp(QUAKE_TIME + 600);
        let id = self.pool.report(&self.usgs, &usgs_report());
        self.pool.confirm(&self.afad, &id, &afad_report());
        id
    }
}

// Published values: USGS M7.8 and AFAD Mw 7.7.
fn usgs_report() -> Report {
    Report { lat: 372_260, lon: 370_140, mag_x10: 78, occurred_at: QUAKE_TIME, replay: false }
}
fn afad_report() -> Report {
    Report { lat: 372_880, lon: 370_430, mag_x10: 77, occurred_at: QUAKE_TIME, replay: false }
}

#[test]
fn distances_and_zones() {
    let epicentre = (372_260, 370_140);
    let km = |lat, lon| distance_km(epicentre.0, epicentre.1, lat, lon);
    // Haversine gives 40.1, 137.1, 152.3 and 876.9 km
    assert!(km(375_800, 369_300).abs_diff(40) <= 1);
    assert!(km(362_000, 361_600).abs_diff(137) <= 2);
    assert!(km(370_000, 353_200).abs_diff(152) <= 2);
    assert!(km(384_200, 271_400).abs_diff(872) <= 10);
    assert_eq!(distance_km(0, 1_799_000, 0, -1_799_000), 22); // across the date line
    assert_eq!(weight(77, 40), 3);
    assert_eq!(weight(77, 137), 2); // a fixed 100 km circle would have missed Antakya
    assert_eq!(weight(77, 872), 0);
    assert_eq!(radii(59), None);
}

/// The worked example: 20,000 USDC pool, 20 near, 30 middle, 40 far households.
#[test]
fn regional_split() {
    let s = setup(false);
    s.pool.add_region(&symbol_short!("FAR"), &372_260, &395_000); // about 220 km east
    s.donate(20_000);
    let near = s.home("MARAS");
    let mid = s.home("HATAY");
    let far = s.home("FAR");
    let safe = s.home("IZMIR");
    (1..20).for_each(|_| { s.home("MARAS"); });
    (1..30).for_each(|_| { s.home("HATAY"); });
    (1..40).for_each(|_| { s.home("FAR"); });
    let id = s.quake();

    assert_eq!(s.pool.pay(&id, &near), 1875 * USDC / 10);
    assert_eq!(s.pool.pay(&id, &mid), 125 * USDC);
    assert_eq!(s.pool.share_of(&id, &far), 625 * USDC / 10);
    assert_eq!(s.pool.pay(&id, &far), 625 * USDC / 10);
    assert_eq!(s.token.balance(&near), 1875 * USDC / 10);
    assert_eq!(s.pool.share_of(&id, &safe), 0);
    assert_eq!(s.pool.try_pay(&id, &safe), Err(Ok(Error::NotEligible)));

    let p = s.pool.get_pool();
    assert_eq!(s.pool.get_quake(&id).unwrap().allocated, 10_000 * USDC);
    assert_eq!(p.available, 10_000 * USDC);
    assert_eq!(p.balance, 19_625 * USDC);
    assert_eq!(p.total_paid, 375 * USDC);
    assert_eq!(p.households, 91);
}

#[test]
fn nobody_is_paid_twice() {
    let s = setup(false);
    s.donate(1_000);
    let h = s.home("MARAS");
    let id = s.quake();
    s.pool.pay(&id, &h);
    assert_eq!(s.pool.try_pay(&id, &h), Err(Ok(Error::AlreadyPaid)));
    assert_eq!(s.pool.share_of(&id, &h), 0);
}

#[test]
fn one_household_cannot_empty_the_pool() {
    let s = setup(false);
    s.donate(100_000);
    let h = s.home("MARAS");
    let id = s.quake();
    let paid = s.pool.pay(&id, &h);
    assert!(paid <= 500 * USDC && paid > 499 * USDC);
}

#[test]
fn one_source_is_not_enough() {
    let s = setup(false);
    s.donate(1_000);
    let h = s.home("MARAS");
    s.env.ledger().set_timestamp(QUAKE_TIME + 60);
    let id = s.pool.report(&s.usgs, &usgs_report());
    assert_eq!(s.pool.try_pay(&id, &h), Err(Ok(Error::WrongStatus)));
    assert_eq!(s.pool.try_confirm(&s.usgs, &id, &usgs_report()), Err(Ok(Error::SameSource)));
    let stranger = Address::generate(&s.env);
    assert_eq!(s.pool.try_confirm(&stranger, &id, &afad_report()), Err(Ok(Error::NotSource)));
}

#[test]
fn sources_must_agree() {
    let s = setup(false);
    s.env.ledger().set_timestamp(QUAKE_TIME + 600);
    let id = s.pool.report(&s.usgs, &usgs_report());
    let bad = [
        Report { mag_x10: 72, ..afad_report() },
        Report { lat: 390_000, ..afad_report() },
        Report { occurred_at: QUAKE_TIME + 300, ..afad_report() },
    ];
    for r in bad {
        assert_eq!(s.pool.try_confirm(&s.afad, &id, &r), Err(Ok(Error::SourcesDisagree)));
    }
    s.env.ledger().set_timestamp(QUAKE_TIME + 600 + DAY + 1);
    assert_eq!(s.pool.try_confirm(&s.afad, &id, &afad_report()), Err(Ok(Error::Expired)));
}

#[test]
fn same_quake_counts_once_but_a_second_quake_counts() {
    let s = setup(false);
    s.donate(1_000);
    s.home("MARAS");
    s.env.ledger().set_timestamp(QUAKE_TIME + 600);
    let a = s.pool.report(&s.usgs, &usgs_report());
    let b = s.pool.report(&s.afad, &afad_report()); // both reported first
    s.pool.confirm(&s.afad, &a, &afad_report());
    assert_eq!(s.pool.try_confirm(&s.usgs, &b, &usgs_report()), Err(Ok(Error::Duplicate)));
    assert_eq!(s.pool.try_report(&s.usgs, &usgs_report()), Err(Ok(Error::Duplicate)));
    // The Elbistan earthquake, nine hours later, is a separate event.
    let second = Report { lat: 380_890, lon: 372_390, mag_x10: 76, occurred_at: QUAKE_TIME + 32_833, replay: false };
    s.env.ledger().set_timestamp(QUAKE_TIME + 33_000);
    let c = s.pool.report(&s.usgs, &second);
    assert!(s.pool.confirm(&s.afad, &c, &second) > 0);
}

#[test]
fn joining_after_the_quake_does_not_pay() {
    let s = setup(false);
    s.donate(1_000);
    s.home("MARAS");
    s.env.ledger().set_timestamp(QUAKE_TIME + 60);
    let late = s.home("MARAS");
    let id = s.quake();
    assert_eq!(s.pool.try_pay(&id, &late), Err(Ok(Error::NotEligible)));
}

#[test]
fn report_limits() {
    let s = setup(false);
    s.env.ledger().set_timestamp(QUAKE_TIME + 600);
    let t = |r: Report| s.pool.try_report(&s.usgs, &r);
    assert_eq!(t(Report { mag_x10: 59, ..usgs_report() }), Err(Ok(Error::TooSmall)));
    assert_eq!(t(Report { mag_x10: 101, ..usgs_report() }), Err(Ok(Error::InvalidInput)));
    assert_eq!(t(Report { occurred_at: QUAKE_TIME + 700, ..usgs_report() }), Err(Ok(Error::BadReportTime)));
    assert_eq!(t(Report { replay: true, ..usgs_report() }), Err(Ok(Error::ReplayOff)));
    s.env.ledger().set_timestamp(QUAKE_TIME + 8 * DAY);
    assert_eq!(t(usgs_report()), Err(Ok(Error::BadReportTime)));
}

#[test]
fn replay_works_years_later_and_is_labelled() {
    let s = setup(true);
    s.env.ledger().set_timestamp(1_797_700_000); // December 2026
    s.donate(1_000);
    let h = s.home("HATAY");
    let id = s.pool.report(&s.usgs, &Report { replay: true, ..usgs_report() });
    // A replay cannot be confirmed as if it were live.
    assert!(s.pool.try_confirm(&s.afad, &id, &afad_report()).is_err());
    s.pool.confirm(&s.afad, &id, &Report { replay: true, ..afad_report() });
    assert!(s.pool.pay(&id, &h) > 0);
    assert!(s.pool.get_quake(&id).unwrap().report.replay);
}

#[test]
fn unpaid_shares_return_after_90_days() {
    let s = setup(false);
    s.donate(1_000);
    let (a, b) = (s.home("MARAS"), s.home("MARAS"));
    let id = s.quake();
    let paid = s.pool.pay(&id, &a);
    assert_eq!(s.pool.try_close(&id), Err(Ok(Error::NotExpired)));
    s.env.ledger().set_timestamp(QUAKE_TIME + 91 * DAY);
    assert_eq!(s.pool.try_pay(&id, &b), Err(Ok(Error::Expired)));
    s.pool.close(&id);
    let p = s.pool.get_pool();
    assert_eq!(p.reserved, 0);
    assert_eq!(p.available, 1_000 * USDC - paid);
    assert_eq!(s.pool.try_close(&id), Err(Ok(Error::WrongStatus)));
}

#[test]
fn verifier_rules() {
    let s = setup(false);
    let v = Address::generate(&s.env);
    let h = Address::generate(&s.env);
    let hatay = symbol_short!("HATAY");
    assert_eq!(s.pool.try_register(&v, &h, &hatay), Err(Ok(Error::NotVerifier)));
    s.pool.set_verifier(&v, &1);
    assert_eq!(s.pool.try_register(&v, &h, &symbol_short!("NOPE")), Err(Ok(Error::UnknownRegion)));
    s.pool.register(&v, &h, &hatay);
    assert_eq!(s.pool.try_register(&s.verifier, &h, &hatay), Err(Ok(Error::AlreadyRegistered)));
    assert_eq!(s.pool.try_register(&v, &Address::generate(&s.env), &hatay), Err(Ok(Error::QuotaReached)));
    assert_eq!(s.pool.try_unregister(&s.verifier, &h), Err(Ok(Error::NotVerifier)));
    s.pool.unregister(&v, &h);
    assert_eq!(s.pool.get_pool().households, 0);
}

#[test]
fn pause_blocks_activity() {
    let s = setup(false);
    s.donate(1_000);
    let h = s.home("MARAS");
    let id = s.quake();
    s.pool.set_paused(&true);
    assert_eq!(s.pool.try_pay(&id, &h), Err(Ok(Error::Paused)));
    assert_eq!(s.pool.try_donate(&h, &1), Err(Ok(Error::Paused)));
    s.pool.set_paused(&false);
    assert!(s.pool.pay(&id, &h) > 0);
}

#[test]
fn quake_with_nobody_nearby_costs_nothing() {
    let s = setup(false);
    s.donate(1_000);
    s.home("IZMIR");
    let id = s.quake();
    assert_eq!(s.pool.get_quake(&id).unwrap().allocated, 0);
    assert_eq!(s.pool.get_pool().available, 1_000 * USDC);
}

/// Without mocked signatures every privileged call must fail.
#[test]
fn signatures_are_required() {
    let s = setup(false);
    let h = s.home("MARAS");
    s.mint.mint(&h, &USDC);
    s.env.ledger().set_timestamp(QUAKE_TIME + 600);
    s.env.set_auths(&[]);
    let r = symbol_short!("HATAY");
    assert!(s.pool.try_donate(&h, &USDC).is_err());
    assert!(s.pool.try_add_region(&symbol_short!("X"), &0, &0).is_err());
    assert!(s.pool.try_set_verifier(&h, &5).is_err());
    assert!(s.pool.try_set_paused(&true).is_err());
    assert!(s.pool.try_register(&s.verifier, &Address::generate(&s.env), &r).is_err());
    assert!(s.pool.try_unregister(&s.verifier, &h).is_err());
    assert!(s.pool.try_report(&s.usgs, &usgs_report()).is_err());
    assert_eq!(s.pool.get_pool().quakes, 0);
}

/// Maule, Chile, 2010: USGS and University of Chile measurements agree.
#[test]
fn chile_2010() {
    let s = setup(true);
    s.env.ledger().set_timestamp(1_797_700_000);
    s.donate(1_000);
    s.pool.add_region(&symbol_short!("CONCE"), &-368_300, &-730_500);
    s.pool.add_region(&symbol_short!("SANTIAGO"), &-334_500, &-706_600);
    s.pool.add_region(&symbol_short!("PMONTT"), &-414_700, &-729_400);
    let (near, far, out, turkiye) =
        (s.home("CONCE"), s.home("SANTIAGO"), s.home("PMONTT"), s.home("MARAS"));
    let usgs = Report { lat: -361_220, lon: -728_980, mag_x10: 88, occurred_at: 1_267_252_451, replay: true };
    let uch = Report { lat: -362_897, lon: -732_389, mag_x10: 88, occurred_at: 1_267_252_448, replay: true };
    let id = s.pool.report(&s.usgs, &usgs);
    s.pool.confirm(&s.afad, &id, &uch);
    let unit = s.pool.get_quake(&id).unwrap().unit;
    assert_eq!(s.pool.pay(&id, &near), 3 * unit);
    assert_eq!(s.pool.pay(&id, &far), unit);
    assert_eq!(s.pool.share_of(&id, &out), 0);
    assert_eq!(s.pool.share_of(&id, &turkiye), 0);
}
