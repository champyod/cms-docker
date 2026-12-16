//! The front-vhost map the sync publishes and the renderer receives: config.toml's variables only,
//! never the environment a capture or a test shell exported.

use std::path::Path;

use crate::doc::Doc;

pub fn front_vhost_lines(root: &Path, doc: &Doc) -> Result<String, String> {
    crate::generated::vhost_lines(root, doc)
}
