//! `db migrate`'s two make steps through the crate's public API: the sentence a failed target
//! prints, and the step list in the order `./cms`' own lifecycle runs them.

use cms_cli::db::migrate::{STEPS, failure};

#[test]
fn a_failed_target_names_the_step_the_database_and_the_idempotent_rerun() {
    assert_eq!(
        failure("prisma-sync", "cmsdb"),
        "\"make prisma-sync\" failed — cmsdb may be PARTIALLY migrated. Re-run after fixing the \
         error; both steps are idempotent."
    );
}

#[test]
fn the_failure_sentence_carries_the_target_it_was_asked_about() {
    assert!(
        failure("cms-init", "cmsdb_evaluate")
            .starts_with("\"make cms-init\" failed — cmsdb_evaluate ")
    );
    assert!(failure("cms-init", "cmsdb_evaluate").contains("both steps are idempotent."));
}

#[test]
fn the_steps_are_cms_init_then_prisma_sync_in_the_lifecycle_order() {
    let targets: Vec<&str> = STEPS.iter().map(|(target, _)| *target).collect();
    assert_eq!(targets, ["cms-init", "prisma-sync"]);
    assert_eq!(STEPS[0].1, "cms-init (base schema)");
    assert_eq!(
        STEPS[1].1,
        "prisma-sync (roles, migration history, RLS, permissions)"
    );
}
