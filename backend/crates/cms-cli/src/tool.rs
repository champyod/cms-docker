//! `./cms tool …`: the three Makefile helper scripts the migration path asks — the owner-role
//! database URL (`scripts/__owner_url.sh`), the admin container to exec into
//! (`scripts/__admin_container.sh`) and the tool resolver (`scripts/__resolve_tool.sh`) — answered
//! here in Rust instead of by the scripts, so the Makefile and the CLI share one authority.

pub mod admin;
pub mod owner;
pub mod resolve;
