//! The placement rule the map publishes: the first row to name a domain owns that vhost root, a
//! later row naming the same domain is a sub-route of it, and a vhost no row names is absent.

use super::map::published;
use crate::doc::Doc;

fn no_env(_name: &str) -> Option<String> {
    None
}

fn map(doc: &Doc) -> Vec<String> {
    published(doc, &no_env).unwrap()
}

fn line<'a>(lines: &'a [String], label: &str) -> &'a str {
    let prefix = format!("{label}|");
    lines
        .iter()
        .find(|line| line.starts_with(&prefix))
        .map(String::as_str)
        .unwrap_or_else(|| panic!("no {label} line in {lines:?}"))
}

/// `[admin] ADMIN_ROUTE_PATH` and `[admin] ADMIN_CLASSIC_ROUTE_PATH` share `ADMIN_DOMAIN`.
const SHARED_DOMAIN: &str =
    "[core]\nCMS_DOMAIN = \"cms.local\"\n[admin]\nADMIN_DOMAIN = \"a.test\"\n";

#[test]
fn the_first_row_to_name_a_domain_owns_that_vhost_root() {
    let lines = map(&Doc::parse(SHARED_DOMAIN));
    assert_eq!(
        line(&lines, "admin"),
        "admin|a.test|/ /classic|/=ADMIN_ROUTE_PATH /classic=ADMIN_CLASSIC_ROUTE_PATH"
    );
}

#[test]
fn a_later_row_naming_the_same_domain_is_a_sub_route_and_owns_nothing() {
    let lines = map(&Doc::parse(SHARED_DOMAIN));
    assert!(
        lines.iter().all(|line| !line.starts_with("admin_classic|")),
        "{lines:?}"
    );
}

#[test]
fn a_vhost_no_row_names_is_absent_from_the_map() {
    let lines = map(&Doc::parse(SHARED_DOMAIN));
    assert!(
        lines.iter().all(|line| !line.starts_with("oj|")),
        "{lines:?}"
    );
    assert_eq!(lines.len(), 2);
}

#[test]
fn the_primary_vhost_restates_its_mirrors_and_the_template_literals() {
    let doc = Doc::parse(
        "[core]\nCMS_DOMAIN = \"cms.local\"\n[admin]\nADMIN_DOMAIN = \"admin.cms.local\"\nRANKING_DOMAIN = \"ranking.cms.local\"\n",
    );
    assert_eq!(
        map(&doc),
        [
            "primary|cms.local|/ /ranking /login /ws|/=CONTEST_ROUTE_PATH /ranking=RANKING_ROUTE_PATH /login=- /ws=-",
            "admin|admin.cms.local|/ /classic|/=ADMIN_ROUTE_PATH /classic=ADMIN_CLASSIC_ROUTE_PATH",
            "ranking|ranking.cms.local|/|/=RANKING_ROUTE_PATH",
        ]
    );
}

#[test]
fn an_empty_value_the_file_carries_does_not_fall_through_to_the_environment() {
    let doc = Doc::parse(
        "[core]\nCMS_DOMAIN = \"cms.local\"\n[admin]\nRANKING_DOMAIN = \"r.test\"\nRANKING_ROUTE_PATH = \"\"\n",
    );
    let lines = published(&doc, &|name: &str| {
        (name == "RANKING_ROUTE_PATH").then(|| "/env".to_string())
    })
    .unwrap();
    assert_eq!(
        lines,
        [
            "primary|cms.local|/ /login /ws|/=CONTEST_ROUTE_PATH /login=- /ws=-",
            "ranking|r.test|/|/=RANKING_ROUTE_PATH"
        ]
    );
}

#[test]
fn a_key_the_file_lacks_takes_the_environment_value_before_the_default() {
    let doc = Doc::parse(SHARED_DOMAIN);
    let lines = published(&doc, &|name: &str| {
        (name == "ADMIN_CLASSIC_ROUTE_PATH").then(|| "/legacy".to_string())
    })
    .unwrap();
    assert!(
        line(&lines, "admin").contains(" /legacy=ADMIN_CLASSIC_ROUTE_PATH"),
        "{lines:?}"
    );
}

#[test]
fn a_configured_route_whose_port_is_not_a_number_is_refused_by_name() {
    let doc = Doc::parse(SHARED_DOMAIN);
    let error = published(&doc, &|name: &str| {
        (name == "ADMIN_NEXT_LISTEN_PORT").then(|| "abc".to_string())
    })
    .unwrap_err();
    assert!(error.starts_with("ADMIN_NEXT_LISTEN_PORT='abc'"), "{error}");
}
