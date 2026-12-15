use std::fmt::Write;

use serde_json::Value;

/// Emits the bytes Python's `json.dumps` emits for the same value: a space after every comma and
/// colon, and every non-ASCII character escaped. Floats follow Rust's rendering (see CONFORMANCE.md).
pub fn encode_value(value: &Value, out: &mut String) {
    match value {
        Value::Null => out.push_str("null"),
        Value::Bool(true) => out.push_str("true"),
        Value::Bool(false) => out.push_str("false"),
        Value::Number(number) => out.push_str(&number.to_string()),
        Value::String(text) => encode_string(text, out),
        Value::Array(items) => encode_array(items, out),
        Value::Object(map) => encode_object(map, out),
    }
}

pub(crate) fn encode_string(text: &str, out: &mut String) {
    out.push('"');
    for character in text.chars() {
        match character {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            '\u{08}' => out.push_str("\\b"),
            '\u{0c}' => out.push_str("\\f"),
            control if (control as u32) < 0x20 => write_escape(out, control as u32),
            ascii if ascii.is_ascii() => out.push(ascii),
            other => write_escape(out, other as u32),
        }
    }
    out.push('"');
}

fn write_escape(out: &mut String, code: u32) {
    if code <= 0xffff {
        write!(out, "\\u{code:04x}").expect("formatting into a String cannot fail");
        return;
    }
    let offset = code - 0x10000;
    write!(
        out,
        "\\u{:04x}\\u{:04x}",
        0xd800 + (offset >> 10),
        0xdc00 + (offset & 0x3ff)
    )
    .expect("formatting into a String cannot fail");
}

fn encode_array(items: &[Value], out: &mut String) {
    out.push('[');
    for (index, item) in items.iter().enumerate() {
        if index > 0 {
            out.push_str(", ");
        }
        encode_value(item, out);
    }
    out.push(']');
}

fn encode_object(map: &serde_json::Map<String, Value>, out: &mut String) {
    out.push('{');
    for (index, (key, value)) in map.iter().enumerate() {
        if index > 0 {
            out.push_str(", ");
        }
        encode_string(key, out);
        out.push_str(": ");
        encode_value(value, out);
    }
    out.push('}');
}
