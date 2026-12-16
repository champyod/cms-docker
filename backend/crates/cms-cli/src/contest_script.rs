//! The fixed text and argv of `contest create`, as `scripts/__create_contests.sh` wrote them: the
//! usage the argument loop printed, the two tools' query strings (the same strings, in the same
//! argument order, so the shell's answer and this binary's answer come from the same tools), the
//! dry-run plan lines, the ending lines and the python program fed to the child's stdin.

/// `RED`, `GREEN`, `YELLOW`, `NC` in the script.
pub(crate) const RED: &str = "\u{1b}[0;31m";
pub(crate) const GREEN: &str = "\u{1b}[0;32m";
pub(crate) const YELLOW: &str = "\u{1b}[1;33m";
pub(crate) const NC: &str = "\u{1b}[0m";

/// The python program the script fed to `python3 -`: the quoted heredoc, without the trailing
/// newline the `$(cat <<'PYEOF' ... PYEOF)` command substitution stripped.
pub const PYTHON_PROGRAM: &str = "import datetime
import sys
from cms.db import Contest, SessionGen
from cms.db.filecacher import FileCacher

name, description, start_time, end_time, token_mode = sys.argv[1:6]
token_max, token_gen, max_sub, min_interval = (int(value) for value in sys.argv[6:10])

with SessionGen() as session:
    contest = Contest(
        name=name,
        description=description,
        start=datetime.datetime.fromisoformat(start_time),
        stop=datetime.datetime.fromisoformat(end_time),
        token_mode=token_mode,
        token_max_number=token_max,
        token_min_interval=datetime.timedelta(seconds=0),
        token_gen_interval=datetime.timedelta(minutes=token_gen),
        token_gen_number=0,
        max_submission_number=max_sub,
        max_user_test_number=max_sub,
        min_submission_interval=datetime.timedelta(seconds=min_interval),
        min_user_test_interval=datetime.timedelta(seconds=min_interval),
        score_precision=2
    )
    session.add(contest)
    session.commit()
    print(f\"✓ Created contest: {contest.name} (ID: {contest.id})\")";

/// Which extractor the file type selects: `yq` for YAML, `jq` for JSON.
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Tool {
    Yaml,
    Json,
}

impl Tool {
    pub fn of(kind: &str) -> Tool {
        if kind == "json" {
            Tool::Json
        } else {
            Tool::Yaml
        }
    }

    pub fn binary(self) -> &'static str {
        match self {
            Tool::Yaml => "yq",
            Tool::Json => "jq",
        }
    }

    /// `jq -r` prints a bare string; `yq` prints its own scalar without quotes. Only the jq
    /// queries carry `-r`.
    fn raw_flag(self) -> bool {
        matches!(self, Tool::Json)
    }
}

/// The nine field queries, in the `create_contest` argument order: `name description start_time
/// end_time token_mode token_max_number token_gen_time max_submission_number
/// min_submission_interval`. The last five carry the script's `// default` inside the query.
pub const FIELDS: [&str; 9] = [
    "name",
    "description",
    "start_time",
    "end_time",
    "token_mode // \"disabled\"",
    "token_max_number // 100",
    "token_gen_time // 30",
    "max_submission_number // 50",
    "min_submission_interval // 60",
];

/// One command as the shell built it: the program (`yq` / `jq`) and its argv.
pub struct Query {
    pub program: String,
    pub args: Vec<String>,
}

/// `yq '.contests | length' FILE` or `jq -r '.contests | length' FILE` — the script's count query
/// carried no `-r` for jq: `jq '.contests | length' "$FILE"`.
pub fn query_command(tool: Tool, expression: &str, file: &str) -> Vec<String> {
    let mut argv = vec![tool.binary().to_owned()];
    if tool.raw_flag() && expression != ".contests | length" {
        argv.push("-r".to_owned());
    }
    argv.push(expression.to_owned());
    argv.push(file.to_owned());
    argv
}

/// The extraction command for contest `<index>` and one field: `yq ".contests[$index].<field>"
/// FILE` — the query is a single double-quoted argument.
pub fn field_query(tool: Tool, index: u32, field: &str, file: &str) -> Query {
    let expression = format!(".contests[{index}].{field}");
    let mut args = Vec::new();
    if tool.raw_flag() {
        args.push("-r".to_owned());
    }
    args.push(expression);
    args.push(file.to_owned());
    Query {
        program: tool.binary().to_owned(),
        args,
    }
}

/// The banner: the green title line, then the file and type lines and a blank line.
pub fn head(file: &str, kind: &str) -> String {
    format!("{GREEN}Batch Contest Creator{NC}\nFile: {file}\nType: {kind}\n\n")
}

/// `^[A-Za-z0-9_-]+$` — the name is a cookie name and a URL path segment.
pub fn name_allowed(name: &str) -> bool {
    !name.is_empty()
        && name
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'_' || byte == b'-')
}

/// The five dry-run plan lines after `Creating contest: <name>`.
pub fn plan_lines(values: &[String; 9]) -> String {
    format!(
        "  [DRY RUN] Would create:\n    Name: {}\n    Description: {}\n    Start: {}\n    End: {}\n    Token Mode: {}\n",
        values[0], values[1], values[2], values[3], values[4]
    )
}

/// The ending after the loop: the dry-run line, or the success line and the two URLs.
pub fn ending(dry_run: bool) -> String {
    if dry_run {
        return format!("{YELLOW}Dry run complete. No contests were created.{NC}\n");
    }
    format!(
        "{GREEN}✓ All contests created successfully!{NC}\n\nAccess the contests at:\n  Admin Panel: http://127.0.0.1:8891 (loopback on the host, or over the tailnet — widening the bind means ADMIN_NEXT_BIND_IP, a security decision, since the panel trusts a proxy-written caller header)\n  Classic Admin: http://your-server:8889\n"
    )
}

/// The `usage()` function's body: `Usage: <$0> [OPTIONS]` then the options, the examples and the
/// sample YAML. The script ended `usage` with `exit 1`, which the caller answers.
pub fn usage(self_name: &str) -> String {
    format!(
        "Usage: {self_name} [OPTIONS]

Create multiple CMS contests from a batch file

Options:
  -f, --file FILE        Input file (YAML or JSON)
  -t, --type TYPE        File type: yaml or json (auto-detected if not specified)
  -d, --dry-run          Show what would be created without creating
  -h, --help             Show this help message

Examples:
  {self_name} --file contests.yaml
  {self_name} -f contests.json --dry-run

Sample YAML format (contests.yaml):
---
contests:
  - name: Practice Contest 2024
    description: A practice contest for beginners
    start_time: 2024-03-01T10:00:00
    end_time: 2024-03-01T12:00:00
    token_mode: disabled
    max_submission_number: 50
    min_submission_interval: 60
    
  - name: Advanced Contest 2024
    description: Expert level problems
    start_time: 2024-03-08T14:00:00
    end_time: 2024-03-08T17:00:00
    token_mode: finite
    token_max_number: 100
    token_gen_time: 30
"
    )
}

/// `command -v` said no: the missing tool's refusal and its installer lines.
pub fn missing_refusal(tool: Tool) -> String {
    match tool {
        Tool::Json => format!(
            "{RED}Error: 'jq' is required for JSON processing{NC}\nInstall with: sudo apt-get install jq\n"
        ),
        Tool::Yaml => format!(
            "{RED}Error: 'yq' is required for YAML processing{NC}\nInstall with: sudo wget -qO /usr/local/bin/yq https://github.com/mikefarah/yq/releases/latest/download/yq_linux_amd64\n             sudo chmod +x /usr/local/bin/yq\n"
        ),
    }
}
