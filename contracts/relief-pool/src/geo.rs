//! Integer-only distance and impact-zone maths (no floats on chain).

/// Metres per degree of latitude.
const M_PER_DEG: i64 = 111_195;
/// Coordinates are degrees x 10_000 (about 11 m resolution).
const DEG: i64 = 10_000;

pub fn valid_coords(lat: i32, lon: i32) -> bool {
    (-900_000..=900_000).contains(&lat) && (-1_800_000..=1_800_000).contains(&lon)
}

/// cos(latitude) x 1_000_000, Bhaskara approximation (error below 0.002).
fn cos_e6(lat: i64) -> i64 {
    let sq = lat * lat;
    let full = 32_400 * DEG * DEG;
    (full - 4 * sq) * 1_000_000 / (full + sq)
}

fn isqrt(n: i64) -> i64 {
    if n < 2 {
        return n;
    }
    let mut x = n;
    let mut y = x / 2 + 1;
    while y < x {
        x = y;
        y = (x + n / x) / 2;
    }
    x
}

/// Approximate ground distance in km. Intended for the few hundred km that matter here.
pub fn distance_km(lat1: i32, lon1: i32, lat2: i32, lon2: i32) -> u32 {
    let (lat1, lon1, lat2, lon2) = (lat1 as i64, lon1 as i64, lat2 as i64, lon2 as i64);
    let mut dlon = (lon1 - lon2).abs();
    if dlon > 180 * DEG {
        dlon = 360 * DEG - dlon;
    }
    let dy = (lat1 - lat2) * M_PER_DEG / DEG;
    let dx = dlon * M_PER_DEG / DEG * cos_e6((lat1 + lat2) / 2) / 1_000_000;
    (isqrt(dx * dx + dy * dy) / 1000) as u32
}

/// Zone radii in km (near, middle, far) for a magnitude x 10. None: too small to pay.
/// These are demo parameters, not a seismological damage model.
pub fn radii(mag_x10: u32) -> Option<(u32, u32, u32)> {
    match mag_x10 {
        0..=59 => None,
        60..=64 => Some((15, 30, 60)),
        65..=69 => Some((30, 60, 110)),
        70..=74 => Some((50, 100, 180)),
        75..=79 => Some((80, 160, 280)),
        _ => Some((130, 260, 420)),
    }
}

/// Payment weight: 3 near, 2 middle, 1 far, 0 outside.
pub fn weight(mag_x10: u32, km: u32) -> u32 {
    match radii(mag_x10) {
        Some((near, _, _)) if km <= near => 3,
        Some((_, mid, _)) if km <= mid => 2,
        Some((_, _, far)) if km <= far => 1,
        _ => 0,
    }
}
