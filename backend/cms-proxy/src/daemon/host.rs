//! The bound proxy listener that initializes before it serves.

use std::net::{SocketAddr, ToSocketAddrs};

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

    /// Announces the initial snapshot, serves calls, then joins the sweeper.
    ///
    /// # Errors
    ///
    /// Returns [`DaemonError::Service`] if the first announcement fails,
    /// [`DaemonError::Host`] if serving fails, and [`DaemonError::Thread`] or
    /// [`DaemonError::Join`] if the sweeper cannot start or finish cleanly.
    pub fn run(self) -> Result<RunOutcome, DaemonError> {
        self.service
            .reinitialize()
            .map_err(|error| DaemonError::Service(error.to_string()))?;
        cms_svc::service::attach_stop(self.host.stop_handle()).map_err(DaemonError::Service)?;
        let sweeper = sweeper::spawn(self.service.clone(), self.host.stop_handle())?;
        let outcome = self
            .host
            .run()
            .map_err(|error| DaemonError::Host(error.to_string()))?;
        // WHY: a stop leaves the sweeper in a 347-second wait with no work to do.
        self.service.request_sweep();
        sweeper
            .join()
            .map_err(|_| DaemonError::Join("the sweeper thread panicked".to_owned()))?;
        Ok(outcome)
    }
}
