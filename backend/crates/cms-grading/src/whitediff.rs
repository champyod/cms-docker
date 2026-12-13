//! The white diff, ported from src/cms/grading/steps/whitediff.py.
//! Two outputs are equal when, line by line, they differ only in the amount of whitespace; a
//! difference is reported to the admin with the expected and the found line, truncated at 100 bytes.

const WHITESPACE: [u8; 6] = [b' ', b'\t', b'\n', 0x0b, 0x0c, b'\r'];
const LENGTH_LIMIT: usize = 100;

pub const SUCCESS_TEXT: &str = "Output is correct";
pub const WRONG_TEXT: &str = "Output isn't correct";

struct Lines<'a> {
    rest: &'a [u8],
}

impl<'a> Lines<'a> {
    fn new(bytes: &'a [u8]) -> Self {
        Self { rest: bytes }
    }
}

impl Iterator for Lines<'_> {
    type Item = Vec<u8>;

    fn next(&mut self) -> Option<Vec<u8>> {
        if self.rest.is_empty() {
            return None;
        }
        let end = self.rest.iter().position(|&byte| byte == b'\n');
        Some(match end {
            Some(position) => {
                let line = self.rest[..=position].to_vec();
                self.rest = &self.rest[position + 1..];
                line
            }
            None => {
                let line = self.rest.to_vec();
                self.rest = &[];
                line
            }
        })
    }
}

fn is_whitespace(byte: u8) -> bool {
    WHITESPACE.contains(&byte)
}

fn canonicalize(line: &[u8]) -> Vec<u8> {
    let words: Vec<&[u8]> = line
        .split(|&byte| is_whitespace(byte))
        .filter(|word| !word.is_empty())
        .collect();
    let mut joined = Vec::new();
    for (index, word) in words.iter().enumerate() {
        if index > 0 {
            joined.push(b' ');
        }
        joined.extend_from_slice(word);
    }
    joined
}

fn strip(line: &[u8]) -> &[u8] {
    let start = line.iter().position(|&b| !is_whitespace(b));
    match start {
        None => &[],
        Some(start) => {
            let end = line.iter().rposition(|&b| !is_whitespace(b)).unwrap();
            &line[start..=end]
        }
    }
}

/// Renders bytes the way Python's `decode("utf-8", errors="backslashreplace")` does: invalid
/// bytes become `\xNN`, so a broken submission still produces a storable, readable message.
fn decode_lossless(bytes: &[u8]) -> String {
    let mut out = String::new();
    let mut rest = bytes;
    while !rest.is_empty() {
        match std::str::from_utf8(rest) {
            Ok(valid) => {
                out.push_str(valid);
                return out;
            }
            Err(error) => {
                let valid = error.valid_up_to();
                out.push_str(std::str::from_utf8(&rest[..valid]).unwrap());
                let bad_end = valid + error.error_len().unwrap_or(rest.len() - valid);
                for byte in &rest[valid..bad_end] {
                    out.push_str(&format!("\\x{byte:02x}"));
                }
                rest = &rest[bad_end..];
            }
        }
    }
    out
}

fn render(line: &[u8]) -> String {
    let cut = if line.len() > LENGTH_LIMIT {
        &line[..LENGTH_LIMIT]
    } else {
        line
    };
    let mut text = decode_lossless(cut);
    if line.len() > LENGTH_LIMIT {
        text.push_str("...");
    }
    text.replace('\u{0}', "\\x00")
}

fn difference(expected: &[u8], found: &[u8], line: usize) -> String {
    format!(
        "Expected `{}`, found `{}` on line {}",
        render(expected),
        render(found),
        line
    )
}

fn compare(user: &[u8], correct: &[u8]) -> Result<(), String> {
    let mut user_lines = Lines::new(user);
    let mut correct_lines = Lines::new(correct);
    let mut line = 0;
    loop {
        let found = user_lines.next();
        let expected = correct_lines.next();
        line += 1;
        match (found, expected) {
            (None, None) => return Ok(()),
            (Some(found), None) => {
                if !strip(&found).is_empty() {
                    return Err("Contestant output too long".to_owned());
                }
            }
            (None, Some(expected)) => {
                if !strip(&expected).is_empty() {
                    return Err("Contestant output too short".to_owned());
                }
            }
            (Some(found), Some(expected)) => {
                let found = canonicalize(&found);
                let expected = canonicalize(&expected);
                if found != expected {
                    return Err(difference(&expected, &found, line));
                }
            }
        }
    }
}

/// Compares the two files the way the Python step does and returns the outcome (1.0 correct,
/// 0.0 wrong), the text shown to the contestant and the text shown to the admin.
pub fn white_diff(user: &[u8], correct: &[u8]) -> (f64, Vec<String>, Option<String>) {
    match compare(user, correct) {
        Ok(()) => (1.0, vec![SUCCESS_TEXT.to_owned()], None),
        Err(admin_text) => (0.0, vec![WRONG_TEXT.to_owned()], Some(admin_text)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;

    fn corpus() -> Value {
        serde_json::from_str(include_str!("../../../../verify/data/whitediff-corpus.json")).unwrap()
    }

    fn base64_decode(text: &str) -> Vec<u8> {
        const ALPHABET: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        let mut out = Vec::new();
        let mut buffer = 0u32;
        let mut bits = 0u32;
        for byte in text.bytes().filter(|&b| b != b'=') {
            let value = ALPHABET.iter().position(|&a| a == byte).unwrap() as u32;
            buffer = (buffer << 6) | value;
            bits += 6;
            if bits >= 8 {
                bits -= 8;
                out.push((buffer >> bits) as u8);
                buffer &= (1 << bits) - 1;
            }
        }
        out
    }

    fn text_of(value: &Value) -> Vec<String> {
        value
            .as_array()
            .unwrap()
            .iter()
            .map(|entry| entry.as_str().unwrap().to_owned())
            .collect()
    }

    #[test]
    fn replays_every_captured_case() {
        let corpus = corpus();
        let mut cases = 0;
        for case in corpus["diff"].as_array().unwrap() {
            let user = base64_decode(case["user"].as_str().unwrap());
            let correct = base64_decode(case["correct"].as_str().unwrap());
            let (outcome, text, admin_text) = white_diff(&user, &correct);
            let name = case["name"].as_str().unwrap();
            assert_eq!(outcome, case["outcome"].as_f64().unwrap(), "outcome of {name}");
            assert_eq!(text, text_of(&case["text"]), "text of {name}");
            let expected_admin = case["admin_text"].as_str().map(|text| text.to_owned());
            assert_eq!(admin_text, expected_admin, "admin text of {name}");
            cases += 1;
        }
        assert_eq!(cases, 18, "every captured case runs");
    }
}
