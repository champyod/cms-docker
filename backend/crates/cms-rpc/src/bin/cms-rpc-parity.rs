//! Replays the method-parity corpus through the Rust LogService peer and prints `n/n equal`.
//! A red run is a method whose reply bytes differ from the Python capture.

use std::env;
use std::path::Path;
use std::process::ExitCode;

use cms_rpc::parity::{Corpus, replay};

fn main() -> ExitCode {
    let dir = match env::args().nth(1) {
        Some(dir) => dir,
        None => {
            eprintln!("cms-rpc-parity <corpus-dir>");
            return ExitCode::from(2);
        }
    };
    let corpus = match Corpus::read(Path::new(&dir)) {
        Ok(corpus) => corpus,
        Err(error) => {
            eprintln!("cms-rpc-parity: {error}");
            return ExitCode::FAILURE;
        }
    };
    let outcomes = match replay(&corpus) {
        Ok(outcomes) => outcomes,
        Err(error) => {
            eprintln!("cms-rpc-parity: {error}");
            return ExitCode::FAILURE;
        }
    };
    let total = outcomes.len();
    let equal = outcomes.iter().filter(|outcome| outcome.equal).count();
    for outcome in &outcomes {
        if outcome.equal {
            println!("ok {}", outcome.name);
        } else {
            println!("DIFF {}", outcome.name);
            eprintln!("  expected \"{}\"", escaped(&outcome.expected));
            eprintln!("  actual   \"{}\"", escaped(&outcome.actual));
        }
    }
    println!("{equal}/{total} equal");
    if equal == total {
        ExitCode::SUCCESS
    } else {
        ExitCode::FAILURE
    }
}

fn escaped(bytes: &[u8]) -> String {
    String::from_utf8_lossy(bytes).escape_debug().to_string()
}
