//! The route table: which handler claims a signed-in request, and what a route with no ported answer
//! falls through to.

use crate::auth::Session;
use crate::http::{Answer, Request};
use crate::{
    access, assets, backup_archive, contests, dataset_create, datasets, groups, ops, people_create,
    policies, ranking, records, shapes, submission_reads, tasks, teams, throws, users, validation,
};

/// A route whose last segment is an id must not swallow a literal sibling (`/api/contests/batch`): when
/// the segment is not a number the request falls through to the shape table, which is what the panel
/// answers.
fn numeric(segment: &str) -> bool {
    !segment.is_empty() && segment.chars().all(|c| c.is_ascii_digit())
}

pub fn handler(request: &Request, session: &Session, url: &str) -> Option<Answer> {
    let parts = shapes::parts_of(request.path());
    let method = request.method.as_str();
    match (method, parts.as_slice()) {
        ("GET", ["api", "users"]) => Some(users::list(request, session, url)),
        ("GET", ["api", "contestant-groups"]) => Some(groups::groups(request, session, url)),
        ("GET", ["api", "contest-usernames"]) => {
            Some(groups::contest_username(request, session, url))
        }
        ("GET", ["api", "datasets", _, "managers"]) => {
            Some(datasets::managers(request, session, url))
        }
        ("GET", ["api", "ranking", "logo"]) => Some(ranking::read_logo(request, session, url)),
        ("DELETE", ["api", "ranking", "logo"]) => Some(ranking::delete_logo(request, session, url)),
        ("DELETE", ["api", "ranking", "avatars", _]) => {
            Some(ranking::delete_avatar(request, session, url))
        }
        ("PUT", ["api", "users", id]) => {
            numeric(id).then(|| users::update(request, session, url, id))
        }
        ("DELETE", ["api", "users", id]) => numeric(id).then(|| users::delete(session, url, id)),
        ("POST", ["api", "attachments"]) => assets::create_attachment(request, session, url),
        ("POST", ["api", "datasets"]) => dataset_create::create(request, session, url),
        ("POST", ["api", "datasets", id, "managers"]) => {
            dataset_create::add_manager(request, session, url, id)
        }
        ("POST", ["api", "datasets", id, "clone"]) => {
            dataset_create::clone(request, session, url, id)
        }
        ("POST", ["api", "statements"]) => assets::create_statement(request, session, url),
        ("PUT", ["api", "contest-usernames"]) => validation::contest_usernames(request, session, url),
        ("PUT", ["api", "contestant-groups", id]) => {
            validation::contestant_group_update(request, session, url, id)
        }
        ("POST", ["api", "contests", "batch"]) => validation::contests_batch(request, session, url),
        ("POST", ["api", "testcases"]) => ops::testcase_create(request, session, url),
        ("GET", ["api", "backups", "export"]) => ops::backups_export(request, session, url),
        ("GET", ["api", "deploy", "status", operation]) => {
            ops::deploy_status(session, url, operation)
        }
        ("PUT", ["api", "submissions", id]) => ops::submission_update(request, session, url, id),
        ("GET", ["api", "username-policies"]) => policies::policies(request, session, url),
        ("GET", ["api", "backups", name]) if !matches!(*name, "export" | "upload") => {
            let location = request.query().get("location");
            backup_archive::archive(session, url, name, location.as_deref())
        }
        ("PUT", ["api", "username-policies"]) => policies::put_policy(request, session, url),
        ("GET", ["api", "submissions", id, "files", "zip"]) => {
            submission_reads::files_zip(session, url, id)
        }
        ("POST", ["api", "users"]) => people_create::create_user(request, session, url),
        ("POST", ["api", "users", "bulk"]) => people_create::bulk_users(request, session, url),
        ("POST", ["api", "users", "batch"]) => people_create::batch_users(request, session, url),
        ("GET", ["api", "submissions", id, "testcase", testcase]) => {
            submission_reads::testcase(session, url, id, testcase)
        }
        ("PUT", ["api", "teams", id]) => {
            throws::record_update(request, session, url, id, &throws::TEAM)
        }
        ("PUT", ["api", "testcases", id]) => {
            throws::record_update(request, session, url, id, &throws::TESTCASE)
        }
        ("PUT", ["api", "datasets", id]) => {
            throws::record_update(request, session, url, id, &throws::DATASET)
        }
        ("POST", ["api", "ranking", "logo"]) => throws::upload(request, session, url, "ranking:update"),
        ("POST", ["api", "ranking", "avatars", _]) => {
            throws::upload(request, session, url, "ranking:update")
        }
        ("POST", ["api", "backups", "upload"]) => {
            throws::upload(request, session, url, "backup:restore")
        }
        ("DELETE", ["api", "contests", id]) => numeric(id).then(|| contests::delete(session, url, id)),
        ("DELETE", ["api", "tasks", id]) => numeric(id).then(|| tasks::delete(session, url, id)),
        ("GET", ["api", "users", "credentials", token]) => {
            numeric(token).then(|| users::credentials(session, url, token))
        }
        ("GET", ["api", "contestant-groups", id]) => numeric(id).then(|| groups::one(session, url, id)),
        ("GET", ["api", "contests", id]) => numeric(id).then(|| contests::one(session, url, id)),
        ("POST", ["api", "contestant-groups"]) => Some(groups::create(request, session, url)),
        ("POST", ["api", "teams"]) => Some(teams::create(request, session, url)),
        // Gated-only routes: the refusal is ported and the granted path is a service call this relay has
        // not ported, so it falls through rather than inventing an answer.
        ("POST", ["api", "contests"]) => {
            access::refuse_only(session, url, "contest:create", access::Wording::Route)
        }
        ("POST", ["api", "tasks"]) => {
            access::refuse_only(session, url, "task:create", access::Wording::Route)
        }
        ("POST", ["api", "tasks", "batch"]) => {
            access::refuse_only(session, url, "task:update", access::Wording::Route)
        }
        ("PUT", ["api", "tasks", id]) => numeric(id)
            .then(|| access::refuse_only(session, url, "task:update", access::Wording::Route))
            .flatten(),
        ("GET", ["api", "tasks", id, "diagnostics"]) => numeric(id)
            .then(|| access::refuse_only(session, url, "task:read", access::Wording::Service))
            .flatten(),
        ("DELETE", ["api", "contestant-groups", id]) => numeric(id).then(|| groups::delete(session, url, id)),
        ("POST", ["api", "contestant-groups", id, "members"]) => {
            numeric(id).then(|| groups::add_members(request, session, url, id))
        }
        ("DELETE", ["api", "contestant-groups", id, "members"]) => {
            numeric(id).then(|| groups::remove_members(request, session, url, id))
        }
        ("DELETE", ["api", "datasets", id]) => numeric(id).then(|| datasets::delete(session, url, id)),
        ("DELETE", ["api", "attachments", id]) => {
            Some(records::delete(session, url, id, &records::ATTACHMENT))
        }
        ("DELETE", ["api", "managers", id]) => {
            Some(records::delete(session, url, id, &records::MANAGER))
        }
        ("DELETE", ["api", "statements", id]) => {
            Some(records::delete(session, url, id, &records::STATEMENT))
        }
        ("DELETE", ["api", "teams", id]) => Some(records::delete(session, url, id, &records::TEAM)),
        ("DELETE", ["api", "testcases", id]) => {
            Some(records::delete(session, url, id, &records::TESTCASE))
        }
        ("PUT", ["api", "contests", _]) => Some(contests::update(request, session, url)),
        _ => None,
    }
}
