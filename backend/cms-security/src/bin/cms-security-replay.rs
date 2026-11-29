use std::process::ExitCode;

mod replay;

#[tokio::main]
async fn main() -> ExitCode {
    match replay::run().await {
        Ok(document) => {
            println!("{document}");
            ExitCode::SUCCESS
        }
        Err(error) => {
            eprintln!("cms-security-replay: {error}");
            ExitCode::FAILURE
        }
    }
}
