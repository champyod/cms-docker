//! `DATE_STAMP="$(date +%Y-%m-%d)"`: the local day the shell's `date` printed, read through the same
//! `date` the shell would use, with the UTC day as the fallback when it cannot be spawned.

use std::time::{SystemTime, UNIX_EPOCH};

/// `date +%s`.
pub fn epoch_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

pub fn today() -> String {
    local_date(epoch_secs())
}

fn local_date(secs: u64) -> String {
    let stamp = std::process::Command::new("date")
        .arg("+%Y-%m-%d")
        .output()
        .ok()
        .filter(|out| out.status.success())
        .map(|out| String::from_utf8_lossy(&out.stdout).trim().to_owned());
    match stamp {
        Some(s) if !s.is_empty() => s,
        _ => fallback_date(secs),
    }
}

/// When `date` cannot be spawned the stamp falls back to the UTC day, so a run still names a day.
fn fallback_date(secs: u64) -> String {
    let days = (secs / 86400) as i64;
    let (y, m, d) = civil_from_days(days);
    format!("{y:04}-{m:02}-{d:02}")
}

/// Howard Hinnant's civil-from-days: days since 1970-01-01 to the calendar date.
fn civil_from_days(z: i64) -> (i64, u32, u32) {
    let z = z + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    (if m <= 2 { y + 1 } else { y }, m as u32, d as u32)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_fallback_date_is_the_utc_day() {
        assert_eq!(fallback_date(0), "1970-01-01");
        assert_eq!(fallback_date(1_700_000_000), "2023-11-14");
        assert_eq!(fallback_date(1_709_164_800), "2024-02-29");
    }
}
