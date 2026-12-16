//! The route table `scripts/__domain_routes.sh` states, reduced to what the config sync publishes:
//! which row owns a vhost root, which paths that vhost already answers on, and which hostname the
//! fragment is looked up by.

use crate::doc::Doc;

pub(crate) mod map;
mod rules;

#[cfg(test)]
mod tests;

use rules::{assert_port, assert_unused, normalize};

/// The row that owns the primary vhost; the map asks it which hostname the contest site answers on.
const PRIMARY: &str = TABLE[0].label;

/// `label|domain_var|path_var|port_var|primary_path_var` — the columns of the table that decide
/// placement. The upstream column is not here: no published artifact names an upstream.
const TABLE: [Row; 5] = [
    Row::new(
        "primary",
        "DOMAIN_NAME",
        "CONTEST_ROUTE_PATH",
        "CONTEST_LISTEN_PORT",
        "",
    ),
    Row::new(
        "admin",
        "ADMIN_DOMAIN",
        "ADMIN_ROUTE_PATH",
        "ADMIN_NEXT_LISTEN_PORT",
        "ADMIN_PRIMARY_ROUTE_PATH",
    ),
    Row::new("oj", "OJ_DOMAIN", "OJ_ROUTE_PATH", "OJ_BACKEND_PORT", ""),
    Row::new(
        "ranking",
        "RANKING_DOMAIN",
        "RANKING_ROUTE_PATH",
        "RANKING_LISTEN_PORT",
        "RANKING_ROUTE_PATH",
    ),
    Row::new(
        "admin_classic",
        "ADMIN_DOMAIN",
        "ADMIN_CLASSIC_ROUTE_PATH",
        "ADMIN_LISTEN_PORT",
        "PRIMARY_CLASSIC_ROUTE_PATH",
    ),
];

struct Row {
    label: &'static str,
    domain_var: &'static str,
    path_var: &'static str,
    port_var: &'static str,
    primary_path_var: &'static str,
}

impl Row {
    const fn new(
        label: &'static str,
        domain_var: &'static str,
        path_var: &'static str,
        port_var: &'static str,
        primary_path_var: &'static str,
    ) -> Row {
        Row {
            label,
            domain_var,
            path_var,
            port_var,
            primary_path_var,
        }
    }
}

struct Variable {
    name: &'static str,
    section: Option<&'static str>,
    default: &'static str,
}

impl Variable {
    const fn new(name: &'static str, section: &'static str, default: &'static str) -> Variable {
        Variable {
            name,
            section: Some(section),
            default,
        }
    }
}

const VARIABLES: [Variable; 11] = [
    Variable::new("CONTEST_ROUTE_PATH", "admin", "/"),
    Variable::new("ADMIN_ROUTE_PATH", "admin", "/admin"),
    Variable::new("ADMIN_CLASSIC_ROUTE_PATH", "admin", "/classic"),
    Variable::new("PRIMARY_CLASSIC_ROUTE_PATH", "admin", ""),
    Variable::new("RANKING_ROUTE_PATH", "admin", "/ranking"),
    Variable::new("OJ_ROUTE_PATH", "admin", ""),
    Variable::new("CONTEST_LISTEN_PORT", "contest", "8888"),
    Variable::new("ADMIN_LISTEN_PORT", "admin", "8889"),
    Variable::new("RANKING_LISTEN_PORT", "admin", "8890"),
    Variable::new("OJ_BACKEND_PORT", "contest", "9000"),
    // config.toml carries this key, but the reference never mirrors it, so only the environment and
    // then this default reach the route that dials it.
    Variable {
        name: "ADMIN_NEXT_LISTEN_PORT",
        section: None,
        default: "3000",
    },
];

pub(super) struct Vars<'a> {
    doc: &'a Doc,
    lookup: &'a dyn Fn(&str) -> Option<String>,
}

impl<'a> Vars<'a> {
    pub(super) fn new(doc: &'a Doc, lookup: &'a dyn Fn(&str) -> Option<String>) -> Vars<'a> {
        Vars { doc, lookup }
    }

    /// An exported value, empty read as absent: the reference spells every one of these `${V:-…}`,
    /// where empty takes the next step of the chain.
    fn env(&self, name: &str) -> Option<String> {
        (self.lookup)(name).filter(|value| !value.is_empty())
    }

    fn doc(&self, section: &str, name: &str) -> Option<String> {
        self.doc
            .get(section, name)
            .filter(|value| !value.is_empty())
            .map(str::to_string)
    }

    /// `toml_value_or`: a key the file carries wins even when its value is empty, and only a key the
    /// file lacks falls through to the environment and then the default.
    fn value(&self, name: &str) -> String {
        let variable = VARIABLES.iter().find(|variable| variable.name == name);
        if let Some(value) = variable.and_then(|variable| {
            variable
                .section
                .and_then(|section| self.doc.get(section, name))
        }) {
            return value.to_string();
        }
        self.env(name)
            .or_else(|| variable.map(|variable| variable.default.to_string()))
            .unwrap_or_default()
    }
}

pub(super) struct Placed {
    pub(super) label: &'static str,
    pub(super) domain_var: &'static str,
    pub(super) path_var: &'static str,
    pub(super) primary_path_var: &'static str,
    pub(super) domain: String,
    pub(super) path: String,
    pub(super) mirror: String,
    pub(super) owner: bool,
}

#[derive(Default)]
struct Collected {
    paths: Vec<String>,
    mirrors: Vec<String>,
    domains: Vec<&'static str>,
}

pub(super) fn placement(vars: &Vars) -> Result<Vec<Placed>, String> {
    let admin_mirror = admin_primary_path(vars)?;
    let mut collected = Collected::default();
    let mut placed = Vec::with_capacity(TABLE.len());
    for row in &TABLE {
        placed.push(place(row, vars, &admin_mirror, &mut collected)?);
    }
    Ok(placed)
}

fn place(
    row: &Row,
    vars: &Vars,
    admin_mirror: &str,
    collected: &mut Collected,
) -> Result<Placed, String> {
    let domain = domain_value(vars, row.domain_var);
    // A service nobody configured is a route that is off, so only a configured one must dial a port
    // nginx could accept.
    if !domain.is_empty() {
        assert_port(row, &vars.value(row.port_var))?;
    }
    let path = normalize(row.path_var, &vars.value(row.path_var))?;
    assert_unused(&path, row.path_var, &collected.paths)?;
    collected.paths.push(path.clone());
    let mirror = place_mirror(row, vars, admin_mirror, &mut collected.mirrors)?;
    let owner = !collected.domains.contains(&row.domain_var);
    if owner {
        collected.domains.push(row.domain_var);
    }
    Ok(Placed {
        label: row.label,
        domain_var: row.domain_var,
        path_var: row.path_var,
        primary_path_var: row.primary_path_var,
        domain,
        path,
        mirror,
        owner,
    })
}

/// The admin row's sixth column is not a config key: it is the `ADMIN_PRIMARY_ROUTE_ENABLED` lever,
/// which is why its value is resolved before the table is walked.
fn mirror_value(row: &Row, vars: &Vars, admin_mirror: &str) -> Result<String, String> {
    if row.primary_path_var.is_empty() {
        return Ok(String::new());
    }
    if row.label == "admin" {
        return Ok(admin_mirror.to_string());
    }
    normalize(row.primary_path_var, &vars.value(row.primary_path_var))
}

/// The row's own path on the primary vhost, refused when it would claim the primary root: that root
/// belongs to the row that owns the vhost, whatever a later row names.
fn place_mirror(
    row: &Row,
    vars: &Vars,
    admin_mirror: &str,
    mirrors: &mut Vec<String>,
) -> Result<String, String> {
    let mirror = mirror_value(row, vars, admin_mirror)?;
    if mirror.is_empty() {
        return Ok(mirror);
    }
    if mirror == "/" {
        return Err(format!(
            "{}=/ would claim the primary vhost's root, which the {PRIMARY} route owns",
            row.primary_path_var
        ));
    }
    assert_unused(&mirror, row.primary_path_var, mirrors)?;
    mirrors.push(mirror.clone());
    Ok(mirror)
}

/// `resolve_vhost_domain`: the primary FQDN falls back to the base domain, and that to `cms.local`.
/// Every other vhost has no fallback, so an unset key is a vhost that is off.
fn domain_value(vars: &Vars, domain_var: &str) -> String {
    let chain = match domain_var {
        "DOMAIN_NAME" => [
            vars.env("DOMAIN_NAME"),
            vars.doc("admin", "DOMAIN_NAME"),
            vars.doc("core", "CMS_DOMAIN"),
        ],
        "ADMIN_DOMAIN" => [
            vars.env("ADMIN_DOMAIN"),
            vars.doc("admin", "ADMIN_DOMAIN"),
            None,
        ],
        "OJ_DOMAIN" => [
            vars.env("OJ_DOMAIN"),
            vars.doc("contest", "OJ_DOMAIN"),
            None,
        ],
        "RANKING_DOMAIN" => [
            vars.env("RANKING_DOMAIN"),
            vars.doc("admin", "RANKING_DOMAIN"),
            None,
        ],
        _ => [None, None, None],
    };
    chain.into_iter().flatten().next().unwrap_or_else(|| {
        if domain_var == "DOMAIN_NAME" {
            "cms.local".to_string()
        } else {
            String::new()
        }
    })
}

fn admin_primary_path(vars: &Vars) -> Result<String, String> {
    let enabled = vars
        .env("ADMIN_PRIMARY_ROUTE_ENABLED")
        .unwrap_or_else(|| "0".to_string());
    match enabled.as_str() {
        "0" => Ok(String::new()),
        "1" => Ok(vars.value("ADMIN_ROUTE_PATH")),
        other => Err(format!(
            "ADMIN_PRIMARY_ROUTE_ENABLED='{other}' must be 0 or 1 — 0 keeps the admin panel off the contest vhost, 1 restores the mirror"
        )),
    }
}

/// The published vhost map for a tree whose front config sits at `root/config/grader.nginx.conf`.
/// The route table reads `ADMIN_PRIMARY_ROUTE_ENABLED` from the environment, the way the shell's
/// `__domain_routes.sh` did, so the panel-mirror lever still reaches the map.
pub fn vhost_lines(root: &std::path::Path, doc: &Doc) -> Result<String, String> {
    let mut lines = map::published(doc, &|name| std::env::var(name).ok())?;
    if let Ok(text) = std::fs::read_to_string(root.join("config/grader.nginx.conf")) {
        lines.extend(map::claimed_hostnames(&text));
    }
    Ok(lines.join("\n"))
}
