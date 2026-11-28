//! Unit parity for the static SQL and the snapshot-prune plan.
//!
//! The reserved-word oracle is copied from Postgres' Appendix C, not from the
//! module under test, so a missing quote cannot be proved by the module agreeing
//! with itself. The same independence applies to the expected SQL fragments.

use cms_db::{prune_statement, snapshot_prune, upsert_statement, RankingResource, Scope};
use sqlx::types::JsonValue;
use std::collections::BTreeMap;

const POSTGRES_RESERVED: &str = "all analyse analyze and any array as asc asymmetric both case
cast check collate column constraint create current_catalog current_date current_role current_time
current_timestamp current_user default deferrable desc distinct do else end except false fetch for
foreign from grant group having in initially intersect into lateral leading limit localtime
localtimestamp not null offset on only or order placing primary references returning select
session_user some symmetric table then to trailing true union unique user using variadic when where
window with";

fn is_reserved(column: &str) -> bool {
    POSTGRES_RESERVED
        .split_whitespace()
        .any(|word| word == column.to_ascii_lowercase())
}

fn payloads(entries: &[(&str, &str)]) -> BTreeMap<String, JsonValue> {
    entries
        .iter()
        .map(|(key, text)| ((*key).to_string(), text.parse().expect("a JSON payload")))
        .collect()
}

fn bare_identifiers(statement: &str) -> Vec<String> {
    let chars: Vec<char> = statement.chars().collect();
    let mut result = Vec::new();
    let mut index = 0;
    while index < chars.len() {
        if chars[index] == '"' {
            index += 1;
            while index < chars.len() && chars[index] != '"' {
                index += 1;
            }
            index += 1;
        } else if chars[index] == '$' {
            index += 1;
            while index < chars.len() && chars[index].is_ascii_digit() {
                index += 1;
            }
        } else if chars[index].is_ascii_alphabetic() || chars[index] == '_' {
            let start = index;
            while index < chars.len()
                && (chars[index].is_ascii_alphanumeric() || chars[index] == '_')
            {
                index += 1;
            }
            result.push(chars[start..index].iter().collect());
        } else {
            index += 1;
        }
    }
    result
}

#[test]
fn each_upsert_is_one_static_statement_for_its_own_table() {
    let mut statements = BTreeMap::new();
    for resource in RankingResource::ALL {
        let statement = upsert_statement(resource);
        assert!(statement.starts_with(&format!("INSERT INTO {} (", resource.table())));
        assert!(
            statements.insert(statement, resource).is_none(),
            "duplicate SQL"
        );
    }
    assert_eq!(statements.len(), 7);
}

#[test]
fn the_upsert_casts_json_and_updates_on_conflict() {
    let statement = upsert_statement(RankingResource::Tasks);
    assert!(statement.contains("CAST($8 AS jsonb)"));
    assert!(statement.contains("ON CONFLICT (key) DO UPDATE SET"));
    for index in 0..RankingResource::Tasks.columns().len() {
        assert!(statement.contains(&format!("${}", index + 1)));
    }
    let subchange = upsert_statement(RankingResource::Subchanges);
    assert!(subchange.contains("CAST($6 AS jsonb)"));
}

#[test]
fn the_contest_statement_quotes_the_reserved_identifiers() {
    let statement = upsert_statement(RankingResource::Contests);
    assert!(statement.contains("(key, name, \"begin\", \"end\", score_precision, contest_id)"));
    assert!(statement.contains("\"begin\" = EXCLUDED.\"begin\""));
    assert!(statement.contains("\"end\" = EXCLUDED.\"end\""));
    assert!(statement.contains("$3"));
    assert!(statement.contains("$4"));
}

#[test]
fn the_reserved_word_oracle_matches_the_columns() {
    let mut matched: Vec<&str> = Vec::new();
    for resource in RankingResource::ALL {
        matched.extend(
            resource
                .columns()
                .iter()
                .filter(|column| is_reserved(column))
                .copied(),
        );
    }
    matched.sort_unstable();
    assert_eq!(matched, vec!["end", "user"], "the oracle stopped matching");
}

#[test]
fn every_reserved_column_is_quoted_in_its_statement() {
    for resource in RankingResource::ALL {
        let statement = upsert_statement(resource);
        for column in resource.columns() {
            if is_reserved(column) {
                assert!(
                    statement.contains(&format!("\"{column}\"")),
                    "{resource:?} leaves {column} bare"
                );
            }
        }
    }
}

#[test]
fn no_reserved_column_survives_unquoted() {
    let bare = bare_identifiers(
        &RankingResource::ALL
            .iter()
            .map(|resource| upsert_statement(*resource))
            .collect::<Vec<_>>()
            .join(" "),
    );
    for resource in RankingResource::ALL {
        for column in resource.columns() {
            assert!(
                !bare.iter().any(|token| token == column) || !is_reserved(column),
                "{column} is an unquoted reserved word"
            );
        }
    }
}

#[test]
fn the_hidden_upsert_conflicts_on_the_key_and_the_contest() {
    assert_eq!(
        upsert_statement(RankingResource::Hidden),
        "INSERT INTO ranking_hidden (key, contest_id) VALUES ($1, $2) \
         ON CONFLICT (key, contest_id) DO UPDATE SET updated_at = CURRENT_TIMESTAMP"
    );
}

#[test]
fn no_upsert_assigns_a_conflict_column_and_all_refresh_updated_at() {
    for resource in RankingResource::ALL {
        let statement = upsert_statement(resource);
        assert!(statement.contains("updated_at = CURRENT_TIMESTAMP"));
        for column in resource.conflict_columns() {
            let assignment = format!("{column} = EXCLUDED.{column}");
            assert!(
                !statement.contains(&assignment),
                "{resource:?} self-assigns"
            );
        }
    }
}

#[test]
fn a_full_task_push_prunes_only_its_own_contest() {
    assert_eq!(
        prune_statement(RankingResource::Tasks).expect("a scoped resource"),
        "DELETE FROM ranking_tasks WHERE contest = ANY($1) AND key <> ALL($2)"
    );
}

#[test]
fn a_hidden_push_prunes_only_its_own_contest() {
    assert_eq!(
        prune_statement(RankingResource::Hidden).expect("a scoped resource"),
        "DELETE FROM ranking_hidden WHERE contest_id = ANY($1) AND key <> ALL($2)"
    );
}

#[test]
fn an_incremental_resource_is_never_pruned() {
    let payloads = payloads(&[("s0", r#"{"user":"u0","task":"t0","time":1}"#)]);
    assert_eq!(
        snapshot_prune(RankingResource::Submissions, &payloads, &[]).expect("no plan"),
        None
    );
    let error = prune_statement(RankingResource::Submissions).expect_err("a refusal");
    assert!(error.to_string().contains("no snapshot scope"), "{error}");
}

#[test]
fn the_prune_scope_comes_from_the_payloads() {
    let payloads = payloads(&[("t0", r#"{"contest":"c0"}"#), ("t1", r#"{"contest":"c0"}"#)]);
    let plan = snapshot_prune(RankingResource::Tasks, &payloads, &[])
        .expect("a plan")
        .expect("a snapshot resource");
    assert_eq!(plan.scopes, vec![Scope::Text("c0".into())]);
    assert_eq!(plan.keys, vec!["t0", "t1"]);
}

#[test]
fn a_hidden_push_prunes_scopes_by_contest_id() {
    let payloads = payloads(&[("u0", r#"{"contest_id":7}"#), ("u1", r#"{"contest_id":7}"#)]);
    let plan = snapshot_prune(RankingResource::Hidden, &payloads, &[])
        .expect("a plan")
        .expect("a snapshot resource");
    assert_eq!(plan.scopes, vec![Scope::Id(7)]);
    assert_eq!(plan.keys, vec!["u0", "u1"]);
}

#[test]
fn an_empty_push_prunes_the_tombstone_of_the_owner_it_names() {
    let empty = BTreeMap::new();
    let hidden = snapshot_prune(RankingResource::Hidden, &empty, &[Scope::Id(7)])
        .expect("a plan")
        .expect("a snapshot resource");
    assert_eq!(hidden.scopes, vec![Scope::Id(7)]);
    assert!(hidden.keys.is_empty());
    let tasks = snapshot_prune(RankingResource::Tasks, &empty, &[Scope::Text("c0".into())])
        .expect("a plan")
        .expect("a snapshot resource");
    assert_eq!(tasks.scopes, vec![Scope::Text("c0".into())]);
    assert!(tasks.keys.is_empty());
}

#[test]
fn a_push_naming_several_owners_prunes_every_one() {
    let payloads = payloads(&[("t0", r#"{"contest":"c1"}"#)]);
    let plan = snapshot_prune(
        RankingResource::Tasks,
        &payloads,
        &[Scope::Text("c1".into()), Scope::Text("c0".into())],
    )
    .expect("a plan")
    .expect("a snapshot resource");
    assert_eq!(
        plan.scopes,
        vec![Scope::Text("c0".into()), Scope::Text("c1".into())]
    );
    assert_eq!(plan.keys, vec!["t0"]);
}

#[test]
fn an_empty_push_without_an_owner_still_prunes_nothing() {
    let empty = BTreeMap::new();
    assert_eq!(
        snapshot_prune(RankingResource::Hidden, &empty, &[]).expect("no plan"),
        None
    );
    assert_eq!(
        snapshot_prune(RankingResource::Submissions, &empty, &[Scope::Id(7)]).expect("no plan"),
        None
    );
}
