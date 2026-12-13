//! Calendar arithmetic with no date library: the two conversions the panel's own library does
//! invisibly — a JS `Date` to an instant, and a file's modification time to an HTTP date.

const SECONDS_PER_DAY: i64 = 86_400;

/// Days since 1970-01-01 for a proleptic Gregorian date (Howard Hinnant's `days_from_civil`).
pub fn days_from_civil(year: i64, month: i64, day: i64) -> i64 {
    let year = if month <= 2 { year - 1 } else { year };
    let era = if year >= 0 { year } else { year - 399 } / 400;
    let year_of_era = year - era * 400;
    let day_of_year = (153 * (if month > 2 { month - 3 } else { month + 9 }) + 2) / 5 + day - 1;
    let day_of_era = year_of_era * 365 + year_of_era / 4 - year_of_era / 100 + day_of_year;
    era * 146_097 + day_of_era - 719_468
}

/// The civil date of a day count (Hinnant's `civil_from_days`): (year, month, day).
pub fn civil_from_days(days: i64) -> (i64, i64, i64) {
    let days = days + 719_468;
    let era = if days >= 0 { days } else { days - 146_096 } / 146_097;
    let day_of_era = days - era * 146_097;
    let year_of_era =
        (day_of_era - day_of_era / 1460 + day_of_era / 36_524 - day_of_era / 146_096) / 365;
    let year = year_of_era + era * 400;
    let day_of_year = day_of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
    let month_index = (5 * day_of_year + 2) / 153;
    let day = day_of_year - (153 * month_index + 2) / 5 + 1;
    let month = if month_index < 10 {
        month_index + 3
    } else {
        month_index - 9
    };
    (if month <= 2 { year + 1 } else { year }, month, day)
}

/// The instant an ISO-8601 timestamp names, in seconds; `None` when JS would also read it as an
/// invalid date, which is how the panel's date-order checks skip an unparseable value.
pub fn parse_instant(text: &str) -> Option<i64> {
    let trimmed = text.trim();
    let (date_part, rest) = trimmed.split_once(['T', ' '])?;
    let date: Vec<&str> = date_part.split('-').collect();
    if date.len() != 3 {
        return None;
    }
    let year: i64 = date[0].parse().ok()?;
    let month: i64 = date[1].parse().ok()?;
    let day: i64 = date[2].parse().ok()?;
    if !(1..=12).contains(&month) || !(1..=31).contains(&day) {
        return None;
    }
    let time = rest.trim_end_matches('Z');
    let mut offset_seconds = 0i64;
    let clock_part = match time.find(['+', '-']) {
        Some(index) => {
            offset_seconds = parse_offset(&time[index..])?;
            &time[..index]
        }
        None => time,
    };
    let clock: Vec<&str> = clock_part.split(':').collect();
    if clock.len() < 2 {
        return None;
    }
    let hour: i64 = clock[0].parse().ok()?;
    let minute: i64 = clock[1].parse().ok()?;
    let second: i64 = clock.get(2).map_or(Some(0), |value| {
        value.split(['.', ',']).next().unwrap_or("0").parse().ok()
    })?;
    if !(0..=23).contains(&hour) || !(0..=59).contains(&minute) || !(0..=60).contains(&second) {
        return None;
    }
    Some(
        days_from_civil(year, month, day) * SECONDS_PER_DAY + hour * 3600 + minute * 60 + second
            - offset_seconds,
    )
}

fn parse_offset(text: &str) -> Option<i64> {
    let digits: String = text
        .chars()
        .filter(|character| character.is_ascii_digit())
        .collect();
    let value: i64 = digits.parse().ok()?;
    Some(value / 100 * 3600 + value % 100 * 60)
}

/// A file's modification time as the `Last-Modified` header's HTTP-date.
pub fn http_date(seconds: i64) -> String {
    const MONTHS: [&str; 12] = [
        "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
    ];
    const WEEKDAYS: [&str; 7] = ["Thu", "Fri", "Sat", "Sun", "Mon", "Tue", "Wed"];
    let days = seconds.div_euclid(SECONDS_PER_DAY);
    let day_seconds = seconds.rem_euclid(SECONDS_PER_DAY);
    let (year, month, day) = civil_from_days(days);
    let weekday = WEEKDAYS[(days.rem_euclid(7)) as usize];
    format!(
        "{weekday}, {day:02} {} {year:04} {:02}:{:02}:{:02} GMT",
        MONTHS[(month - 1) as usize],
        day_seconds / 3600,
        (day_seconds / 60) % 60,
        day_seconds % 60
    )
}
