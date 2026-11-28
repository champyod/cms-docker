//! The four direct notifications and their shared visibility checks.
//!
//! All four hold one mutex for the whole read, validate, shape and write pass,
//! the way `TriggeredService` serializes operations. Direct notifications read
//! the submission before resolving the binding, so an absent submission
//! outranks a binding failure as it does in Python.

use std::collections::BTreeMap;

use cms_db::SubmissionId;
use serde_json::Value;

use crate::{score_payloads, token_payloads, SubmissionProjection};

use super::core::ProxyService;
use super::error::ProxyError;

type ScoreBatches = (BTreeMap<String, Value>, BTreeMap<String, Value>, Vec<i32>);

impl ProxyService {
    /// Re-announce the five initial payloads of the currently bound contest.
    ///
    /// # Errors
    ///
    /// Returns the named binding, snapshot or writer error. A refused write
    /// leaves the stored task key untouched.
    pub fn reinitialize(&self) -> Result<(), ProxyError> {
        let mut state = self.state()?;
        let contest_id = self.backend().contest_binding()?;
        self.reinitialize_for(contest_id, &mut state)
    }

    /// Announce a score after the Python contest, visibility and official checks.
    ///
    /// # Errors
    ///
    /// Returns [`ProxyError::SubmissionNotFound`] for an absent submission, the
    /// named read, payload or writer error otherwise. Ignored calls return `Ok`.
    pub fn submission_scored(&self, submission_id: SubmissionId) -> Result<(), ProxyError> {
        let mut state = self.state()?;
        let Some(projection) = self.backend().submission_projection(submission_id)? else {
            return Err(ProxyError::SubmissionNotFound);
        };
        let contest_id = self.backend().contest_binding()?;
        if !is_visible_official(&projection, contest_id) {
            return Ok(());
        }
        let payloads = score_payloads(&projection)?;
        self.write_notification(&payloads)?;
        state.scores_sent_to_rankings.insert(submission_id.0);
        Ok(())
    }

    /// Announce a token after the Python contest, visibility and official checks.
    ///
    /// # Errors
    ///
    /// Returns [`ProxyError::SubmissionNotFound`] for an absent submission and
    /// [`ProxyError::Payload`] for a submission with no token. Ignored calls
    /// return `Ok`.
    pub fn submission_tokened(&self, submission_id: SubmissionId) -> Result<(), ProxyError> {
        let mut state = self.state()?;
        let Some(projection) = self.backend().submission_projection(submission_id)? else {
            return Err(ProxyError::SubmissionNotFound);
        };
        let contest_id = self.backend().contest_binding()?;
        if !is_visible_official(&projection, contest_id) {
            return Ok(());
        }
        let payloads = token_payloads(&projection)?;
        self.write_notification(&payloads)?;
        state.tokens_sent_to_rankings.insert(submission_id.0);
        Ok(())
    }

    /// Re-announce a contest and atomically rescore one task's visible rows.
    ///
    /// # Errors
    ///
    /// Returns [`ProxyError::TaskNotFound`] for an absent task and the named
    /// binding, writer or payload error otherwise. Other contests and tasks
    /// without an active dataset are ignored.
    pub fn dataset_updated(&self, task_id: i32) -> Result<(), ProxyError> {
        let mut state = self.state()?;
        let contest_id = self.backend().contest_binding()?;
        let Some(membership) = self
            .backend()
            .task_contest_projection(task_id, contest_id)?
        else {
            return Err(ProxyError::TaskNotFound);
        };
        if !membership.in_contest || membership.active_dataset_id.is_none() {
            return Ok(());
        }
        self.reinitialize_for(contest_id, &mut state)?;
        let eligible: Vec<SubmissionProjection> = self
            .backend()
            .task_submission_projections(task_id)?
            .into_iter()
            .filter(|row| is_visible_official(row, contest_id) && row.scored)
            .collect();
        let (submissions, subchanges, ids) = score_batches(&eligible)?;
        self.write_combined(submissions, subchanges)?;
        state.scores_sent_to_rankings.extend(ids);
        Ok(())
    }
}

pub(crate) fn is_visible_official(projection: &SubmissionProjection, contest_id: i32) -> bool {
    projection.contest_id == contest_id && !projection.hidden && projection.official
}

pub(crate) fn score_batches(
    projections: &[SubmissionProjection],
) -> Result<ScoreBatches, ProxyError> {
    let mut submissions = BTreeMap::new();
    let mut subchanges = BTreeMap::new();
    let mut ids = Vec::new();
    for projection in projections {
        let payloads = score_payloads(projection)?;
        submissions.extend(payloads.submission);
        subchanges.extend(payloads.subchanges);
        ids.push(projection.id.0);
    }
    Ok((submissions, subchanges, ids))
}
