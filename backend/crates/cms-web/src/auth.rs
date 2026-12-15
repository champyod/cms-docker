//! The session cookie the panel sets: an HS256 JWT whose payload names the admin and its expiry.

use serde_json::Value;

use crate::codec;
use crate::http::Request;

const DEFAULT_COOKIE_NAME: &str = "session";

pub struct Session {
    pub admin_id: i32,
    /// The raw cookie, kept because the audit trail fingerprints it.
    pub token: String,
}

pub fn cookie_name() -> String {
    std::env::var("SESSION_COOKIE_NAME")
        .ok()
        .map(|name| name.trim().to_owned())
        .filter(|name| !name.is_empty())
        .unwrap_or_else(|| DEFAULT_COOKIE_NAME.to_owned())
}

pub fn secret() -> Option<String> {
    std::env::var("AUTH_SECRET")
        .ok()
        .map(|secret| secret.trim().to_owned())
        .filter(|secret| !secret.is_empty())
}

pub fn read(request: &Request, secret: &str) -> Option<Session> {
    let name = cookie_name();
    let header = request.header("cookie")?;
    let token = header
        .split(';')
        .filter_map(|pair| pair.trim().split_once('='))
        .find(|(key, _)| *key == name)
        .map(|(_, value)| value.trim().to_owned())?;
    let claims = claims(&token, secret)?;
    let raw_id = claims.get("userId")?;
    let admin_id = js_parse_int(&match raw_id {
        Value::String(text) => text.clone(),
        Value::Number(number) => number.to_string(),
        _ => return None,
    })?;
    Some(Session { admin_id, token })
}

fn claims(token: &str, secret: &str) -> Option<Value> {
    let mut parts = token.split('.');
    let head = parts.next()?;
    let body = parts.next()?;
    let signature = parts.next()?;
    if parts.next().is_some() {
        return None;
    }
    let header: Value = serde_json::from_slice(&codec::base64url_decode(head)?).ok()?;
    if header.get("alg")?.as_str()? != "HS256" {
        return None;
    }
    let expected = codec::hmac_sha256(secret.as_bytes(), format!("{head}.{body}").as_bytes());
    if !codec::equal_bytes(&expected, &codec::base64url_decode(signature)?) {
        return None;
    }
    let payload: Value = serde_json::from_slice(&codec::base64url_decode(body)?).ok()?;
    if let Some(exp) = payload.get("exp") {
        let expires = exp.as_f64()?;
        if expires <= seconds_now() {
            return None;
        }
    }
    Some(payload)
}

/// `Number.parseInt` with a decimal radix: leading digits win, and no digits means no id.
fn js_parse_int(text: &str) -> Option<i32> {
    let trimmed = text.trim_start();
    let mut sign = 1i64;
    let mut digit_start = 0;
    if trimmed.starts_with('-') {
        sign = -1;
        digit_start = 1;
    } else if trimmed.starts_with('+') {
        digit_start = 1;
    }
    let digits: String = trimmed[digit_start..]
        .chars()
        .take_while(|character| character.is_ascii_digit())
        .collect();
    if digits.is_empty() {
        return None;
    }
    let value = sign * digits.parse::<i64>().ok()?;
    i32::try_from(value).ok()
}

fn seconds_now() -> f64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|span| span.as_secs_f64())
        .unwrap_or(0.0)
}

/// The fingerprint the panel stores on audit rows in place of the session token.
pub fn fingerprint(token: &str) -> String {
    codec::sha256_hex(token.as_bytes())[..16].to_owned()
}
