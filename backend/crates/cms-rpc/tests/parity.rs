use std::path::{Path, PathBuf};

use cms_rpc::frame::decode_request;
use cms_rpc::parity::{Corpus, replay};

/// The measured LogService list: the four RPCs inherited from `src/cms/io/service.py` and the two
/// in `src/cms/service/LogService.py`, as `verify/spec/rust-migration.toml` records them.
const MEASURED: [&str; 6] = [
    "echo",
    "quit",
    "start_backdoor",
    "stop_backdoor",
    "Log",
    "last_messages",
];

fn corpus_dir() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../verify/rpc/captures/log-service-methods")
}

#[test]
fn every_captured_frame_replays_byte_equal() {
    let corpus = Corpus::read(&corpus_dir()).expect("the corpus reads");
    let outcomes = replay(&corpus).expect("the peer replays every frame");
    assert_eq!(
        outcomes.len(),
        corpus.frames.len(),
        "every frame is replayed"
    );
    for outcome in &outcomes {
        assert!(
            outcome.equal,
            "{} does not replay byte-equal: expected \"{}\", got \"{}\"",
            outcome.name,
            String::from_utf8_lossy(&outcome.expected).escape_debug(),
            String::from_utf8_lossy(&outcome.actual).escape_debug()
        );
        println!("ok {}", outcome.name);
    }
}

#[test]
fn the_corpus_calls_every_measured_log_service_method() {
    let corpus = Corpus::read(&corpus_dir()).expect("the corpus reads");
    let methods: Vec<String> = corpus
        .frames
        .iter()
        .map(|frame| {
            decode_request(&frame.request)
                .expect("a captured request decodes")
                .method
        })
        .collect();
    for method in MEASURED {
        assert!(
            methods.iter().any(|called| called == method),
            "the corpus never calls {method}"
        );
    }
    println!("ok all {} measured methods are called", MEASURED.len());
}
