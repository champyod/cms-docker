//! The first Rust home for panel routes: it answers the captured unauthenticated requests with the
//! same status, content type and body bytes, so `verify/web/route.sh` can compare the two sides.

use std::io::{BufRead, BufReader, Write};
use std::net::{TcpListener, TcpStream};

const UNAUTHORIZED_BODY: &str = "{\"success\":false,\"error\":\"Unauthorized\"}";

struct Answer {
    status: &'static str,
    location: Option<&'static str>,
    content_type: Option<&'static str>,
    body: &'static str,
}

const fn answer(status: &'static str, location: Option<&'static str>, content_type: Option<&'static str>, body: &'static str) -> Answer {
    Answer { status, location, content_type, body }
}

fn route(method: &str, path: &str) -> Answer {
    match (method, path) {
        ("GET", "/") => answer("307 Temporary Redirect", Some("/en"), None, "/en"),
        ("GET", "/api/users") => answer("401 Unauthorized", None, Some("application/json"), UNAUTHORIZED_BODY),
        ("GET", "/api/notifications/stream") => answer("401 Unauthorized", None, Some("application/json"), UNAUTHORIZED_BODY),
        ("GET", "/api/contests") => answer("405 Method Not Allowed", None, None, ""),
        (_, "/api/contests") => answer("405 Method Not Allowed", None, None, ""),
        _ => answer("404 Not Found", None, None, ""),
    }
}

fn render(target: &Answer) -> String {
    let mut out = format!("HTTP/1.1 {}\r\n", target.status);
    if let Some(location) = target.location {
        out.push_str(&format!("Location: {location}\r\n"));
    }
    if let Some(content_type) = target.content_type {
        out.push_str(&format!("Content-Type: {content_type}\r\n"));
    }
    out.push_str(&format!("Content-Length: {}\r\nConnection: close\r\n\r\n", target.body.len()));
    out.push_str(target.body);
    out
}

fn serve(mut stream: TcpStream) {
    let mut line = String::new();
    let mut reader = BufReader::new(match stream.try_clone() {
        Ok(clone) => clone,
        Err(_) => return,
    });
    if reader.read_line(&mut line).is_err() {
        return;
    }
    let mut parts = line.split_whitespace();
    let method = parts.next().unwrap_or("");
    let path = parts.next().unwrap_or("");
    let reply = render(&route(method, path));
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

    #[test]
    fn root_redirects_to_en() {
        let reply = render(&route("GET", "/"));
        assert!(reply.starts_with("HTTP/1.1 307 Temporary Redirect\r\nLocation: /en\r\n"));
        assert!(reply.ends_with("\r\n\r\n/en"));
    }

    #[test]
    fn users_answers_unauthorized_json() {
        let reply = render(&route("GET", "/api/users"));
        assert!(reply.contains("HTTP/1.1 401 Unauthorized"));
        assert!(reply.contains("Content-Type: application/json"));
        assert!(reply.ends_with(UNAUTHORIZED_BODY));
    }

    #[test]
    fn contests_answers_method_not_allowed_without_body() {
        let reply = render(&route("GET", "/api/contests"));
        assert!(reply.contains("405 Method Not Allowed"));
        assert!(!reply.contains("Content-Type"));
        assert!(reply.ends_with("Content-Length: 0\r\nConnection: close\r\n\r\n"));
    }

    #[test]
    fn unknown_path_is_not_found() {
        let reply = render(&route("GET", "/nope"));
        assert!(reply.contains("404 Not Found"));
    }
}
