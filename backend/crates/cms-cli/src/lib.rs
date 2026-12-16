//! The control plane's own text: the usage the shell `./cms` printed for `help`, now owned here so the
//! verb table has one author and the answer is compared byte for byte.

pub mod backup;
pub mod certbot_status;
pub mod contest;
pub mod contest_create;
pub mod contest_script;
pub mod db;
pub mod dbaddr;
pub mod docker;
pub mod dotenv;
pub mod funnel;
pub mod funnel_script;
pub mod monitor;
pub mod offsite;
pub mod offsite_metrics;
pub mod offsite_text;
pub mod panel;
pub mod secrets;
pub mod secrets_apply;
pub mod secrets_audit;
pub mod secrets_clock;
pub mod secrets_fragment;
pub mod secrets_generate;
pub mod secrets_openssl;
pub mod tailscale;
pub mod tailscale_script;
pub mod secrets_sed;
pub mod contest_dns;
pub mod contest_dns_script;
pub mod proxy_reload;
pub mod secrets_source;
pub mod status;
pub mod tool;
pub mod worker;
pub mod worker_script;

/// `./cms help`'s answer, verbatim. The shell's copy was the reference when this moved; the capture in
/// `verify/control-plane/answers/help/` is that reference, and the check compares the two.
pub const USAGE: &str = include_str!("../usage.txt");
