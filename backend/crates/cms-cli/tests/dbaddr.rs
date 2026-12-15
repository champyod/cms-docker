//! `dbaddr::resolve` through the crate's public API: which source wins, what counts as missing,
//! and that every byte of a present value reaches the URL.

use cms_cli::dbaddr::{AddressError, resolve};

const LOOPBACK: &str = "postgresql://cmsuser:secret@127.0.0.1:5432/cmsdb?sslmode=disable";

fn lookup<'a>(pairs: &'a [(&'a str, &'a str)]) -> impl Fn(&str) -> Option<String> + 'a {
    move |name| {
        pairs
            .iter()
            .find(|(key, _)| *key == name)
            .map(|(_, value)| (*value).to_owned())
    }
}

fn url(pairs: &[(&str, &str)]) -> String {
    resolve(&lookup(pairs)).unwrap()
}

fn failure(pairs: &[(&str, &str)]) -> AddressError {
    resolve(&lookup(pairs)).unwrap_err()
}

#[test]
fn database_url_alone_wins_unchanged() {
    let env = [(
        "DATABASE_URL",
        "postgresql://someone:pw@db.example:6543/custom?sslmode=require",
    )];
    assert_eq!(
        url(&env),
        "postgresql://someone:pw@db.example:6543/custom?sslmode=require"
    );
}

#[test]
fn both_present_database_url_wins() {
    let env = [
        ("DATABASE_URL", "postgresql://wins@host:6000/other"),
        ("POSTGRES_USER", "alice"),
        ("POSTGRES_PASSWORD", "secret"),
        ("POSTGRES_DB", "cmsdb"),
    ];
    assert_eq!(url(&env), "postgresql://wins@host:6000/other");
}

#[test]
fn an_empty_database_url_falls_through_to_postgres() {
    let env = [("DATABASE_URL", ""), ("POSTGRES_PASSWORD", "secret")];
    assert_eq!(url(&env), LOOPBACK);
}

#[test]
fn a_database_url_of_only_spaces_is_present_and_wins_unchanged() {
    let env = [("DATABASE_URL", "   "), ("POSTGRES_PASSWORD", "secret")];
    assert_eq!(url(&env), "   ");
}

#[test]
fn explicit_postgres_values_build_the_loopback_url() {
    let env = [
        ("POSTGRES_USER", "alice"),
        ("POSTGRES_PASSWORD", "secret"),
        ("POSTGRES_DB", "cmsdb_evaluate"),
    ];
    assert_eq!(
        url(&env),
        "postgresql://alice:secret@127.0.0.1:5432/cmsdb_evaluate?sslmode=disable"
    );
}

#[test]
fn an_absent_user_and_database_take_their_defaults() {
    let env = [("POSTGRES_PASSWORD", "secret")];
    assert_eq!(url(&env), LOOPBACK);
}

#[test]
fn an_empty_user_and_database_take_their_defaults() {
    let env = [
        ("POSTGRES_USER", ""),
        ("POSTGRES_PASSWORD", "secret"),
        ("POSTGRES_DB", ""),
    ];
    assert_eq!(url(&env), LOOPBACK);
}

#[test]
fn a_missing_password_names_postgres_password_as_not_set_or_empty() {
    let env = [("POSTGRES_USER", "alice")];
    let error = failure(&env);
    assert_eq!(error, AddressError::Missing("POSTGRES_PASSWORD"));
    assert_eq!(
        error.to_string(),
        "POSTGRES_PASSWORD is not set or empty: the database address cannot be resolved"
    );
}

#[test]
fn an_empty_password_names_postgres_password_as_not_set_or_empty() {
    let error = failure(&[("POSTGRES_PASSWORD", "")]);
    assert_eq!(error, AddressError::Missing("POSTGRES_PASSWORD"));
    assert_eq!(
        error.to_string(),
        "POSTGRES_PASSWORD is not set or empty: the database address cannot be resolved"
    );
}

#[test]
fn a_password_of_only_spaces_is_present_and_percent_encoded() {
    let env = [("POSTGRES_PASSWORD", " ")];
    assert_eq!(
        url(&env),
        "postgresql://cmsuser:%20@127.0.0.1:5432/cmsdb?sslmode=disable"
    );
}

#[test]
fn a_password_with_leading_and_trailing_spaces_keeps_them() {
    let env = [("POSTGRES_PASSWORD", " pass ")];
    assert_eq!(
        url(&env),
        "postgresql://cmsuser:%20pass%20@127.0.0.1:5432/cmsdb?sslmode=disable"
    );
}

#[test]
fn a_user_and_database_with_leading_and_trailing_spaces_keep_them() {
    let env = [
        ("POSTGRES_USER", " alice "),
        ("POSTGRES_PASSWORD", "secret"),
        ("POSTGRES_DB", " cmsdb "),
    ];
    assert_eq!(
        url(&env),
        "postgresql://%20alice%20:secret@127.0.0.1:5432/%20cmsdb%20?sslmode=disable"
    );
}

#[test]
fn a_custom_published_port_is_honoured() {
    let env = [
        ("POSTGRES_PASSWORD", "secret"),
        ("POSTGRES_PORT_EXTERNAL", "55432"),
    ];
    assert_eq!(
        url(&env),
        "postgresql://cmsuser:secret@127.0.0.1:55432/cmsdb?sslmode=disable"
    );
}

#[test]
fn an_empty_published_port_takes_the_default_port() {
    let env = [("POSTGRES_PASSWORD", "secret"), ("POSTGRES_PORT_EXTERNAL", "")];
    assert_eq!(url(&env), LOOPBACK);
}

#[test]
fn a_non_numeric_port_is_rejected() {
    let env = [
        ("POSTGRES_PASSWORD", "secret"),
        ("POSTGRES_PORT_EXTERNAL", "not-a-port"),
    ];
    assert_eq!(
        failure(&env),
        AddressError::InvalidPort("not-a-port".to_owned())
    );
}

#[test]
fn port_zero_is_rejected() {
    let env = [("POSTGRES_PASSWORD", "secret"), ("POSTGRES_PORT_EXTERNAL", "0")];
    assert_eq!(failure(&env), AddressError::InvalidPort("0".to_owned()));
}

#[test]
fn a_port_above_65535_is_rejected() {
    let env = [
        ("POSTGRES_PASSWORD", "secret"),
        ("POSTGRES_PORT_EXTERNAL", "65536"),
    ];
    assert_eq!(failure(&env), AddressError::InvalidPort("65536".to_owned()));
}

#[test]
fn passwords_with_special_characters_are_percent_encoded() {
    let env = [("POSTGRES_PASSWORD", "p@ss:w/ord %")];
    assert_eq!(
        url(&env),
        "postgresql://cmsuser:p%40ss%3Aw%2Ford%20%25@127.0.0.1:5432/cmsdb?sslmode=disable"
    );
}

#[test]
fn user_and_database_names_are_percent_encoded() {
    let env = [
        ("POSTGRES_USER", "a@b/c"),
        ("POSTGRES_PASSWORD", "secret"),
        ("POSTGRES_DB", "cms db%1"),
    ];
    assert_eq!(
        url(&env),
        "postgresql://a%40b%2Fc:secret@127.0.0.1:5432/cms%20db%251?sslmode=disable"
    );
}

#[test]
fn unreserved_characters_pass_through_unchanged() {
    let env = [
        ("POSTGRES_USER", "Alice-1.0_~"),
        ("POSTGRES_PASSWORD", "pw-1.0_~Z"),
        ("POSTGRES_DB", "cms_db-1.0~"),
    ];
    assert_eq!(
        url(&env),
        "postgresql://Alice-1.0_~:pw-1.0_~Z@127.0.0.1:5432/cms_db-1.0~?sslmode=disable"
    );
}
