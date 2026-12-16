//! The published map: `label|hostname|paths|tokens`, one line per row that owns a vhost root, plus
//! the server names the rendered front already claims.

use std::path::Path;

use crate::doc::Doc;

use super::{Placed, TABLE, Vars, placement};

pub(crate) fn front_vhost_lines(root: &Path, doc: &Doc) -> Result<String, String> {
    let mut lines = published(doc, &|name| std::env::var(name).ok())?;
    let front = root.join("config/grader.nginx.conf");
    if let Ok(text) = std::fs::read_to_string(&front) {
        lines.extend(claimed_hostnames(&text));
    }
    Ok(lines.join("\n"))
}

pub(super) fn published(
    doc: &Doc,
    lookup: &dyn Fn(&str) -> Option<String>,
) -> Result<Vec<String>, String> {
    let vars = Vars::new(doc, lookup);
    let placed = placement(&vars)?;
    let primary = TABLE[0].domain_var;
    let mut lines = Vec::new();
    for row in placed
        .iter()
        .filter(|row| row.owner && !row.domain.is_empty())
    {
        let tokens = vhost_tokens(&placed, row.domain_var, row.domain_var == primary);
        let paths = tokens
            .split(' ')
            .map(|token| token.split('=').next().unwrap_or_default())
            .collect::<Vec<_>>()
            .join(" ");
        lines.push(format!("{}|{}|{paths}|{tokens}", row.label, row.domain));
    }
    Ok(lines)
}

/// `_routes_vhost_locations`: the paths a vhost answers on, as `path=KEY` tokens. KEY is the
/// operator's `*_ROUTE_PATH` name, or `-` for a location the vhost's own template declares.
fn vhost_tokens(placed: &[Placed], domain_var: &str, is_primary: bool) -> String {
    let mut tokens = String::new();
    for row in placed
        .iter()
        .filter(|row| serves(row, domain_var, is_primary))
    {
        let (path, key) = if row.domain_var == domain_var && row.owner {
            ("/", row.path_var)
        } else if is_primary {
            (row.mirror.as_str(), row.primary_path_var)
        } else {
            (row.path.as_str(), row.path_var)
        };
        let key = if key.is_empty() { "-" } else { key };
        tokens.push_str(&format!(" {path}={key}"));
    }
    // The primary block declares two locations no table row owns, and a fragment at either of them
    // would take the login endpoint or the WebSocket upgrade off the vhost.
    if is_primary {
        tokens.push_str(" /login=- /ws=-");
    }
    tokens.trim_start().to_string()
}

/// A row answers its own domain's vhost at that vhost's root when it owns it and at its path when it
/// does not; on the primary vhost every row answers at the path it names there.
fn serves(row: &Placed, domain_var: &str, is_primary: bool) -> bool {
    if row.domain_var == domain_var {
        return row.owner || !row.path.is_empty();
    }
    is_primary && !row.mirror.is_empty()
}

/// `front_config_hostnames`: every hostname a server block in the rendered front claims, lower-cased
/// and deduplicated. The reference sorts under `LC_ALL=C`, so the byte order is the published one.
pub(super) fn claimed_hostnames(text: &str) -> Vec<String> {
    let mut names: Vec<String> = Vec::new();
    for line in text.lines() {
        let Some(rest) = line.trim_start().strip_prefix("server_name") else {
            continue;
        };
        if !rest.starts_with(|c: char| c.is_whitespace()) {
            continue;
        }
        let usage = rest.split(';').next().unwrap_or_default();
        for name in usage.split_whitespace() {
            let name = name.to_ascii_lowercase();
            if !names.contains(&name) {
                names.push(name);
            }
        }
    }
    names.sort();
    names
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_server_name_line_yields_its_hostnames_lower_cased_and_sorted() {
        let text = "server {\n  server_name Contest.Example.org www.Example.org;\n}\nserver_name b.example;\n";
        assert_eq!(
            claimed_hostnames(text),
            vec!["b.example", "contest.example.org", "www.example.org"]
        );
    }

    #[test]
    fn a_word_that_only_starts_like_server_name_is_not_a_hostname() {
        assert!(claimed_hostnames("server_names a b;\n").is_empty());
    }
}
