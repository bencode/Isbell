use clap::Parser;
use isbell::cli::{self, Cli};
use tracing_subscriber::EnvFilter;

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt()
        .with_writer(std::io::stderr)
        // Only our own logs by default: libraries (webrtc above all) are noisy at info.
        .with_env_filter(
            EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("isbell=info")),
        )
        .init();
    let cli = match Cli::try_parse() {
        Ok(cli) => cli,
        Err(err) => hook_never_blocks(err),
    };
    if let Err(err) = cli::run(cli).await {
        err.exit();
    }
}

/// An agent runs `isbell hook report <agent>` on each event, and takes exit 2 to block what it was
/// about to do: words this isbell does not take (a newer agent's, an older isbell's) say so on
/// standard error and exit 0, as the hook does whatever fails.
fn hook_never_blocks(err: clap::Error) -> ! {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if !args.windows(2).any(|w| w == ["hook", "report"]) {
        err.exit()
    }
    eprintln!("isbell hook: {}", err.to_string().trim());
    if args.iter().any(|a| a == "agy") {
        println!("{{}}");
    }
    std::process::exit(0)
}
