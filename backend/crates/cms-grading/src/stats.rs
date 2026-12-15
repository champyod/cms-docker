//! Statistics of a sandboxed execution, ported from src/cms/grading/steps/stats.py: what the
//! contestant can see is a sanitised transcript, and what the submission is charged for is the
//! merged time, wall clock and memory of every command it ran.

pub const EXIT_OK: &str = "ok";
pub const EXIT_SIGNAL: &str = "signal";

#[derive(Clone, Debug, PartialEq)]
pub struct Stats {
    pub execution_time: Option<f64>,
    pub execution_wall_clock_time: Option<f64>,
    pub execution_memory: Option<i64>,
    pub exit_status: String,
    pub signal: Option<i64>,
    pub stdout: Option<String>,
    pub stderr: Option<String>,
}

fn replaced_char(code: u32) -> bool {
    code <= 0x08 || code == 0x0b || code == 0x0c || (0x0e..=0x1f).contains(&code) || (0x7f..=0xbf).contains(&code)
}

/// Decodes captured output the way the Python helper does: invalid UTF-8 becomes U+FFFD, control
/// characters that PostgreSQL or a browser would choke on become U+FFFD too, and the edges are
/// trimmed.
pub fn sanitize_output(bytes: &[u8]) -> String {
    let decoded = String::from_utf8_lossy(bytes);
    let mut cleaned = String::with_capacity(decoded.len());
    for character in decoded.chars() {
        let replacement = replaced_char(character as u32);
        cleaned.push(if replacement { '\u{fffd}' } else { character });
    }
    cleaned.trim().to_owned()
}

fn sum_or_keep(first: Option<f64>, second: Option<f64>) -> Option<f64> {
    match (first, second) {
        (None, value) | (value, None) => value,
        (Some(left), Some(right)) => Some(left + right),
    }
}

fn max_or_keep(first: Option<f64>, second: Option<f64>) -> Option<f64> {
    match (first, second) {
        (None, value) | (value, None) => value,
        (Some(left), Some(right)) => Some(left.max(right)),
    }
}

fn summed_bytes(first: Option<i64>, second: Option<i64>) -> Option<i64> {
    match (first, second) {
        (None, value) | (value, None) => value,
        (Some(left), Some(right)) => Some(left + right),
    }
}

fn max_bytes(first: Option<i64>, second: Option<i64>) -> Option<i64> {
    match (first, second) {
        (None, value) | (value, None) => value,
        (Some(left), Some(right)) => Some(left.max(right)),
    }
}

fn joined(first: &Option<String>, second: &Option<String>) -> Option<String> {
    match (first, second) {
        (Some(left), Some(right)) => Some(format!("{left}\n===\n{right}")),
        (Some(left), None) => Some(left.clone()),
        (None, Some(right)) => Some(right.clone()),
        (None, None) => None,
    }
}

/// Merges two executions the way the Python helper does: times add up, memory adds up when the two
/// ran at the same time and is the larger one when they ran one after the other, wall clock is the
/// other way round, and the first failing status wins with its own signal.
pub fn merge(first: Option<&Stats>, second: &Stats, concurrent: bool) -> Stats {
    let Some(first) = first else {
        return second.clone();
    };
    let mut merged = first.clone();
    merged.execution_time = sum_or_keep(first.execution_time, second.execution_time);
    if concurrent {
        merged.execution_wall_clock_time =
            max_or_keep(first.execution_wall_clock_time, second.execution_wall_clock_time);
        merged.execution_memory = summed_bytes(first.execution_memory, second.execution_memory);
    } else {
        merged.execution_wall_clock_time =
            sum_or_keep(first.execution_wall_clock_time, second.execution_wall_clock_time);
        merged.execution_memory = max_bytes(first.execution_memory, second.execution_memory);
    }
    if first.exit_status == EXIT_OK {
        merged.exit_status = second.exit_status.clone();
        if second.exit_status == EXIT_SIGNAL {
            merged.signal = second.signal;
        }
    }
    if merged.stdout.is_some() || second.stdout.is_some() {
        merged.stdout = joined(&merged.stdout, &second.stdout);
    }
    if merged.stderr.is_some() || second.stderr.is_some() {
        merged.stderr = joined(&merged.stderr, &second.stderr);
    }
    merged
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testutil::base64_decode;
    use serde_json::Value;

    fn corpus() -> Value {
        serde_json::from_str(include_str!("../../../../verify/data/stats-corpus.json")).unwrap()
    }

    fn optional_f64(value: &Value) -> Option<f64> {
        value.as_f64()
    }

    fn optional_i64(value: &Value) -> Option<i64> {
        value.as_i64()
    }

    fn optional_text(value: &Value) -> Option<String> {
        value.as_str().map(|text| text.to_owned())
    }

    fn stats_from(value: &Value) -> Stats {
        Stats {
            execution_time: optional_f64(&value["execution_time"]),
            execution_wall_clock_time: optional_f64(&value["execution_wall_clock_time"]),
            execution_memory: optional_i64(&value["execution_memory"]),
            exit_status: value["exit_status"].as_str().unwrap().to_owned(),
            signal: optional_i64(&value["signal"]),
            stdout: optional_text(&value["stdout"]),
            stderr: optional_text(&value["stderr"]),
        }
    }

    #[test]
    fn replays_every_captured_stats_case() {
        let corpus = corpus();
        let mut cases = 0;
        for case in corpus["stats"].as_array().unwrap() {
            let sandbox = &case["sandbox"];
            let collect = case["collect"].as_bool().unwrap();
            let mut stats = Stats {
                execution_time: optional_f64(&sandbox["time"]),
                execution_wall_clock_time: optional_f64(&sandbox["wall"]),
                execution_memory: optional_i64(&sandbox["memory"]),
                exit_status: sandbox["status"].as_str().unwrap().to_owned(),
                signal: optional_i64(&sandbox["signal"]),
                stdout: None,
                stderr: None,
            };
            if stats.exit_status == EXIT_SIGNAL {
                stats.signal = optional_i64(&sandbox["signal"]);
            }
            if collect {
                stats.stdout = Some(sanitize_output(&base64_decode(
                    sandbox["stdout"].as_str().unwrap(),
                )));
                stats.stderr = Some(sanitize_output(&base64_decode(
                    sandbox["stderr"].as_str().unwrap(),
                )));
            }
            let name = case["name"].as_str().unwrap();
            assert_eq!(stats, stats_from(&case["result"]), "stats of {name}");
            cases += 1;
        }
        assert_eq!(cases, 6, "every captured stats case runs");
    }

    #[test]
    fn replays_every_captured_merge_case() {
        let corpus = corpus();
        let mut cases = 0;
        for case in corpus["merge"].as_array().unwrap() {
            let first = (!case["first"].is_null()).then(|| stats_from(&case["first"]));
            let second = stats_from(&case["second"]);
            let merged = merge(first.as_ref(), &second, case["concurrent"].as_bool().unwrap());
            let name = case["name"].as_str().unwrap();
            assert_eq!(merged, stats_from(&case["merged"]), "merge of {name}");
            cases += 1;
        }
        assert_eq!(cases, 7, "every captured merge case runs");
    }

    #[test]
    fn the_first_failure_keeps_its_own_status() {
        let first = Stats {
            execution_time: Some(2.0),
            execution_wall_clock_time: Some(2.0),
            execution_memory: Some(10),
            exit_status: "timeout".to_owned(),
            signal: None,
            stdout: None,
            stderr: None,
        };
        let second = Stats {
            execution_time: Some(0.1),
            execution_wall_clock_time: Some(0.2),
            execution_memory: Some(0),
            exit_status: EXIT_OK.to_owned(),
            signal: None,
            stdout: None,
            stderr: None,
        };
        let merged = merge(Some(&first), &second, true);
        assert_eq!(merged.exit_status, "timeout");
    }
}
