//! The Rust home for the panel's API surface: it answers every route handler's unauthenticated
//! request with the same status, content type and body bytes the panel gives, and answers a
//! signed-in request for the routes it has ported from the database the panel reads.

mod access;
mod audit;
mod auth;
mod civil;
mod codec;
mod contest_fields;
mod contest_validation;
mod contests;
mod datasets;
mod db;
mod groups;
mod http;
mod json;
mod ranking;
mod records;
mod shapes;
mod tasks;
mod teams;
mod users;

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};

use crate::auth::Session;
use crate::http::{Answer, Request};

/// The request a connection carries, or nothing when the exchange is unusable.
fn read_request(stream: &mut TcpStream) -> Option<Request> {
    let mut reader = BufReader::new(stream.try_clone().ok()?);
    let mut request_line = String::new();
    reader.read_line(&mut request_line).ok()?;
    let mut headers = Vec::new();
    let mut line = String::new();
    while reader.read_line(&mut line).is_ok_and(|read| read > 2) {
        let trimmed = line.trim_end().to_owned();
        if let Some((name, value)) = trimmed.split_once(':') {
            headers.push((name.trim().to_owned(), value.trim().to_owned()));
        }
        line.clear();
    }
    let mut parts = request_line.split_whitespace();
    let method = parts.next()?.to_owned();
    let target = parts.next()?.to_owned();
    let length = headers
        .iter()
        .find(|(name, _)| name.eq_ignore_ascii_case("content-length"))
        .and_then(|(_, value)| value.trim().parse::<usize>().ok())
        .unwrap_or(0);
    let mut body = vec![0u8; length];
    if length > 0 {
        reader.read_exact(&mut body).ok()?;
    }
    Some(Request::new(method, target, headers, body))
}

/// A signed-in request reaches a handler only when one claims the route; everything else keeps the
/// answer the recorded corpus pins.
fn dispatch(request: &Request, url: &str, secret: Option<&str>) -> Answer {
    let session = secret.and_then(|secret| auth::read(request, secret));
    if let Some(session) = session {
        if let Some(answer) = handler(request, &session, url) {
            return answer;
        }
    }
    shapes::answer(&request.method, &request.target, !request.body.is_empty())
}

/// A route whose last segment is an id must not swallow a literal sibling (`/api/contests/batch`): when the
/// segment is not a number the request falls through to the shape table, which is what the panel answers.
fn numeric(segment: &str) -> bool {
    !segment.is_empty() && segment.chars().all(|c| c.is_ascii_digit())
}

fn handler(request: &Request, session: &Session, url: &str) -> Option<Answer> {
    let parts = shapes::parts_of(request.path());
    let method = request.method.as_str();
    match (method, parts.as_slice()) {
        ("GET", ["api", "users"]) => Some(users::list(request, session, url)),
        ("GET", ["api", "contestant-groups"]) => Some(groups::groups(request, session, url)),
        ("GET", ["api", "contest-usernames"]) => {
            Some(groups::contest_username(request, session, url))
        }
        ("GET", ["api", "datasets", _, "managers"]) => {
            Some(datasets::managers(request, session, url))
        }
        ("GET", ["api", "ranking", "logo"]) => Some(ranking::read_logo(request, session, url)),
        ("DELETE", ["api", "ranking", "logo"]) => Some(ranking::delete_logo(request, session, url)),
        ("DELETE", ["api", "ranking", "avatars", _]) => {
            Some(ranking::delete_avatar(request, session, url))
        }
        ("PUT", ["api", "users", id]) => {
            numeric(id).then(|| users::update(request, session, url, id))
        }
        ("DELETE", ["api", "users", id]) => numeric(id).then(|| users::delete(session, url, id)),
        ("DELETE", ["api", "contests", id]) => numeric(id).then(|| contests::delete(session, url, id)),
        ("DELETE", ["api", "tasks", id]) => numeric(id).then(|| tasks::delete(session, url, id)),
        ("GET", ["api", "users", "credentials", token]) => {
            numeric(token).then(|| users::credentials(session, url, token))
        },
        ("GET", ["api", "contestant-groups", id]) => numeric(id).then(|| groups::one(session, url, id)),
        ("GET", ["api", "contests", id]) => numeric(id).then(|| contests::one(session, url, id)),
        ("POST", ["api", "contestant-groups"]) => Some(groups::create(request, session, url)),
        ("POST", ["api", "teams"]) => Some(teams::create(request, session, url)),
        // Gated-only routes: the refusal is ported and the granted path is a service call this relay has
        // not ported, so it falls through rather than inventing an answer.
        ("POST", ["api", "contests"]) => {
            access::refuse_only(session, url, "contest:create", access::Wording::Route)
        }
        ("POST", ["api", "tasks"]) => {
            access::refuse_only(session, url, "task:create", access::Wording::Route)
        }
        ("POST", ["api", "tasks", "batch"]) => {
            access::refuse_only(session, url, "task:update", access::Wording::Route)
        }
        ("PUT", ["api", "tasks", id]) => numeric(id)
            .then(|| access::refuse_only(session, url, "task:update", access::Wording::Route))
            .flatten(),
        ("GET", ["api", "tasks", id, "diagnostics"]) => numeric(id)
            .then(|| access::refuse_only(session, url, "task:read", access::Wording::Service))
            .flatten(),
        ("DELETE", ["api", "contestant-groups", id]) => numeric(id).then(|| groups::delete(session, url, id)),
        ("POST", ["api", "contestant-groups", id, "members"]) => {
            numeric(id).then(|| groups::add_members(request, session, url, id))
        }
        ("DELETE", ["api", "contestant-groups", id, "members"]) => {
            numeric(id).then(|| groups::remove_members(request, session, url, id))
        }
        ("DELETE", ["api", "datasets", id]) => numeric(id).then(|| datasets::delete(session, url, id)),
        ("DELETE", ["api", "attachments", id]) => {
            Some(records::delete(session, url, id, &records::ATTACHMENT))
        }
        ("DELETE", ["api", "managers", id]) => {
            Some(records::delete(session, url, id, &records::MANAGER))
        }
        ("DELETE", ["api", "statements", id]) => {
            Some(records::delete(session, url, id, &records::STATEMENT))
        }
        ("DELETE", ["api", "teams", id]) => {
            Some(records::delete(session, url, id, &records::TEAM))
        }
        ("DELETE", ["api", "testcases", id]) => {
            Some(records::delete(session, url, id, &records::TESTCASE))
        }
        ("PUT", ["api", "contests", _]) => Some(contests::update(request, session, url)),
        _ => None,
    }
}

fn serve(mut stream: TcpStream, url: &str, secret: Option<&str>) {
    let Some(request) = read_request(&mut stream) else {
        return;
    };
    let reply = dispatch(&request, url, secret).rendered();
    let _ = stream.write_all(&reply);
    let _ = stream.flush();
}

fn main() {
    let listen = std::env::var("CMS_WEB_LISTEN").unwrap_or_else(|_| "127.0.0.1:28992".to_string());
    let url = db::main_url().unwrap_or_else(|message| {
        eprintln!("cms-web: {message}");
        eprintln!("cms-web: signed-in routes will answer 500 until it is set");
        String::new()
    });
    let secret = auth::secret();
    if secret.is_none() {
        eprintln!(
            "cms-web: AUTH_SECRET is not set: a session cookie cannot be verified, so every signed-in route answers 401"
        );
    }
    let listener = match TcpListener::bind(&listen) {
        Ok(listener) => listener,
        Err(error) => {
            eprintln!("cms-web: cannot bind {listen}: {error}");
            std::process::exit(1);
        }
    };
    println!("cms-web: listening on {listen}");
    for incoming in listener.incoming() {
        if let Ok(stream) = incoming {
            let url = url.clone();
            let secret = secret.clone();
            std::thread::spawn(move || serve(stream, &url, secret.as_deref()));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;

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

    #[test]
    fn answers_every_captured_panel_request() {
        let corpus: Value = serde_json::from_str(include_str!(
            "../../../../verify/web/captures/api-shapes.json"
        ))
        .unwrap();
        let mut cases = 0;
        for case in corpus["answer"].as_array().unwrap() {
            let method = case["method"].as_str().unwrap();
            let path = case["path"].as_str().unwrap();
            let has_body = case["body_sent"].as_bool().unwrap();
            let got = shapes::answer(method, path, has_body);
            let name = format!("{method} {path} body={has_body}");
            let status = case["status"].as_u64().unwrap();
            assert!(
                got.status.starts_with(&format!("{status} ")),
                "status of {name}: {}",
                got.status
            );
            assert_eq!(
                got.content_type.unwrap_or(""),
                case["content_type"].as_str().unwrap(),
                "content type of {name}"
            );
            let expected = base64_decode(case["body_b64"].as_str().unwrap());
            assert_eq!(got.body, expected, "body of {name}");
            cases += 1;
        }
        assert_eq!(cases, 165, "every captured answer runs");
    }

    #[test]
    fn shape_count_matches_the_tracked_file() {
        assert_eq!(shapes::shapes().len(), shapes::declared_rows());
    }
}
