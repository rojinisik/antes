#![no_std]
//! Earthquake relief pool: donations wait on chain, and when two sources agree
//! on an earthquake they are split between pre-registered households by zone.
//!
//! No function lets the admin, a verifier or a source withdraw pool money.

mod geo;
#[cfg(test)]
mod test;

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, token, Address, Env, Map,
    Symbol, Vec,
};

const DAY: u64 = 86_400;
const LEDGERS_PER_DAY: u32 = 17_280;
const TTL_MIN: u32 = 30 * LEDGERS_PER_DAY;
const TTL_MAX: u32 = 120 * LEDGERS_PER_DAY;

/// A report older than this is refused.
const MAX_REPORT_AGE: u64 = 7 * DAY;
/// The second source must answer within this time.
const CONFIRM_WINDOW: u64 = DAY;
/// Unpaid shares go back to the pool after this time.
const CLAIM_PERIOD: u64 = 90 * DAY;
/// How far two sources may differ and still describe the same earthquake.
const MATCH_SECONDS: u64 = 120;
const MATCH_KM: u32 = 100;
const MATCH_MAG_X10: u32 = 5;
/// Highest zone weight (nearest zone).
const TOP_WEIGHT: i128 = 3;
const MAX_REGIONS: u32 = 40;
/// How many recent earthquakes are checked for duplicates.
const DUPLICATE_LOOKBACK: u32 = 20;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    InvalidInput = 1,
    Paused = 2,
    NotSource = 3,
    NotVerifier = 4,
    QuotaReached = 5,
    UnknownRegion = 6,
    RegionExists = 7,
    AlreadyRegistered = 8,
    NotRegistered = 9,
    TooSmall = 10,
    BadReportTime = 11,
    UnknownQuake = 12,
    SameSource = 13,
    SourcesDisagree = 14,
    WrongStatus = 15,
    Duplicate = 16,
    NotEligible = 17,
    AlreadyPaid = 18,
    Expired = 19,
    NotExpired = 20,
    ReplayOff = 21,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    pub admin: Address,
    pub token: Address,
    pub source_a: Address,
    pub source_b: Address,
    /// Share of the free pool one earthquake may use (10_000 = 100%).
    pub cap_bps: u32,
    /// Most a nearest-zone household can get from one earthquake.
    pub max_payout: i128,
    /// Allows labelled replays of past earthquakes. Must be false in real use.
    pub allow_replay: bool,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Region {
    /// Degrees x 10_000.
    pub lat: i32,
    pub lon: i32,
    pub households: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Verifier {
    pub quota: u32,
    pub used: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Household {
    pub region: Symbol,
    pub verifier: Address,
    pub registered_at: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Report {
    /// Degrees x 10_000.
    pub lat: i32,
    pub lon: i32,
    /// Magnitude x 10.
    pub mag_x10: u32,
    /// Unix seconds.
    pub occurred_at: u64,
    /// True when this re-enacts a past earthquake for a demo.
    pub replay: bool,
}

#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Status {
    Pending = 0,
    Confirmed = 1,
    Closed = 2,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Quake {
    pub report: Report,
    pub first_source: Address,
    pub reported_at: u64,
    pub confirmed_at: u64,
    pub status: Status,
    /// Amount per weight point.
    pub unit: i128,
    /// Region -> weight (3 near, 2 middle, 1 far).
    pub weights: Map<Symbol, u32>,
    pub allocated: i128,
    pub paid: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Pool {
    pub balance: i128,
    pub reserved: i128,
    pub available: i128,
    pub total_donated: i128,
    pub total_paid: i128,
    pub households: u32,
    pub quakes: u32,
    pub paused: bool,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Zone {
    pub region: Symbol,
    pub km: u32,
    pub weight: u32,
    pub households: u32,
}

#[contracttype]
enum Key {
    Config,
    Paused,
    Regions,
    Reserved,
    TotalDonated,
    TotalPaid,
    QuakeCount,
    Verifier(Address),
    Household(Address),
    Quake(u32),
    Paid(u32, Address),
}

#[contractevent]
pub struct Donated {
    #[topic]
    pub donor: Address,
    pub amount: i128,
}

#[contractevent]
pub struct Registered {
    #[topic]
    pub region: Symbol,
    pub household: Address,
}

#[contractevent]
pub struct QuakeReported {
    #[topic]
    pub quake_id: u32,
    pub source: Address,
    pub mag_x10: u32,
    pub replay: bool,
}

#[contractevent]
pub struct QuakeConfirmed {
    #[topic]
    pub quake_id: u32,
    pub allocated: i128,
    pub unit: i128,
    pub replay: bool,
}

#[contractevent]
pub struct SharePaid {
    #[topic]
    pub quake_id: u32,
    #[topic]
    pub household: Address,
    pub region: Symbol,
    pub amount: i128,
}

#[contractevent]
pub struct QuakeClosed {
    #[topic]
    pub quake_id: u32,
    pub returned: i128,
}

#[contract]
pub struct ReliefPool;

#[contractimpl]
impl ReliefPool {
    pub fn __constructor(env: Env, config: Config) -> Result<(), Error> {
        if config.source_a == config.source_b
            || config.cap_bps == 0
            || config.cap_bps > 10_000
            || config.max_payout < TOP_WEIGHT
        {
            return Err(Error::InvalidInput);
        }
        let s = env.storage().instance();
        s.set(&Key::Config, &config);
        s.set(&Key::Regions, &Map::<Symbol, Region>::new(&env));
        Ok(())
    }

    // ---- Donors ----

    /// Donations are final: they stay in the pool until an earthquake uses them.
    pub fn donate(env: Env, donor: Address, amount: i128) -> Result<(), Error> {
        donor.require_auth();
        not_paused(&env)?;
        if amount <= 0 {
            return Err(Error::InvalidInput);
        }
        token_client(&env).transfer(&donor, &env.current_contract_address(), &amount);
        add(&env, &Key::TotalDonated, amount);
        touch(&env);
        Donated { donor, amount }.publish(&env);
        Ok(())
    }

    // ---- Admin ----

    pub fn add_region(env: Env, code: Symbol, lat: i32, lon: i32) -> Result<(), Error> {
        config(&env).admin.require_auth();
        let mut regions = regions(&env);
        if !geo::valid_coords(lat, lon) || regions.len() >= MAX_REGIONS {
            return Err(Error::InvalidInput);
        }
        if regions.contains_key(code.clone()) {
            return Err(Error::RegionExists);
        }
        regions.set(code, Region { lat, lon, households: 0 });
        env.storage().instance().set(&Key::Regions, &regions);
        touch(&env);
        Ok(())
    }

    /// Adds a local organisation, or changes how many households it may approve.
    /// A quota of 0 stops it from approving more.
    pub fn set_verifier(env: Env, verifier: Address, quota: u32) {
        config(&env).admin.require_auth();
        let key = Key::Verifier(verifier);
        let used = load::<Verifier>(&env, &key).map_or(0, |v| v.used);
        save(&env, &key, &Verifier { quota, used });
        touch(&env);
    }

    /// Stops donations, registrations, reports and payments. Moves no money.
    pub fn set_paused(env: Env, paused: bool) {
        config(&env).admin.require_auth();
        env.storage().instance().set(&Key::Paused, &paused);
        touch(&env);
    }

    // ---- Local organisations ----

    pub fn register(
        env: Env,
        verifier: Address,
        household: Address,
        region: Symbol,
    ) -> Result<(), Error> {
        verifier.require_auth();
        not_paused(&env)?;
        let vkey = Key::Verifier(verifier.clone());
        let mut v: Verifier = load(&env, &vkey).ok_or(Error::NotVerifier)?;
        if v.used >= v.quota {
            return Err(Error::QuotaReached);
        }
        let hkey = Key::Household(household.clone());
        if env.storage().persistent().has(&hkey) {
            return Err(Error::AlreadyRegistered);
        }
        change_count(&env, &region, true)?;
        v.used += 1;
        save(&env, &vkey, &v);
        let registered_at = env.ledger().timestamp();
        save(&env, &hkey, &Household { region: region.clone(), verifier, registered_at });
        touch(&env);
        Registered { region, household }.publish(&env);
        Ok(())
    }

    /// The approving organisation or the admin can remove a household.
    pub fn unregister(env: Env, caller: Address, household: Address) -> Result<(), Error> {
        caller.require_auth();
        let hkey = Key::Household(household);
        let h: Household = load(&env, &hkey).ok_or(Error::NotRegistered)?;
        if caller != h.verifier && caller != config(&env).admin {
            return Err(Error::NotVerifier);
        }
        change_count(&env, &h.region, false)?;
        env.storage().persistent().remove(&hkey);
        // The quota slot is deliberately not given back.
        touch(&env);
        Ok(())
    }

    // ---- Earthquake sources ----

    /// First source reports an earthquake. Nothing is paid yet.
    pub fn report(env: Env, source: Address, report: Report) -> Result<u32, Error> {
        check_report(&env, &source, &report)?;
        if is_duplicate(&env, &report) {
            return Err(Error::Duplicate);
        }
        let id = quake_count(&env) + 1;
        env.storage().instance().set(&Key::QuakeCount, &id);
        let quake = Quake {
            report: report.clone(),
            first_source: source.clone(),
            reported_at: env.ledger().timestamp(),
            confirmed_at: 0,
            status: Status::Pending,
            unit: 0,
            weights: Map::new(&env),
            allocated: 0,
            paid: 0,
        };
        save(&env, &Key::Quake(id), &quake);
        touch(&env);
        QuakeReported { quake_id: id, source, mag_x10: report.mag_x10, replay: report.replay }
            .publish(&env);
        Ok(id)
    }

    /// The other source sends its own measurement. If both agree, shares are fixed.
    pub fn confirm(env: Env, source: Address, quake_id: u32, report: Report) -> Result<i128, Error> {
        check_report(&env, &source, &report)?;
        let mut q = quake(&env, quake_id)?;
        if q.status != Status::Pending {
            return Err(Error::WrongStatus);
        }
        if source == q.first_source {
            return Err(Error::SameSource);
        }
        let now = env.ledger().timestamp();
        if now > q.reported_at + CONFIRM_WINDOW {
            return Err(Error::Expired);
        }
        if !same_quake(&q.report, &report)
            || q.report.mag_x10.abs_diff(report.mag_x10) > MATCH_MAG_X10
        {
            return Err(Error::SourcesDisagree);
        }
        if is_duplicate(&env, &report) {
            return Err(Error::Duplicate);
        }

        // The smaller magnitude and the earlier time are the cautious choices.
        q.report.mag_x10 = q.report.mag_x10.min(report.mag_x10);
        q.report.occurred_at = q.report.occurred_at.min(report.occurred_at);

        let mut points: i128 = 0;
        for zone in zones(&env, &q.report).iter() {
            if zone.weight > 0 && zone.households > 0 {
                points += zone.weight as i128 * zone.households as i128;
                q.weights.set(zone.region, zone.weight);
            }
        }
        if points > 0 {
            let cfg = config(&env);
            let budget = available(&env) * cfg.cap_bps as i128 / 10_000;
            q.unit = (budget / points).min(cfg.max_payout / TOP_WEIGHT);
            q.allocated = q.unit * points;
            add(&env, &Key::Reserved, q.allocated);
        }
        q.status = Status::Confirmed;
        q.confirmed_at = now;
        save(&env, &Key::Quake(quake_id), &q);
        touch(&env);
        QuakeConfirmed {
            quake_id,
            allocated: q.allocated,
            unit: q.unit,
            replay: q.report.replay,
        }
        .publish(&env);
        Ok(q.allocated)
    }

    // ---- Payments ----

    /// Sends a household its share. Anyone may call this, because the money can
    /// only go to the registered address: the family does not have to act.
    pub fn pay(env: Env, quake_id: u32, household: Address) -> Result<i128, Error> {
        not_paused(&env)?;
        let mut q = quake(&env, quake_id)?;
        if q.status != Status::Confirmed {
            return Err(Error::WrongStatus);
        }
        if env.ledger().timestamp() > q.confirmed_at + CLAIM_PERIOD {
            return Err(Error::Expired);
        }
        let paid_key = Key::Paid(quake_id, household.clone());
        if env.storage().persistent().has(&paid_key) {
            return Err(Error::AlreadyPaid);
        }
        let (region, amount) = share(&env, &q, &household)?;

        save(&env, &paid_key, &amount);
        q.paid += amount;
        save(&env, &Key::Quake(quake_id), &q);
        add(&env, &Key::Reserved, -amount);
        add(&env, &Key::TotalPaid, amount);
        touch(&env);
        token_client(&env).transfer(&env.current_contract_address(), &household, &amount);
        SharePaid { quake_id, household, region, amount }.publish(&env);
        Ok(amount)
    }

    /// After 90 days anyone can return the unpaid shares to the pool.
    pub fn close(env: Env, quake_id: u32) -> Result<i128, Error> {
        let mut q = quake(&env, quake_id)?;
        if q.status != Status::Confirmed {
            return Err(Error::WrongStatus);
        }
        if env.ledger().timestamp() <= q.confirmed_at + CLAIM_PERIOD {
            return Err(Error::NotExpired);
        }
        let returned = q.allocated - q.paid;
        add(&env, &Key::Reserved, -returned);
        q.status = Status::Closed;
        save(&env, &Key::Quake(quake_id), &q);
        touch(&env);
        QuakeClosed { quake_id, returned }.publish(&env);
        Ok(returned)
    }

    // ---- Views ----

    pub fn get_config(env: Env) -> Config {
        config(&env)
    }

    pub fn get_pool(env: Env) -> Pool {
        let reserved = total(&env, &Key::Reserved);
        let available = available(&env);
        Pool {
            balance: available + reserved,
            reserved,
            available,
            total_donated: total(&env, &Key::TotalDonated),
            total_paid: total(&env, &Key::TotalPaid),
            households: regions(&env).values().iter().map(|r| r.households).sum(),
            quakes: quake_count(&env),
            paused: is_paused(&env),
        }
    }

    pub fn get_regions(env: Env) -> Map<Symbol, Region> {
        regions(&env)
    }

    pub fn get_verifier(env: Env, verifier: Address) -> Option<Verifier> {
        env.storage().persistent().get(&Key::Verifier(verifier))
    }

    pub fn get_household(env: Env, household: Address) -> Option<Household> {
        env.storage().persistent().get(&Key::Household(household))
    }

    pub fn get_quake(env: Env, quake_id: u32) -> Option<Quake> {
        env.storage().persistent().get(&Key::Quake(quake_id))
    }

    /// Share waiting for this household: 0 when not eligible or already paid.
    pub fn share_of(env: Env, quake_id: u32, household: Address) -> i128 {
        let paid = Key::Paid(quake_id, household.clone());
        match quake(&env, quake_id) {
            Ok(q)
                if q.status == Status::Confirmed
                    && env.ledger().timestamp() <= q.confirmed_at + CLAIM_PERIOD
                    && !env.storage().persistent().has(&paid) =>
            {
                share(&env, &q, &household).map_or(0, |(_, amount)| amount)
            }
            _ => 0,
        }
    }

    /// Distance and zone of every region for a possible earthquake (for the map).
    pub fn preview(env: Env, lat: i32, lon: i32, mag_x10: u32) -> Result<Vec<Zone>, Error> {
        if !geo::valid_coords(lat, lon) {
            return Err(Error::InvalidInput);
        }
        Ok(zones(&env, &Report { lat, lon, mag_x10, occurred_at: 0, replay: false }))
    }
}

// ---- Helpers ----

fn config(env: &Env) -> Config {
    env.storage().instance().get(&Key::Config).unwrap()
}

fn token_client(env: &Env) -> token::TokenClient<'_> {
    token::TokenClient::new(env, &config(env).token)
}

fn touch(env: &Env) {
    env.storage().instance().extend_ttl(TTL_MIN, TTL_MAX);
}

fn load<T: soroban_sdk::TryFromVal<Env, soroban_sdk::Val>>(env: &Env, key: &Key) -> Option<T> {
    env.storage().persistent().get(key)
}

fn save<T: soroban_sdk::IntoVal<Env, soroban_sdk::Val>>(env: &Env, key: &Key, value: &T) {
    env.storage().persistent().set(key, value);
    env.storage().persistent().extend_ttl(key, TTL_MIN, TTL_MAX);
}

fn total(env: &Env, key: &Key) -> i128 {
    env.storage().instance().get(key).unwrap_or(0)
}

fn add(env: &Env, key: &Key, amount: i128) {
    env.storage().instance().set(key, &(total(env, key) + amount));
}

fn is_paused(env: &Env) -> bool {
    env.storage().instance().get(&Key::Paused).unwrap_or(false)
}

fn not_paused(env: &Env) -> Result<(), Error> {
    if is_paused(env) {
        Err(Error::Paused)
    } else {
        Ok(())
    }
}

fn regions(env: &Env) -> Map<Symbol, Region> {
    env.storage().instance().get(&Key::Regions).unwrap()
}

fn change_count(env: &Env, code: &Symbol, up: bool) -> Result<(), Error> {
    let mut all = regions(env);
    let mut r = all.get(code.clone()).ok_or(Error::UnknownRegion)?;
    r.households = if up { r.households + 1 } else { r.households - 1 };
    all.set(code.clone(), r);
    env.storage().instance().set(&Key::Regions, &all);
    Ok(())
}

fn quake_count(env: &Env) -> u32 {
    env.storage().instance().get(&Key::QuakeCount).unwrap_or(0)
}

fn quake(env: &Env, id: u32) -> Result<Quake, Error> {
    load(env, &Key::Quake(id)).ok_or(Error::UnknownQuake)
}

/// Pool money not already promised to households.
fn available(env: &Env) -> i128 {
    token_client(env).balance(&env.current_contract_address()) - total(env, &Key::Reserved)
}

fn check_report(env: &Env, source: &Address, r: &Report) -> Result<(), Error> {
    source.require_auth();
    not_paused(env)?;
    let cfg = config(env);
    if *source != cfg.source_a && *source != cfg.source_b {
        return Err(Error::NotSource);
    }
    if r.replay && !cfg.allow_replay {
        return Err(Error::ReplayOff);
    }
    if !geo::valid_coords(r.lat, r.lon) || r.mag_x10 > 100 {
        return Err(Error::InvalidInput);
    }
    if geo::radii(r.mag_x10).is_none() {
        return Err(Error::TooSmall);
    }
    let now = env.ledger().timestamp();
    if r.occurred_at > now || (!r.replay && now - r.occurred_at > MAX_REPORT_AGE) {
        return Err(Error::BadReportTime);
    }
    Ok(())
}

fn same_quake(a: &Report, b: &Report) -> bool {
    a.replay == b.replay
        && a.occurred_at.abs_diff(b.occurred_at) <= MATCH_SECONDS
        && geo::distance_km(a.lat, a.lon, b.lat, b.lon) <= MATCH_KM
}

/// True if this earthquake was already confirmed. Replays may be repeated.
fn is_duplicate(env: &Env, r: &Report) -> bool {
    if r.replay {
        return false;
    }
    let last = quake_count(env);
    let first = last.saturating_sub(DUPLICATE_LOOKBACK) + 1;
    (first..=last).any(|id| {
        quake(env, id).is_ok_and(|q| q.status != Status::Pending && same_quake(&q.report, r))
    })
}

fn zones(env: &Env, r: &Report) -> Vec<Zone> {
    let mut out = Vec::new(env);
    for (region, at) in regions(env).iter() {
        let km = geo::distance_km(r.lat, r.lon, at.lat, at.lon);
        let weight = geo::weight(r.mag_x10, km);
        out.push_back(Zone { region, km, weight, households: at.households });
    }
    out
}

fn share(env: &Env, q: &Quake, household: &Address) -> Result<(Symbol, i128), Error> {
    let h: Household = env
        .storage()
        .persistent()
        .get(&Key::Household(household.clone()))
        .ok_or(Error::NotRegistered)?;
    // Nobody can join after the earthquake. A replay uses the time it was reported.
    let cutoff = if q.report.replay { q.reported_at } else { q.report.occurred_at };
    let weight = q.weights.get(h.region.clone()).unwrap_or(0);
    let amount = q.unit * weight as i128;
    if h.registered_at > cutoff || amount == 0 {
        return Err(Error::NotEligible);
    }
    Ok((h.region, amount))
}
