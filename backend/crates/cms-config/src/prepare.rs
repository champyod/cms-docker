//! The values the writer derives before it renders: the active database profile, the two domain
//! fallbacks, and the proxy body cap that must stay above the panel's own upload cap.

use crate::doc::Doc;

/// The module the panel's upload limits live in; the reference's refusal names it by absolute path.
const LIMITS: &str = "admin-panel/src/lib/testcase-limits.ts";

pub fn prepare(doc: &mut Doc, panel_limits: &str) -> Result<(), String> {
    resolve_active_db_profile(doc)?;
    validate_proxy_mode(doc)?;
    let cms_domain = doc
        .get("core", "CMS_DOMAIN")
        .unwrap_or("cms.local")
        .to_string();
    for (section, key) in [("contest", "CONTEST_DOMAIN"), ("admin", "DOMAIN_NAME")] {
        let current = doc.get(section, key).unwrap_or("").to_string();
        let resolved = if current.is_empty() {
            cms_domain.clone()
        } else {
            current
        };
        doc.set(section, key, &resolved);
    }
    derive_proxy_body_size(doc, panel_limits)
}

fn validate_proxy_mode(doc: &Doc) -> Result<(), String> {
    let mode = doc.get("infra", "PROXY_MODE").unwrap_or("caddy");
    match mode {
        "caddy" | "external" => Ok(()),
        other => Err(format!(
            "PROXY_MODE='{other}' is not caddy or external; use caddy for the default edge or external for an operator-owned proxy"
        )),
    }
}

/// `[core] ACTIVE_DATABASE` names a `[db_<name>]` profile whose `POSTGRES_*` values replace the
/// ones in `[core]`, so the two copies cannot disagree after a profile switch.
fn resolve_active_db_profile(doc: &mut Doc) -> Result<(), String> {
    let name = doc
        .get("core", "ACTIVE_DATABASE")
        .unwrap_or("default")
        .to_string();
    let profile = format!("db_{name}");
    let values: Vec<(String, String)> = doc
        .keys_of(&profile)
        .filter(|key| key.name.starts_with("POSTGRES_"))
        .map(|key| (key.name.clone(), key.value.clone()))
        .collect();
    if values.is_empty() {
        return Err(format!(
            "ACTIVE_DATABASE is \"{name}\" but config.toml has no [{profile}] section with POSTGRES_* keys; add [{profile}] or fix core.ACTIVE_DATABASE."
        ));
    }
    for (key, value) in values {
        doc.set_or_append("core", &key, &value);
    }
    Ok(())
}

fn derive_proxy_body_size(doc: &mut Doc, panel_limits: &str) -> Result<(), String> {
    let raw_cap = doc
        .get("admin", "MAX_TESTCASE_UPLOAD_BYTES")
        .unwrap_or("")
        .to_string();
    let cap = match raw_cap.parse::<u64>() {
        Ok(value) if value > 0 => value,
        _ => panel_constant(panel_limits, "DEFAULT_UPLOAD_BYTES").ok_or_else(|| {
            format!(
                "MAX_TESTCASE_UPLOAD_BYTES='{raw_cap}' is not a byte count and {LIMITS} names no default — the proxy body cap is derived from the panel's upload cap"
            )
        })?,
    };
    let overhead = panel_constant(panel_limits, "MULTIPART_OVERHEAD_BYTES").ok_or_else(|| {
        format!("MULTIPART_OVERHEAD_BYTES could not be read from {LIMITS} — the proxy body cap is derived from the panel's upload boundary")
    })?;
    let floor_bytes = cap + overhead + 1;
    let floor_size = format!("{}M", floor_bytes.div_ceil(1_048_576));
    let configured = doc
        .get("infra", "PROXY_MAX_BODY_SIZE")
        .unwrap_or("")
        .to_string();
    if configured.is_empty() {
        doc.set("infra", "PROXY_MAX_BODY_SIZE", &floor_size);
        crate::log::info(&format!(
            "proxy body cap {floor_size} derived from the panel's {cap}-byte upload cap"
        ));
        return Ok(());
    }
    let bytes = nginx_size_bytes(&configured).ok_or_else(|| {
        format!("PROXY_MAX_BODY_SIZE='{configured}' is not a size nginx understands (K/M/G suffix or bare bytes)")
    })?;
    if bytes < floor_bytes {
        return Err(format!(
            "PROXY_MAX_BODY_SIZE='{configured}' is below {floor_size}, the floor the panel's {cap}-byte upload cap needs: an upload between the two is refused by nginx with no explanation from the panel. Raise it to {floor_size} or more."
        ));
    }
    crate::log::info(&format!(
        "proxy body cap {configured} keeps the panel's {cap}-byte upload cap below the refusal"
    ));
    Ok(())
}

/// The panel's own integer constants are written as `50 * 1024 * 1024`, so the factors are
/// multiplied rather than concatenated.
fn panel_constant(source: &str, name: &str) -> Option<u64> {
    let prefix = format!("const {name} = ");
    let line = source.lines().find(|line| {
        let trimmed = line.trim();
        let body = trimmed.strip_prefix("export ").unwrap_or(trimmed);
        body.starts_with(&prefix)
    })?;
    let expr: String = line
        .split_once('=')?
        .1
        .split(';')
        .next()?
        .chars()
        .filter(|c| !c.is_whitespace())
        .collect();
    if expr.is_empty() || !expr.chars().all(|c| c.is_ascii_digit() || c == '*') {
        return None;
    }
    expr.split('*').try_fold(1u64, |product, factor| {
        product.checked_mul(factor.parse::<u64>().ok()?)
    })
}

fn nginx_size_bytes(raw: &str) -> Option<u64> {
    let size: String = raw
        .chars()
        .filter(|c| !c.is_whitespace())
        .collect::<String>()
        .to_uppercase();
    let digits: String = size.chars().take_while(|c| c.is_ascii_digit()).collect();
    let unit = &size[digits.len()..];
    let number: u64 = digits.parse().ok()?;
    let multiplier = match unit {
        "" => 1,
        "K" => 1024,
        "M" => 1024 * 1024,
        "G" => 1024 * 1024 * 1024,
        _ => return None,
    };
    number.checked_mul(multiplier)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_panel_default_is_multiplied_not_concatenated() {
        assert_eq!(
            panel_constant(
                "const DEFAULT_UPLOAD_BYTES = 50 * 1024 * 1024;\n",
                "DEFAULT_UPLOAD_BYTES"
            ),
            Some(52_428_800)
        );
    }

    #[test]
    fn an_exported_constant_is_found() {
        assert_eq!(
            panel_constant(
                "export const MULTIPART_OVERHEAD_BYTES = 1024 * 1024;\n",
                "MULTIPART_OVERHEAD_BYTES"
            ),
            Some(1_048_576)
        );
    }

    #[test]
    fn nginx_sizes_read_the_way_nginx_reads_them() {
        assert_eq!(nginx_size_bytes("100M"), Some(104_857_600));
        assert_eq!(nginx_size_bytes("512k"), Some(524_288));
        assert_eq!(nginx_size_bytes("2048"), Some(2048));
        assert_eq!(nginx_size_bytes("big"), None);
    }

    #[test]
    fn the_profile_replaces_the_core_copy() {
        let mut doc = Doc::parse(
            "[core]\nACTIVE_DATABASE = \"ev\"\nPOSTGRES_DB = \"cmsdb\"\n[db_ev]\nPOSTGRES_DB = \"cmsdb_ev\"\n",
        );
        resolve_active_db_profile(&mut doc).unwrap();
        assert_eq!(doc.get("core", "POSTGRES_DB"), Some("cmsdb_ev"));
    }

    #[test]
    fn a_missing_profile_is_named_in_the_error() {
        let mut doc = Doc::parse("[core]\nACTIVE_DATABASE = \"nope\"\n");
        let err = resolve_active_db_profile(&mut doc).unwrap_err();
        assert!(err.contains("no [db_nope] section with POSTGRES_* keys"));
    }

    #[test]
    fn an_empty_proxy_cap_is_derived_from_the_panel_cap() {
        let limits = "const DEFAULT_UPLOAD_BYTES = 50 * 1024 * 1024;\nexport const MULTIPART_OVERHEAD_BYTES = 1024 * 1024;\n";
        let mut doc = Doc::parse(
            "[admin]\nMAX_TESTCASE_UPLOAD_BYTES = \"\"\n[infra]\nPROXY_MAX_BODY_SIZE = \"\"\n",
        );
        derive_proxy_body_size(&mut doc, limits).unwrap();
        assert_eq!(doc.get("infra", "PROXY_MAX_BODY_SIZE"), Some("52M"));
    }
}
