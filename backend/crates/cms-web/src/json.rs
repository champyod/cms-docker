//! JSON text built by hand, because the panel's answers are compared byte for byte: a serializer
//! that sorts object keys would reorder a row's columns away from the order the handler emits.

use serde_json::Value;

/// One JSON string literal, escaped the way `JSON.stringify` escapes it.
pub fn string(value: &str) -> String {
    let mut out = String::with_capacity(value.len() + 2);
    out.push('"');
    for character in value.chars() {
        match character {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\u{08}' => out.push_str("\\b"),
            '\u{09}' => out.push_str("\\t"),
            '\u{0a}' => out.push_str("\\n"),
            '\u{0c}' => out.push_str("\\f"),
            '\u{0d}' => out.push_str("\\r"),
            other if (other as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", other as u32)),
            other => out.push(other),
        }
    }
    out.push('"');
    out
}

pub fn optional_string(value: Option<&str>) -> String {
    match value {
        Some(text) => string(text),
        None => "null".to_owned(),
    }
}

pub fn array(items: &[String]) -> String {
    format!("[{}]", items.join(","))
}

/// A JS `Number` as JSON prints it: whole values without a fractional part.
pub fn number(value: f64) -> String {
    if value.is_finite() && value.fract() == 0.0 {
        format!("{}", value as i64)
    } else if value.is_finite() {
        format!("{value}")
    } else {
        "null".to_owned()
    }
}

/// The panel's `stableStringify`: object keys sorted, `undefined` members dropped, so two writers
/// of one audit row produce the same hash input.
pub fn canonical(value: &Value) -> String {
    match value {
        Value::Null => "null".to_owned(),
        Value::Bool(flag) => flag.to_string(),
        Value::Number(number) => number.to_string(),
        Value::String(text) => string(text),
        Value::Array(items) => {
            let parts: Vec<String> = items.iter().map(canonical).collect();
            format!("[{}]", parts.join(","))
        }
        Value::Object(map) => {
            let mut keys: Vec<&String> = map.keys().collect();
            keys.sort();
            let parts: Vec<String> = keys
                .into_iter()
                .map(|key| format!("{}:{}", string(key), canonical(&map[key])))
                .collect();
            format!("{{{}}}", parts.join(","))
        }
    }
}

/// Percent decoding for a query value, matching `URLSearchParams.get`: `+` is a space.
pub fn percent_decode(raw: &str) -> String {
    let bytes = raw.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        match bytes[index] {
            b'+' => out.push(b' '),
            b'%' if index + 2 < bytes.len() => {
                let hex = &raw[index + 1..index + 3];
                match u8::from_str_radix(hex, 16) {
                    Ok(byte) => {
                        out.push(byte);
                        index += 3;
                    }
                    Err(_) => {
                        out.push(bytes[index]);
                        index += 1;
                    }
                }
            }
            byte => {
                out.push(byte);
                index += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// `Number(value)` for a search parameter: absent and blank are 0, anything unparseable is NaN —
/// the two values the panel's `|| default` and `Math.max` treat differently.
pub fn js_number(raw: Option<&str>) -> f64 {
    let Some(text) = raw else { return 0.0 };
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return 0.0;
    }
    trimmed.parse::<f64>().unwrap_or(f64::NAN)
}
