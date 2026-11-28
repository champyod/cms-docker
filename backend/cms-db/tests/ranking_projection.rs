//! Unit parity for the pure ranking-projection mapping.
//!
//! The oracle is `src/cms/service/ranking_projection.py` and its 276-line unit
//! test on the reconcile line. No server is needed: every assertion here reads
//! the mapping a writer will bind, before any SQL reaches PostgreSQL.

use cms_db::{project_row, ProjectionRow, RankingResource, Value};
use sqlx::types::JsonValue;
use std::collections::BTreeMap;

fn json(text: &str) -> JsonValue {
    text.parse().expect("a valid JSON fixture")
}

fn at<'a>(row: &'a ProjectionRow, resource: RankingResource, column: &str) -> &'a Value {
    let index = resource
        .columns()
        .iter()
        .position(|name| *name == column)
        .expect("a declared column");
    &row.values()[index]
}

fn task() -> JsonValue {
    json(
        r#"{"name":"Task","short_name":"T0","contest":"c0","contest_id":7,
        "max_score":100.0,"score_precision":2,"extra_headers":["School"],
        "order":7,"score_mode":"max"}"#,
    )
}

#[test]
fn every_resource_names_a_table_and_a_column_list() {
    assert_eq!(RankingResource::ALL.len(), 7);
    for resource in RankingResource::ALL {
        assert!(!resource.table().is_empty());
        assert_eq!(resource.columns()[0], "key");
        assert!(!resource.required().is_empty());
        assert!(resource.columns().len() > 1);
    }
}

#[test]
fn the_closed_enum_has_exactly_the_seven_production_resources() {
    let names: Vec<&str> = RankingResource::ALL
        .iter()
        .map(|item| item.as_str())
        .collect();
    assert_eq!(
        names,
        vec![
            "contests",
            "tasks",
            "teams",
            "users",
            "submissions",
            "subchanges",
            "hidden"
        ]
    );
    for resource in RankingResource::ALL {
        match resource {
            RankingResource::Contests
            | RankingResource::Tasks
            | RankingResource::Teams
            | RankingResource::Users
            | RankingResource::Submissions
            | RankingResource::Subchanges
            | RankingResource::Hidden => {}
        }
    }
}

#[test]
fn the_task_order_field_lands_in_display_order() {
    let row = project_row(RankingResource::Tasks, "t0", &task()).expect("a complete task");
    assert_eq!(
        at(&row, RankingResource::Tasks, "display_order"),
        &Value::Int(Some(7))
    );
    assert!(!RankingResource::Tasks.columns().contains(&"order"));
    assert_eq!(
        at(&row, RankingResource::Tasks, "key").clone(),
        Value::Text(Some("t0".into()))
    );
}

#[test]
fn a_task_row_carries_the_contest_id_beside_the_contest_name() {
    let row = project_row(RankingResource::Tasks, "t0", &task()).expect("a complete task");
    assert_eq!(
        at(&row, RankingResource::Tasks, "contest"),
        &Value::Text(Some("c0".into()))
    );
    assert_eq!(
        at(&row, RankingResource::Tasks, "contest_id"),
        &Value::Int(Some(7))
    );
}

#[test]
fn a_task_payload_without_the_contest_id_is_refused() {
    let payload = json(
        r#"{"name":"Task","short_name":"T0","contest":"c0",
        "max_score":1.0,"score_precision":0,"extra_headers":[],"order":0,
        "score_mode":"max"}"#,
    );
    let error = project_row(RankingResource::Tasks, "t0", &payload).expect_err("a refusal");
    assert!(error.to_string().contains("contest_id"), "{error}");
}

#[test]
fn json_columns_are_serialised_for_the_cast() {
    let row = project_row(RankingResource::Tasks, "t0", &task()).expect("a complete task");
    let Value::Json(Some(value)) = at(&row, RankingResource::Tasks, "extra_headers") else {
        panic!("extra_headers must be a bound jsonb value");
    };
    assert_eq!(value.to_string(), r#"["School"]"#);
}

#[test]
fn an_optional_field_absent_from_the_payload_is_null() {
    let payload = json(r#"{"submission":"s0","time":1700000000}"#);
    let row = project_row(RankingResource::Subchanges, "sc0", &payload).expect("a subchange");
    assert_eq!(
        at(&row, RankingResource::Subchanges, "score"),
        &Value::Float(None)
    );
    assert_eq!(
        at(&row, RankingResource::Subchanges, "token"),
        &Value::Bool(None)
    );
    assert_eq!(
        at(&row, RankingResource::Subchanges, "extra"),
        &Value::Json(None)
    );
}

#[test]
fn an_absent_team_is_null() {
    let payload = json(r#"{"f_name":"Ada","l_name":"Lovelace"}"#);
    let row = project_row(RankingResource::Users, "u0", &payload).expect("a user");
    assert_eq!(at(&row, RankingResource::Users, "team"), &Value::Text(None));
}

#[test]
fn a_payload_missing_a_required_field_is_refused() {
    let error = project_row(RankingResource::Users, "u0", &json(r#"{"f_name":"Ada"}"#))
        .expect_err("a refusal");
    assert!(error.to_string().contains("l_name"), "{error}");
}

#[test]
fn the_contest_row_carries_the_contest_id() {
    let payload = json(
        r#"{"name":"the contest","begin":0,"end":1,
        "score_precision":0,"contest_id":7}"#,
    );
    let row = project_row(RankingResource::Contests, "c1", &payload).expect("a contest");
    assert_eq!(
        at(&row, RankingResource::Contests, "contest_id"),
        &Value::Int(Some(7))
    );
    assert_eq!(
        at(&row, RankingResource::Contests, "key").clone(),
        Value::Text(Some("c1".into()))
    );
}

#[test]
fn a_contest_payload_without_the_id_is_refused() {
    let payload = json(r#"{"name":"the contest","begin":0,"end":1,"score_precision":0}"#);
    let error = project_row(RankingResource::Contests, "c1", &payload).expect_err("a refusal");
    assert!(error.to_string().contains("contest_id"), "{error}");
}

#[test]
fn a_hidden_row_names_a_key_and_the_contest_it_is_hidden_in() {
    let row = project_row(RankingResource::Hidden, "u0", &json(r#"{"contest_id":7}"#))
        .expect("a tombstone");
    assert_eq!(
        row.values(),
        &[Value::Text(Some("u0".into())), Value::Int(Some(7))]
    );
    let error = project_row(RankingResource::Hidden, "u0", &json("{}")).expect_err("a refusal");
    assert!(error.to_string().contains("contest_id"), "{error}");
}

#[test]
fn rows_are_produced_in_a_stable_order() {
    let mut payloads: BTreeMap<String, JsonValue> = BTreeMap::new();
    payloads.insert("b".into(), json(r#"{"name":"B"}"#));
    payloads.insert("a".into(), json(r#"{"name":"A"}"#));
    let keys: Vec<String> = payloads
        .keys()
        .map(|key| {
            let row = project_row(RankingResource::Teams, key, &payloads[key]).expect("a team");
            match at(&row, RankingResource::Teams, "key") {
                Value::Text(Some(value)) => value.clone(),
                _ => panic!("a key is text"),
            }
        })
        .collect();
    assert_eq!(keys, vec!["a", "b"]);
}
