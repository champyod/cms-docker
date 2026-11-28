//! The Condvar sweep signal, the recovery pass and its report.
//!
//! A sweep reads the contest's tasks before its submissions: a changed task
//! map is re-announced first, so a recovered score never names a task the
//! ranking has not heard about. All selected payloads are written in one
//! transaction and the sent sets advance only after that write succeeds.

use std::collections::BTreeMap;
use std::sync::{Arc, Condvar, Mutex};
use std::time::Duration;

use serde_json::Value;

use crate::{score_payloads, token_payloads, ContestTaskSnapshot, SubmissionProjection};

use super::core::{ProxyService, ServiceState};
use super::error::ProxyError;
use super::notifications::is_visible_official;

/// What one recovery pass did.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct SweepReport {
    /// Whether the task map had changed and was re-announced first.
    pub reinitialized: bool,
    /// How many missing scores were recovered.
    pub scores: usize,
    /// How many missing tokens were recovered.
    pub tokens: usize,
}

/// The wake flag a sweeper waits on between passes.
pub struct SweepWait {
    wake: Mutex<bool>,
    changed: Condvar,
}

impl SweepWait {
    pub(crate) fn new() -> Self {
        Self {
            wake: Mutex::new(false),
            changed: Condvar::new(),
        }
    }

    /// Sets the wake flag and notifies a waiting sweeper.
    pub fn request(&self) {
        self.try_request().expect("the wake flag is not poisoned");
    }

    /// Sets the wake flag, reporting a poisoned signal to the caller.
    ///
    /// # Errors
    ///
    /// Returns [`ProxyError::Poisoned`] when a panic left the flag locked.
    pub fn try_request(&self) -> Result<(), ProxyError> {
        let mut wake = self.wake.lock().map_err(|_| ProxyError::Poisoned)?;
        *wake = true;
        self.changed.notify_all();
        Ok(())
    }

    /// Whether a trigger is still pending for the next pass.
    #[must_use]
    pub fn is_pending(&self) -> bool {
        *self.wake.lock().expect("the wake flag is not poisoned")
    }

    /// Waits for a trigger or the timeout, consuming the trigger on return.
    ///
    /// Returns whether a trigger woke the wait rather than the timeout.
    #[must_use]
    pub fn wait_for(&self, timeout: Duration) -> bool {
        let wake = self.wake.lock().expect("the wake flag is not poisoned");
        if *wake {
            return self.consume(wake);
        }
        let (wake, _) = self
            .changed
            .wait_timeout(wake, timeout)
            .expect("the wake flag is not poisoned");
        self.consume(wake)
    }

    fn consume(&self, mut wake: std::sync::MutexGuard<'_, bool>) -> bool {
        let triggered = *wake;
        *wake = false;
        triggered
    }
}

type Recovery = (
    BTreeMap<String, Value>,
    BTreeMap<String, Value>,
    Vec<i32>,
    Vec<i32>,
);

impl ProxyService {
    /// Runs one recovery pass against the currently bound contest.
    ///
    /// An absent contest is an empty successful pass, matching Python's
    /// `search_operations_not_done` returning zero after an empty sweep.
    ///
    /// # Errors
    ///
    /// Returns the named binding, snapshot, read, payload or writer error. A
    /// failed reinitialize or write leaves both sent sets untouched.
    pub fn sweep_once(&self) -> Result<SweepReport, ProxyError> {
        let mut state = self.state()?;
        let contest_id = self.backend().contest_binding()?;
        let tasks = match self.backend().task_snapshot(contest_id) {
            Ok(tasks) => tasks,
            Err(ProxyError::ContestNotFound) => return Ok(SweepReport::default()),
            Err(error) => return Err(error),
        };
        let mut report = SweepReport::default();
        if tasks_changed(&state, &tasks) {
            self.reinitialize_for(contest_id, &mut state)?;
            report.reinitialized = true;
        }
        let rows = self.backend().contest_submission_projections(contest_id)?;
        let (submissions, subchanges, scores, tokens) = recover(&rows, contest_id, &state)?;
        if !scores.is_empty() || !tokens.is_empty() {
            self.write_combined(submissions, subchanges)?;
            report.scores = scores.len();
            report.tokens = tokens.len();
            state.scores_sent_to_rankings.extend(scores);
            state.tokens_sent_to_rankings.extend(tokens);
        }
        Ok(report)
    }

    /// Sets the wake flag so a waiting sweeper fires a pass soon.
    pub fn request_sweep(&self) {
        self.shared_sweeper().request();
    }

    /// Sets the wake flag, reporting a poisoned signal to the cleanup path.
    ///
    /// # Errors
    ///
    /// Returns [`ProxyError::Poisoned`] when a panic left the signal locked.
    pub fn try_request_sweep(&self) -> Result<(), ProxyError> {
        self.shared_sweeper().try_request()
    }

    /// The shared signal the sweeper thread waits on.
    #[must_use]
    pub fn sweeper_wait(&self) -> Arc<SweepWait> {
        self.shared_sweeper()
    }
}

fn tasks_changed(state: &ServiceState, tasks: &ContestTaskSnapshot) -> bool {
    match &state.pushed_tasks {
        Some((key, pushed)) => key != &tasks.contest_key || pushed != &tasks.tasks,
        None => true,
    }
}

fn recover(
    rows: &[SubmissionProjection],
    contest_id: i32,
    state: &ServiceState,
) -> Result<Recovery, ProxyError> {
    let mut submissions = BTreeMap::new();
    let mut subchanges = BTreeMap::new();
    let mut scores = Vec::new();
    let mut tokens = Vec::new();
    for row in rows {
        if !is_visible_official(row, contest_id) {
            continue;
        }
        if row.scored && !state.scores_sent_to_rankings.contains(&row.id.0) {
            let payloads = score_payloads(row)?;
            submissions.extend(payloads.submission);
            subchanges.extend(payloads.subchanges);
            scores.push(row.id.0);
        }
        if row.token_timestamp.is_some() && !state.tokens_sent_to_rankings.contains(&row.id.0) {
            let payloads = token_payloads(row)?;
            submissions.extend(payloads.submission);
            subchanges.extend(payloads.subchanges);
            tokens.push(row.id.0);
        }
    }
    Ok((submissions, subchanges, scores, tokens))
}

#[cfg(test)]
mod tests {
    use super::SweepWait;
    use std::sync::{mpsc, Arc};
    use std::time::{Duration, Instant};

    #[test]
    fn a_trigger_before_waiting_returns_immediately() {
        let wait = SweepWait::new();
        wait.request();
        assert!(wait.is_pending());
        let started = Instant::now();
        assert!(wait.wait_for(Duration::from_secs(30)));
        assert!(started.elapsed() < Duration::from_secs(1));
        assert!(!wait.is_pending());
    }

    #[test]
    fn a_trigger_from_another_thread_wakes_the_wait() {
        let wait = Arc::new(SweepWait::new());
        let waiter = Arc::clone(&wait);
        let (sender, receiver) = mpsc::channel();
        let handle = std::thread::spawn(move || {
            let triggered = waiter.wait_for(Duration::from_secs(30));
            sender.send(triggered).expect("the receiver is alive");
        });
        wait.request();
        assert_eq!(receiver.recv_timeout(Duration::from_secs(2)), Ok(true));
        handle.join().expect("the waiter exited");
        assert!(!wait.is_pending());
    }

    #[test]
    fn a_wait_without_a_trigger_times_out() {
        let wait = SweepWait::new();
        let started = Instant::now();
        assert!(!wait.wait_for(Duration::from_millis(5)));
        assert!(started.elapsed() < Duration::from_secs(2));
        assert!(!wait.is_pending());
    }
}
