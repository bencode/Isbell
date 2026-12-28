use clap::Parser;
use isbell::cli::{self, After, Cli};
use tracing_subscriber::EnvFilter;

fn main() {
    tracing_subscriber::fmt()
        .with_writer(std::io::stderr)
        // Only our own logs by default: libraries (webrtc above all) are noisy at info.
        .with_env_filter(
            EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("isbell=info")),
        )
        .init();
    let runtime = tokio::runtime::Runtime::new().expect("an async runtime");
    match runtime.block_on(cli::run(Cli::parse())) {
        Ok(After::Quit) => {}
        Ok(After::Become(program)) => {
            runtime.shutdown_timeout(std::time::Duration::from_secs(5));
            cli::become_program(&program);
        }
        Err(err) => err.exit(),
    }
}
