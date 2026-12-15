//! The two service arrays: `ContestWebServer` from the deploy config, `Worker` from the
//! `WORKER_<n>` keys, and the template's own block removed first so a stale one cannot survive.

use super::{Settings, map_lines};

const CONTEST_PORT: u32 = 21000;

pub(super) fn inject(text: &str, settings: &Settings) -> String {
    let text = contest_web_servers(text, settings);
    let text = strip_worker(&text);
    worker_servers(&text, settings)
}

fn contest_web_servers(text: &str, settings: &Settings) -> String {
    let raw = settings.trimmed("CONTESTS_DEPLOY_CONFIG");
    if raw.is_empty() || raw == "[]" {
        return text.to_string();
    }
    let entries: Vec<String> = ids(&raw)
        .iter()
        .map(|id| format!("[\"cms-contest-web-server-{id}\", {CONTEST_PORT}]"))
        .collect();
    if entries.is_empty() {
        return text.to_string();
    }
    let block = format!("ContestWebServer = [\n    {}\n]", entries.join(",\n    "));
    place_block(text, &block)
}

fn place_block(text: &str, block: &str) -> String {
    let stripped = strip_block(text, |head| {
        head.starts_with("ContestWebServer = [") || head.starts_with("# ContestWebServer = [")
    });
    let lines: Vec<&str> = stripped.lines().collect();
    let at = ["AdminWebServer", "ProxyService"]
        .iter()
        .find_map(|service| {
            lines
                .iter()
                .position(|line| line.trim_start().starts_with(service))
        })
        .unwrap_or(lines.len());
    let mut out: Vec<&str> = lines[..at].to_vec();
    out.push(block);
    out.extend_from_slice(&lines[at..]);
    finish(&out)
}

fn strip_worker(text: &str) -> String {
    strip_block(text, |head| {
        head.starts_with("Worker = [") || head.starts_with("# Worker = [") || head == "# Worker ="
    })
}

fn worker_servers(text: &str, settings: &Settings) -> String {
    let workers = worker_entries(settings);
    if workers.is_empty() || !text.contains("EvaluationService =") {
        return text.to_string();
    }
    let entries: Vec<String> = workers
        .iter()
        .map(|(host, port)| format!("[\"{host}\", {port}]"))
        .collect();
    let block = format!("Worker = [\n    {}\n]", entries.join(",\n    "));
    map_lines(text, |line| {
        line.trim_start()
            .starts_with("EvaluationService =")
            .then(|| format!("{line}\n{block}"))
    })
}

/// `WORKER_<n> = "host:port"`, in the numeric order the reference's `sort -k2,2n` gives them.
fn worker_entries(settings: &Settings) -> Vec<(String, String)> {
    let mut found: Vec<(u64, String, String)> = Vec::new();
    for (name, value) in settings.env_pairs() {
        let Some(index) = name
            .strip_prefix("WORKER_")
            .and_then(|rest| rest.parse::<u64>().ok())
        else {
            continue;
        };
        let mut parts = value.split(':');
        let (host, port) = (
            parts.next().unwrap_or_default(),
            parts.next().unwrap_or_default(),
        );
        if host.is_empty() || port.is_empty() || !port.chars().all(|c| c.is_ascii_digit()) {
            continue;
        }
        found.push((index, host.to_string(), port.to_string()));
    }
    found.sort_by_key(|(index, _, _)| *index);
    found
        .into_iter()
        .map(|(_, host, port)| (host, port))
        .collect()
}

/// The deploy config is a JSON array of objects and only each object's `id` reaches the array; the
/// crate carries no JSON dependency, so this reads the one shape the panel writes.
fn ids(raw: &str) -> Vec<String> {
    let mut ids = Vec::new();
    let mut index = 0;
    while let Some(found) = raw[index..].find("\"id\"") {
        let after = index + found + "\"id\"".len();
        index = after;
        if let Some(id) = id_value(&raw[after..]) {
            ids.push(id);
        }
    }
    ids
}

fn id_value(rest: &str) -> Option<String> {
    let tail = rest.get(rest.find(':')? + 1..)?.trim_start();
    if let Some(quoted) = tail.strip_prefix('"') {
        return Some(quoted.split('"').next()?.to_string()).filter(|id| !id.is_empty());
    }
    let digits: String = tail.chars().take_while(char::is_ascii_digit).collect();
    (!digits.is_empty() && digits != "0").then_some(digits)
}

fn strip_block(text: &str, is_head: impl Fn(&str) -> bool) -> String {
    let lines: Vec<&str> = text.lines().collect();
    let mut out: Vec<&str> = Vec::with_capacity(lines.len());
    let mut skip_until: Option<usize> = None;
    for (index, line) in lines.iter().enumerate() {
        if skip_until.is_some_and(|until| index <= until) {
            continue;
        }
        if is_head(line.trim()) {
            if let Some(end) = block_end(&lines, index) {
                skip_until = Some(end);
            }
            continue;
        }
        out.push(line);
    }
    finish(&out)
}

fn block_end(lines: &[&str], start: usize) -> Option<usize> {
    let mut depth: i64 = 0;
    for (index, line) in lines.iter().enumerate().skip(start) {
        depth += line.matches('[').count() as i64;
        depth -= line.matches(']').count() as i64;
        if depth <= 0 && (index > start || line.contains(']')) {
            return Some(index);
        }
    }
    None
}

fn finish(lines: &[&str]) -> String {
    format!("{}\n", lines.join("\n"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::doc::Doc;

    fn settings(doc: &Doc) -> Settings<'_> {
        Settings::for_test(doc)
    }

    const SERVICES: &str = "[services]\nEvaluationService = [[\"cms-evaluation-service\", 25000]]\n\
# Worker definitions are now managed through the Admin Panel UI Uncomment and modify if you need to manually define workers Worker = [ [\"cms-worker-0\", 26000], ]\n\
ContestWebServer = [[\"cms-contest-web-server\", 21000]]\nAdminWebServer = [[\"cms-admin-web-server\", 21100]]\n";

    #[test]
    fn a_worker_key_becomes_one_entry_after_the_evaluation_service() {
        let doc =
            Doc::parse("[worker]\nWORKER_0 = \"0.0.0.0:26000\"\nWORKER_1 = \"0.0.0.0:26001\"\n");
        let out = inject(SERVICES, &settings(&doc));
        assert!(
            out.contains(
                "EvaluationService = [[\"cms-evaluation-service\", 25000]]\nWorker = [\n    [\"0.0.0.0\", 26000],\n    [\"0.0.0.0\", 26001]\n]\n"
            ),
            "{out}"
        );
    }

    #[test]
    fn no_worker_key_leaves_the_sample_comment_where_it_is() {
        let out = inject(
            SERVICES,
            &settings(&Doc::parse("[worker]\nWORKER_SHARD = 0\n")),
        );
        assert!(
            out.contains("# Worker definitions are now managed"),
            "{out}"
        );
        assert!(!out.contains("\nWorker = ["), "{out}");
    }

    #[test]
    fn a_deployed_contest_list_replaces_the_sample_array() {
        let doc =
            Doc::parse("[core]\nCONTESTS_DEPLOY_CONFIG = \"[{\\\"id\\\": 3}, {\\\"id\\\": 4}]\"\n");
        let out = inject(SERVICES, &settings(&doc));
        assert!(
            out.contains(
                "ContestWebServer = [\n    [\"cms-contest-web-server-3\", 21000],\n    [\"cms-contest-web-server-4\", 21000]\n]\nAdminWebServer"
            ),
            "{out}"
        );
        assert!(!out.contains("\"cms-contest-web-server\""));
    }
}
