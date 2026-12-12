//! The skeleton service: no business logic, only the six inherited RPCs and a graceful stop.

use std::env;
use std::io;
use std::net::TcpListener;
use std::process::ExitCode;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use cms_rpc::Server;
use cms_svc::{BaseRpcs, EpochLog, ServiceConfig};

fn main() -> ExitCode {
    match run() {
        Ok(fatal) => {
            if fatal {
                ExitCode::FAILURE
            } else {
                ExitCode::SUCCESS
            }
        }
        Err(error) => {
            eprintln!("cms-svc: {error}");
            ExitCode::FAILURE
        }
    }
}

fn run() -> Result<bool, Box<dyn std::error::Error>> {
    let config = ServiceConfig::from_environment()?;
    let address = env::args()
        .nth(1)
        .or_else(|| env::var("CMS_LISTEN").ok())
        .unwrap_or_else(|| "127.0.0.1:0".to_owned());
    let mut log = EpochLog::open_now(&config.log_dir)?;
    log.write_line(&format!("{} {} starting", config.type_name, config.shard))?;

    let shutting_down = Arc::new(AtomicBool::new(false));
    let fatal = Arc::new(AtomicBool::new(false));
    let base = BaseRpcs::new(
        config.clone(),
        Arc::clone(&shutting_down),
        Arc::clone(&fatal),
    );
    let watch = Arc::clone(&shutting_down);
    let server = base.register(Server::new(config.rpc_secret.clone()));

    let listener = TcpListener::bind(&address)?;
    listener.set_nonblocking(true)?;
    eprintln!("cms-svc: listening on {}", listener.local_addr()?);
    while !watch.load(Ordering::SeqCst) {
        match listener.accept() {
            Ok((stream, _)) => {
                stream.set_nonblocking(false)?;
                server.handle_connection(stream, &|line: &str| eprintln!("{line}"))?;
            }
            Err(error) if error.kind() == io::ErrorKind::WouldBlock => {
                std::thread::sleep(Duration::from_millis(100));
            }
            Err(error) => return Err(Box::new(error)),
        }
    }
    log.write_line(&format!(
        "{} {} shutting down",
        config.type_name, config.shard
    ))?;
    Ok(fatal.load(Ordering::SeqCst))
}
