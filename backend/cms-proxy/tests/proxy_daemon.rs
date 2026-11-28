//! One real cms-svc listener driven through the proxy host with a fake backend.
//!
//! RUN: `cargo test -p cms-proxy --test proxy_daemon`
//!
//! The test is serialized because `cms_svc::service` holds one process-global
//! stop slot: only one host in this binary may attach it.

#[path = "proxy_sweeper/fake.rs"]
pub mod fake;
#[path = "proxy_service/fixtures.rs"]
pub mod fixtures;
#[path = "proxy_sweeper/helpers.rs"]
pub mod helpers;

use std::net::SocketAddr;
use std::sync::{mpsc, Arc, Mutex};
use std::thread::JoinHandle;
use std::time::Duration;

use cms_db::RankingResource;
use cms_proxy::{DaemonError, ProxyDaemon, ProxyService};
use cms_svc::{Client, RunOutcome};
use serde_json::{json, Value};

static SERIAL: Mutex<()> = Mutex::new(());

const CONTEST_ID: i32 = fixtures::CONTEST_ID;
const CONTEST_KEY: &str = "sum_contest";
const SECRET: &str = "host-test-secret";

type Backend = Arc<fake::FakeBackend>;
type DaemonResult = Result<RunOutcome, DaemonError>;
type Runner = JoinHandle<()>;

#[test]
fn a_host_initializes_answers_recovers_and_stops_with_its_sweeper() {
    let _guard = SERIAL.lock().unwrap_or_else(|error| error.into_inner());
    let backend = Arc::new(fake::FakeBackend::new(CONTEST_ID));
    backend.set_snapshot(fixtures::snapshot(CONTEST_ID, CONTEST_KEY));
    backend.set_task_snapshot(helpers::task_snapshot(CONTEST_ID, CONTEST_KEY));
    let (address, receiver, runner, ready) = started(&backend);
    ready
        .recv_timeout(Duration::from_secs(5))
        .expect("the readiness callback fired");
    assert_ready(&backend);
    let mut client =
        Client::connect(address, Some(SECRET.to_owned())).expect("a client connection");
    assert_initial(&mut client, &backend);
    score_through_host(&mut client, &backend);
    trigger_recovery(&mut client, &backend);
    stop_host(&mut client, receiver, runner);
}

fn started(
    backend: &Backend,
) -> (
    SocketAddr,
    mpsc::Receiver<DaemonResult>,
    Runner,
    mpsc::Receiver<()>,
) {
    let service = ProxyService::new(backend.clone());
    let daemon =
        ProxyDaemon::bind(("127.0.0.1", 0), service, Some(SECRET)).expect("a bound gated host");
    let address = daemon.local_addr().expect("the bound address");
    assert_ne!(address.port(), 0, "the kernel chose an ephemeral port");
    let (sender, receiver) = mpsc::channel();
    let (ready_sender, ready_receiver) = mpsc::channel();
    let runner = std::thread::spawn(move || {
        let result = daemon.run(|| {
            ready_sender
                .send(())
                .expect("the readiness receiver is alive");
        });
        sender.send(result).expect("the receiver is alive");
    });
    (address, receiver, runner, ready_receiver)
}

fn assert_ready(backend: &Backend) {
    assert_eq!(backend.writes().len(), 5, "five batches exist at readiness");
    let resources: Vec<RankingResource> = backend
        .writes()
        .into_iter()
        .map(|batch| batch.resource)
        .collect();
    assert_eq!(
        resources,
        vec![
            RankingResource::Contests,
            RankingResource::Teams,
            RankingResource::Users,
            RankingResource::Hidden,
            RankingResource::Tasks,
        ]
    );
}

fn assert_initial(client: &mut Client, backend: &Backend) {
    assert_eq!(
        client.echo("alive").expect("an echo answer"),
        json!("alive")
    );
    assert!(
        backend.writes().len() >= 5,
        "the first answer follows the initial five-batch announcement"
    );
    assert!(backend.reads().contains(&format!("snapshot:{CONTEST_ID}")));
}

fn score_through_host(client: &mut Client, backend: &Backend) {
    backend.set_projection(fixtures::scored(fixtures::SUBMISSION_ID, CONTEST_ID));
    let answer = client
        .call(
            "submission_scored",
            json!({ "submission_id": fixtures::SUBMISSION_ID }),
        )
        .expect("a score call through the host");
    assert_eq!(answer, Value::Null);
    assert!(backend.wait_for_writes(2, Duration::from_secs(5)));
    let written = backend.writes();
    assert!(written.iter().any(|batch| {
        batch.resource == RankingResource::Submissions
            && batch.payloads == fixtures::expected_score_42().0
    }));
}

fn trigger_recovery(client: &mut Client, backend: &Backend) {
    backend.clear_writes();
    let changed =
        helpers::with_added_task(helpers::task_snapshot(CONTEST_ID, CONTEST_KEY), CONTEST_ID);
    backend.set_task_snapshot(changed);
    backend.set_contest_submissions(vec![fixtures::scored(43, CONTEST_ID)]);
    let answer = client
        .call("search_operations_not_done", json!({}))
        .expect("a trigger call through the host");
    assert_eq!(answer, Value::Null);
    assert!(
        backend.wait_for_writes(2, Duration::from_secs(5)),
        "a triggered sweep reannounces tasks and recovers one score"
    );
    let mut expected_changes = fixtures::expected_score_43().1;
    expected_changes.insert(
        "179585910043t".to_owned(),
        json!({
            "submission": "43", "time": fixtures::TOKEN_TIME, "token": true,
        }),
    );
    let recovered = backend.writes();
    assert!(recovered.iter().any(|batch| {
        batch.resource == RankingResource::Subchanges && batch.payloads == expected_changes
    }));
}

fn stop_host(client: &mut Client, receiver: mpsc::Receiver<DaemonResult>, runner: Runner) {
    let answer = client
        .call("quit", json!({ "reason": "sweep test finished" }))
        .expect("a quit call through the host");
    assert_eq!(answer, Value::Null);
    let outcome = receiver
        .recv_timeout(Duration::from_secs(5))
        .expect("the daemon returned after the stop");
    assert!(!outcome
        .expect("the host ran without a fatal error")
        .is_fatal());
    runner.join().expect("the runner thread ended");
}
