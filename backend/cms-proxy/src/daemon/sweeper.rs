//! The dedicated thread that sweeps on a fixed gap or on a trigger.

use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use cms_svc::Stop;

use crate::{ProxyError, ProxyService, SweepReport};

use super::error::DaemonError;

/// The gap between sweep starts, from `TriggeredService.start_sweeper(347.0)`.
const SWEEP_GAP: Duration = Duration::from_secs(347);

/// Starts one sweeper thread over a clone of `service`.
pub fn spawn(service: ProxyService, stop: Stop) -> Result<JoinHandle<()>, DaemonError> {
    thread::Builder::new()
        .name("proxy-sweeper".to_owned())
        .spawn(move || serve(service, stop))
        .map_err(|error| DaemonError::Thread(error.to_string()))
}

fn serve(service: ProxyService, stop: Stop) {
    let wait = service.sweeper_wait();
    while !stop.is_requested() {
        let started = Instant::now();
        report(service.sweep_once());
        // WHY: a trigger only shortens this wait; the next loop reads the state again.
        let _triggered = wait.wait_for(SWEEP_GAP.saturating_sub(started.elapsed()));
    }
}

fn report(result: Result<SweepReport, ProxyError>) {
    match result {
        Ok(pass) => eprintln!(
            "cms-proxy: sweep reinitialized={} scores={} tokens={}",
            pass.reinitialized, pass.scores, pass.tokens
        ),
        Err(error) => eprintln!("cms-proxy: sweep failed: {error}"),
    }
}
