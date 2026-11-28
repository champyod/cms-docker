//! The one run of the scratch-URL guard tests.
//!
//! The guard lives in `support/scratch.rs` and is shared by every live fixture;
//! these refusals are proved here once rather than once per live target.

#[path = "support/scratch.rs"]
mod scratch;

use scratch::{validated_url, PRECONDITION, URL_ENV};
use std::env::VarError;

#[test]
fn only_the_named_test_variable_is_consulted() {
    assert_eq!(URL_ENV, "CMS_DB_TEST_URL");
}

#[test]
fn a_scratch_name_is_accepted_and_the_host_is_ignored() {
    let url = "postgres://user:***@db.example.invalid:15433/cmsdb_test_02";
    assert_eq!(
        validated_url(Ok(url.to_owned()))
            .expect("a scratch target")
            .1,
        "cmsdb_test_02"
    );
}

#[test]
fn a_production_name_is_refused_before_connecting() {
    let url = "postgres://user:***@db.example.invalid:15433/cmsdb_evaluate";
    let error = validated_url(Ok(url.to_owned())).expect_err("a refusal");
    assert!(error.contains("not scratch"), "{error}");
}

#[test]
fn an_empty_url_is_refused_by_name() {
    assert_eq!(
        validated_url(Ok(String::new())).expect_err("a refusal"),
        PRECONDITION
    );
}

#[test]
fn a_missing_url_has_no_database_url_fallback() {
    assert_eq!(
        validated_url(Err(VarError::NotPresent)).expect_err("a refusal"),
        PRECONDITION
    );
}

#[test]
fn a_malformed_url_is_refused_by_name() {
    let error = validated_url(Ok("not a url".to_owned())).expect_err("a refusal");
    assert!(error.contains("invalid URL"), "{error}");
}
