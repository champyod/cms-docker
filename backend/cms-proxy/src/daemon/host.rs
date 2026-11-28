//! The bound proxy listener that initializes before it serves.

use std::net::{SocketAddr, ToSocketAddrs};
use std::thread::JoinHandle;

use cms_proto::GateConfig;
use cms_svc::{Host, RunOutcome};

use crate::ProxyService;

use super::error::DaemonError;
use super::sweeper;

/// A host bound to an address; no method answers until `run` starts serving.
pub struct ProxyDaemon {
    host: Host<ProxyService>,
    service: ProxyService,
}

impl ProxyDaemon {
    /// Binds `address` with the proxy method table and a gated, no-backdoor host.
    ///
    /// # Errors
    ///
    /// Returns [`DaemonError::Host`] when the address cannot be bound or the
    /// method table cannot be registered. No address, URL or secret is echoed.
    pub fn bind(
        address: impl ToSocketAddrs,
        service: ProxyService,
        secret: Option<&str>,
    ) -> Result<Self, DaemonError> {
        let config = GateConfig {
            secret,
            is_backdoor_enabled: false,
        };
        let host = Host::bind(address, ProxyService::methods(), service.clone(), config)
            .map_err(|error| DaemonError::Host(error.to_string()))?;
        Ok(Self { host, service })
    }

    /// The address the listener actually bound, including a kernel-picked port.
    ///
    /// # Errors
    ///
    /// Returns [`DaemonError::Host`] when the listener cannot report it.
    pub fn local_addr(&self) -> Result<SocketAddr, DaemonError> {
        self.host
            .local_addr()
            .map_err(|error| DaemonError::Host(error.to_string()))
    }

    /// Announces first, signals readiness, serves, then always releases the sweeper.
    ///
    /// `ready` runs only after the announcement, the attached stop and the
    /// started sweeper, immediately before the host accepts its first call.
    ///
    /// # Errors
    ///
    /// Returns [`DaemonError::Service`] if the first announcement fails,
    /// [`DaemonError::Host`] if serving fails, and [`DaemonError::Thread`] or
    /// [`DaemonError::Join`] if the sweeper cannot start or finish cleanly. A
    /// host error outranks a cleanup error, which is reported alongside it.
    pub fn run(self, ready: impl FnOnce()) -> Result<RunOutcome, DaemonError> {
        self.service
            .reinitialize()
            .map_err(|error| DaemonError::Service(error.to_string()))?;
        cms_svc::service::attach_stop(self.host.stop_handle()).map_err(DaemonError::Service)?;
        let sweeper = sweeper::spawn(self.service.clone(), self.host.stop_handle())?;
        ready();
        let host = self
            .host
            .run()
            .map_err(|error| DaemonError::Host(error.to_string()));
        finish(&self.service, sweeper, host)
    }
}

fn finish(
    service: &ProxyService,
    sweeper: JoinHandle<()>,
    host: Result<RunOutcome, DaemonError>,
) -> Result<RunOutcome, DaemonError> {
    // WHY: a stop or a host error leaves the sweeper in a 347-second wait.
    let wake = service
        .try_request_sweep()
        .map_err(|error| DaemonError::Join(format!("sweep wake failed: {error}")));
    let join = sweeper
        .join()
        .map_err(|_| DaemonError::Join("the sweeper thread panicked".to_owned()));
    match (host, wake, join) {
        (Ok(outcome), Ok(()), Ok(())) => Ok(outcome),
        (Err(host), Ok(()), Ok(())) => Err(host),
        (Err(host), wake, join) => Err(DaemonError::HostAndCleanup {
            host: host_message(host),
            cleanup: cleanup_message(wake, join),
        }),
        (Ok(_), Err(wake), _) => Err(wake),
        (Ok(_), Ok(()), Err(join)) => Err(join),
    }
}

fn host_message(error: DaemonError) -> String {
    match error {
        DaemonError::Host(message) => message,
        other => other.to_string(),
    }
}

fn cleanup_message(wake: Result<(), DaemonError>, join: Result<(), DaemonError>) -> String {
    let failures = [wake.err(), join.err()];
    failures
        .into_iter()
        .flatten()
        .map(|error| error.to_string())
        .collect::<Vec<_>>()
        .join("; ")
}

#[cfg(test)]
mod tests {
    use super::{finish, DaemonError};
    use crate::{DatabaseBackend, ProxyService};
    use cms_db::ContestOverride;
    use cms_svc::RunOutcome;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::Arc;
    use std::time::Duration;

    fn service() -> ProxyService {
        let backend = DatabaseBackend::new(
            "postgres://user:***@db.example.invalid:15433/cmsdb_test",
            "proxyservice",
            0,
            ContestOverride::Registry,
        )
        .expect("a lazy pool");
        ProxyService::new(Arc::new(backend))
    }

    #[test]
    fn a_host_error_still_wakes_and_joins_the_sweeper() {
        let service = service();
        let wait = service.sweeper_wait();
        let finished = Arc::new(AtomicBool::new(false));
        let flag = Arc::clone(&finished);
        let sweeper = std::thread::spawn(move || {
            let _triggered = wait.wait_for(Duration::from_secs(30));
            flag.store(true, Ordering::SeqCst);
        });
        let host = Err(DaemonError::Host("injected host failure".to_owned()));
        let error = finish(&service, sweeper, host).expect_err("the host error is kept");
        assert!(error.to_string().contains("injected host failure"));
        assert!(finished.load(Ordering::SeqCst));
        assert!(!service.sweeper_wait().is_pending());
    }

    #[test]
    fn a_sweeper_panic_after_a_clean_host_is_reported() {
        let error = finish(
            &service(),
            std::thread::spawn(|| panic!("sweeper panic")),
            Ok(RunOutcome::Stopped),
        )
        .expect_err("a panicked sweeper is not a successful run");
        assert!(matches!(error, DaemonError::Join(_)));
    }

    #[test]
    fn a_host_error_keeps_both_failures_when_cleanup_also_fails() {
        let error = finish(
            &service(),
            std::thread::spawn(|| panic!("sweeper panic")),
            Err(DaemonError::Host("injected host failure".to_owned())),
        )
        .expect_err("the host error is kept");
        assert!(matches!(error, DaemonError::HostAndCleanup { .. }));
        let message = error.to_string();
        assert!(message.contains("injected host failure"), "{message}");
        assert!(message.contains("sweeper thread panicked"), "{message}");
    }
}
