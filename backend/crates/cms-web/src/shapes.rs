//! The route list and the answers a request gets when no handler answers it: the route table is
//! read from the tracked shapes file, so a route that moves in the app moves here too.

use std::sync::OnceLock;

use crate::http::Answer;

const UNAUTHORIZED_BODY: &str = "{\"success\":false,\"error\":\"Unauthorized\"}";
const UNEXPECTED_BODY: &str = "{\"success\":false,\"error\":\"An unexpected error occurred\"}";
const SHAPES: &str = include_str!("../../../../verify/web/api-shapes.toml");

// WHY: the panel parses the request body before it checks the session on this one route, so a
// bodyless PUT gets its generic 500 where every other method answers 401. Captured, not inferred.
const BODY_BEFORE_AUTH: &str = "/api/contests/[id]";

pub struct Route {
    pattern: String,
    segments: Vec<Segment>,
    methods: Vec<String>,
}

enum Segment {
    Literal(String),
    Any,
}

pub fn shapes() -> &'static [Route] {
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

fn matches(route: &Route, parts: &[&str]) -> bool {
    route.segments.len() == parts.len()
        && route
            .segments
            .iter()
            .zip(parts)
            .all(|(segment, part)| match segment {
                Segment::Literal(text) => text == part,
                Segment::Any => !part.is_empty(),
            })
}

pub fn parts_of(path: &str) -> Vec<&str> {
    path.split('/').filter(|part| !part.is_empty()).collect()
}

/// The answer a request gets when no handler claims it: the same status, content type and body the
/// panel gives, including the recorded 500 for a bodyless PUT.
pub fn answer(method: &str, target: &str, has_body: bool) -> Answer {
    let path = target.split('?').next().unwrap_or(target);
    if path == "/" && method == "GET" {
        return Answer {
            status: "307 Temporary Redirect",
            location: Some("/en"),
            content_type: None,
            extra_headers: Vec::new(),
            body: b"/en".to_vec(),
        };
    }
    let parts = parts_of(path);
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
        return Answer::empty("404 Not Found");
    };
    if !route.methods.iter().any(|exported| exported == method) {
        return Answer::empty("405 Method Not Allowed");
    }
    if !has_body && route.pattern == BODY_BEFORE_AUTH && method == "PUT" {
        return Answer::json("500 Internal Server Error", UNEXPECTED_BODY.to_owned());
    }
    Answer::json("401 Unauthorized", UNAUTHORIZED_BODY.to_owned())
}

/// The route count the tracked file declares, so the loader and the file cannot drift apart.
#[cfg(test)]
pub fn declared_rows() -> usize {
    SHAPES
        .lines()
        .find_map(|line| line.trim().strip_prefix("rows = "))
        .and_then(|count| count.parse().ok())
        .unwrap_or(0)
}
