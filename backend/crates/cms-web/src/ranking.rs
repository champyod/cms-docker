//! GET /api/ranking/logo, DELETE /api/ranking/logo and DELETE /api/ranking/avatars/[user]: the
//! ranking images the service reads from the directory the environment names.

use std::path::{Path, PathBuf};

use crate::auth::Session;
use crate::http::{Answer, Request};
use crate::{access, civil, db};

/// The formats the upload surface probes, in the order the service tries them.
const EXTENSIONS: [&str; 4] = ["png", "jpg", "gif", "bmp"];
const DIR_ENV: &str = "CMS_RANKING_LIB_DIR";
const DEFAULT_DIR: &str = "/var/local/lib/cms/ranking";
const MIRROR_ENV: &str = "CMS_HOST_ASSETS_DIR";

pub fn read_logo(_request: &Request, session: &Session, url: &str) -> Answer {
    let mut client = match db::connect(url) {
        Ok(client) => client,
        Err(_) => return db::failure(),
    };
    if let Err(answer) = gate(&mut client, session, "ranking:read") {
        return answer;
    }
    let found = find_logo(&volume_dir()).or_else(|| mirror_dir().and_then(|dir| find_logo(&dir)));
    match found {
        Some((path, extension)) => serve(&path, extension),
        None => Answer::json(
            "200 OK",
            "{\"success\":true,\"exists\":false,\"fallback\":true}".to_owned(),
        ),
    }
}

pub fn delete_logo(_request: &Request, session: &Session, url: &str) -> Answer {
    let mut client = match db::connect(url) {
        Ok(client) => client,
        Err(_) => return db::failure(),
    };
    if let Err(answer) = gate(&mut client, session, "ranking:update") {
        return answer;
    }
    remove_logos(&volume_dir());
    if let Some(dir) = mirror_dir() {
        remove_logos(&dir);
    }
    Answer::json("200 OK", "{\"success\":true,\"reverted\":true}".to_owned())
}

pub fn delete_avatar(request: &Request, session: &Session, url: &str) -> Answer {
    let mut client = match db::connect(url) {
        Ok(client) => client,
        Err(_) => return db::failure(),
    };
    if let Err(answer) = gate(&mut client, session, "ranking:update") {
        return answer;
    }
    let Some(key) = avatar_key(request) else {
        return Answer::json("400 Bad Request", unsupported_key());
    };
    if !is_safe_key(&key) {
        return Answer::json("400 Bad Request", unsupported_key());
    }
    let directory = volume_dir().join("avatars");
    for extension in EXTENSIONS {
        let _ = std::fs::remove_file(directory.join(format!("{key}.{extension}")));
    }
    Answer::json("200 OK", "{\"success\":true,\"removed\":true}".to_owned())
}

fn unsupported_key() -> String {
    "{\"success\":false,\"error\":\"Unsupported face key\"}".to_owned()
}

fn gate(client: &mut postgres::Client, session: &Session, key: &str) -> Result<(), Answer> {
    let gate = access::load(client, session.admin_id)?;
    gate.require(key)
}

/// The key becomes a filename on a volume both containers share, so it is restricted here too.
fn is_safe_key(key: &str) -> bool {
    !key.is_empty()
        && key.chars().all(|character| {
            character.is_ascii_alphanumeric() || character == '_' || character == '-'
        })
}

fn avatar_key(request: &Request) -> Option<String> {
    let parts: Vec<&str> = request
        .path()
        .split('/')
        .filter(|part| !part.is_empty())
        .collect();
    parts
        .get(3)
        .map(|segment| crate::json::percent_decode(segment))
}

fn volume_dir() -> PathBuf {
    PathBuf::from(
        std::env::var(DIR_ENV)
            .ok()
            .map(|dir| dir.trim().to_owned())
            .filter(|dir| !dir.is_empty())
            .unwrap_or_else(|| DEFAULT_DIR.to_owned()),
    )
}

/// The host mirror the panel keeps beside the repository; unset means this relay has no mirror to
/// look in, which is the state a panel reports when the directory is absent.
fn mirror_dir() -> Option<PathBuf> {
    std::env::var(MIRROR_ENV)
        .ok()
        .map(|dir| dir.trim().to_owned())
        .filter(|dir| !dir.is_empty())
        .map(PathBuf::from)
}

fn find_logo(directory: &Path) -> Option<(PathBuf, &'static str)> {
    EXTENSIONS.into_iter().find_map(|extension| {
        let candidate = directory.join(format!("logo.{extension}"));
        candidate.exists().then_some((candidate, extension))
    })
}

fn remove_logos(directory: &Path) {
    for extension in EXTENSIONS {
        let _ = std::fs::remove_file(directory.join(format!("logo.{extension}")));
    }
}

/// A stored logo is served as its own bytes, with the four headers the panel's `serveImageFile` sets.
fn serve(path: &Path, extension: &'static str) -> Answer {
    let (Ok(bytes), Ok(metadata)) = (std::fs::read(path), std::fs::metadata(path)) else {
        return Answer::json(
            "500 Internal Server Error",
            "{\"success\":false,\"error\":\"Failed to read ranking logo\"}".to_owned(),
        );
    };
    let modified = metadata
        .modified()
        .ok()
        .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|span| civil::http_date(span.as_secs() as i64))
        .unwrap_or_default();
    Answer {
        status: "200 OK",
        location: None,
        content_type: Some(mime(extension)),
        extra_headers: vec![
            ("Cache-Control", "no-store, must-revalidate".to_owned()),
            ("Last-Modified", modified),
        ],
        body: bytes,
    }
}

fn mime(extension: &'static str) -> &'static str {
    match extension {
        "png" => "image/png",
        "jpg" => "image/jpeg",
        "gif" => "image/gif",
        _ => "image/bmp",
    }
}
