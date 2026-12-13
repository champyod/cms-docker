//! The Rust home for the panel's API surface: it answers every route handler's unauthenticated
//! request with the same status, content type and body bytes the panel gives. The route list is
//! read from the tracked shapes file, so a route that moves in the app moves here too.

use std::io::{BufRead, BufReader, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::OnceLock;

const UNAUTHORIZED_BODY: &str = "{\"success\":false,\"error\":\"Unauthorized\"}";
const UNEXPECTED_BODY: &str = "{\"success\":false,\"error\":\"An unexpected error occurred\"}";
const SHAPES: &str = include_str!("../../../../verify/web/api-shapes.toml");

// WHY: the panel parses the request body before it checks the session on this one route, so a
// bodyless PUT gets its generic 500 where every other method answers 401. Captured, not inferred.
const BODY_BEFORE_AUTH: &str = "/api/contests/[id]";

struct Route {
    pattern: String,
    segments: Vec<Segment>,
    methods: Vec<String>,
}

enum Segment {
    Literal(String),
    Any,
}

struct Answer {
    status: &'static str,
    location: Option<&'static str>,
    content_type: Option<&'static str>,
    body: String,
}

fn segments_of(pattern: &str) -> Vec<Segment> {
    pattern
        .split('/')
        .filter(|part| !part.is_empty())
        .map(|part| {
            if part.starts_with('[') && part.ends_with(']') {
                Segment::Any
            } else {
                Segment::Literal(part.to_owned())
            }
        })
        .collect()
}

fn shapes() -> &'static [Route] {
    static ROUTES: OnceLock<Vec<Route>> = OnceLock::new();
    ROUTES.get_or_init(|| {
        let mut routes = Vec::new();
        let mut pattern = String::new();
        for line in SHAPES.lines() {
            let trimmed = line.trim();
            if let Some(rest) = trimmed.strip_prefix("path = \"") {
                pattern = rest.trim_end_matches('"').to_owned();
            } else if let Some(rest) = trimmed.strip_prefix("methods = [") {
                let methods: Vec<String> = rest
                    .trim_end_matches(']')
                    .split(',')
                    .map(|method| method.trim().trim_matches('"').to_owned())
                    .filter(|method| !method.is_empty())
                    .collect();
                routes.push(Route {
                    segments: segments_of(&pattern),
                    pattern: pattern.clone(),
                    methods,
                });
            }
        }
        routes
    })
}

fn matches(route: &Route, parts: &[&str]) -> bool {
    route.segments.len() == parts.len()
        && route.segments.iter().zip(parts).all(|(segment, part)| match segment {
            Segment::Literal(text) => text == part,
            Segment::Any => !part.is_empty(),
        })
}

fn path_of(target: &str) -> &str {
    target.split('?').next().unwrap_or(target)
}

fn answered(status: &'static str, content_type: Option<&'static str>, body: &str) -> Answer {
    Answer {
        status,
        location: None,
        content_type,
        body: body.to_owned(),
    }
}

fn answer(method: &str, target: &str, has_body: bool) -> Answer {
    let path = path_of(target);
    if path == "/" && method == "GET" {
        return Answer {
            status: "307 Temporary Redirect",
            location: Some("/en"),
            content_type: None,
            body: "/en".to_owned(),
        };
    }
    let parts: Vec<&str> = path.split('/').filter(|part| !part.is_empty()).collect();
    let specificity = |route: &&Route| {
        route
            .segments
            .iter()
            .filter(|segment| matches!(segment, Segment::Literal(_)))
            .count()
    };
    let Some(route) = shapes()
        .iter()
        .filter(|route| matches(route, &parts))
        .max_by_key(specificity)
    else {
        return answered("404 Not Found", None, "");
    };
    if !route.methods.iter().any(|exported| exported == method) {
        return answered("405 Method Not Allowed", None, "");
    }
    if !has_body && route.pattern == BODY_BEFORE_AUTH && method == "PUT" {
        return answered("500 Internal Server Error", Some("application/json"), UNEXPECTED_BODY);
    }
    answered("401 Unauthorized", Some("application/json"), UNAUTHORIZED_BODY)
}

fn render(target: &Answer) -> String {
    let mut out = format!("HTTP/1.1 {}\r\n", target.status);
    if let Some(location) = target.location {
        out.push_str(&format!("Location: {location}\r\n"));
    }
    if let Some(content_type) = target.content_type {
        out.push_str(&format!("Content-Type: {content_type}\r\n"));
    }
    out.push_str(&format!(
        "Content-Length: {}\r\nConnection: close\r\n\r\n",
        target.body.len()
    ));
    out.push_str(&target.body);
    out
}

fn content_length(headers: &[String]) -> usize {
    headers
        .iter()
        .find_map(|header| {
            let (name, value) = header.split_once(':')?;
            name.eq_ignore_ascii_case("content-length")
                .then(|| value.trim().parse().ok())?
        })
        .unwrap_or(0)
}

fn serve(mut stream: TcpStream) {
    let mut request_line = String::new();
    let mut reader = BufReader::new(match stream.try_clone() {
        Ok(clone) => clone,
        Err(_) => return,
    });
    if reader.read_line(&mut request_line).is_err() {
        return;
    }
    let mut headers = Vec::new();
    let mut line = String::new();
    while reader.read_line(&mut line).is_ok_and(|read| read > 2) {
        headers.push(line.trim_end().to_owned());
        line.clear();
    }
    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("");
    let target = parts.next().unwrap_or("");
    let reply = render(&answer(method, target, content_length(&headers) > 0));
    let _ = stream.write_all(reply.as_bytes());
    let _ = stream.flush();
}

fn main() {
    let listen = std::env::var("CMS_WEB_LISTEN").unwrap_or_else(|_| "127.0.0.1:28992".to_string());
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
            std::thread::spawn(move || serve(stream));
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
            let got = answer(method, path, has_body);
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
            assert_eq!(got.body.as_bytes(), expected, "body of {name}");
            cases += 1;
        }
        assert_eq!(cases, 165, "every captured answer runs");
    }

    #[test]
    fn shape_count_matches_the_tracked_file() {
        let declared: usize = SHAPES
            .lines()
            .find_map(|line| line.trim().strip_prefix("rows = "))
            .unwrap()
            .parse()
            .unwrap();
        assert_eq!(shapes().len(), declared);
    }
}
