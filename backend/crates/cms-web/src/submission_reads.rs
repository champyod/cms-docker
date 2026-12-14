//! The two submission reads whose ported answer is the 404 for a row that is not there: the archive of a
//! submission's files and one of its testcases.

use crate::auth::Session;
use crate::http::Answer;
use crate::validation::parse_int_prefix;
use crate::{access, db, json};

const INVALID_ID: &str = "Invalid ID";
const SUBMISSION_NOT_FOUND: &str = "Submission not found";
const TESTCASE_NOT_FOUND: &str = "Testcase not found for this submission";

/// `GET /api/submissions/[id]/files/zip`: a submission that is not there is the panel's 404 from the
/// archive builder. A submission that is there is the archive this relay has not ported, so it falls
/// through.
pub fn files_zip(session: &Session, url: &str, raw_id: &str) -> Option<Answer> {
    if let Err(answer) = access::gate(session, url, "submission:download", access::Wording::Route) {
        return Some(answer);
    }
    let Some(id) = parse_int_prefix(raw_id) else {
        return Some(Answer::refused(INVALID_ID));
    };
    NotFound::for_submission(session, url, id, SUBMISSION_NOT_FOUND).resolve()
}

/// `GET /api/submissions/[id]/testcase/[testcaseId]`: both segments are `parseInt`ed first, and the detail
/// the panel asks for is absent for a submission that is not there.
pub fn testcase(
    session: &Session,
    url: &str,
    raw_id: &str,
    raw_testcase: &str,
) -> Option<Answer> {
    if let Err(answer) = access::gate(session, url, "submission:read", access::Wording::Route) {
        return Some(answer);
    }
    let (Some(submission), Some(_testcase)) =
        (parse_int_prefix(raw_id), parse_int_prefix(raw_testcase))
    else {
        return Some(Answer::refused("Invalid submission or testcase id"));
    };
    NotFound::for_submission(session, url, submission, TESTCASE_NOT_FOUND).resolve()
}

/// One lookup on `submissions`, which both routes reach before they read a file, and the answer when the
/// row is not there.
struct NotFound<'a> {
    session: &'a Session,
    url: &'a str,
    id: i64,
    message: &'static str,
}

impl<'a> NotFound<'a> {
    fn for_submission(session: &'a Session, url: &'a str, id: i64, message: &'static str) -> Self {
        NotFound {
            session,
            url,
            id,
            message,
        }
    }

    fn resolve(self) -> Option<Answer> {
        let mut client = match db::connect(self.url) {
            Ok(client) => client,
            Err(_) => return Some(db::failure()),
        };
        let claim = db::admin_claim(self.session.admin_id);
        match exists(&mut client, &claim, self.id) {
            Ok(true) => None,
            Ok(false) => Some(Answer::json(
                "404 Not Found",
                format!(
                    "{{\"success\":false,\"error\":{}}}",
                    json::string(self.message)
                ),
            )),
            Err(_) => Some(db::failure()),
        }
    }
}

fn exists(client: &mut postgres::Client, claim: &str, id: i64) -> Result<bool, ()> {
    let mut transaction = db::as_actor(client, claim).map_err(|_| ())?;
    let rows = transaction
        .query("SELECT 1 FROM submissions WHERE id = $1", &[&(id as i32)])
        .map_err(|_| ())?;
    transaction.commit().map_err(|_| ())?;
    Ok(!rows.is_empty())
}
