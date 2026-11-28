//! Identifier encoding for ranking projection keys.

use std::fmt::Write;

/// Encode an entity id using only ASCII letters, digits and underscores.
///
/// Each other Unicode scalar becomes `_` plus its lowercase unpadded
/// hexadecimal code point, matching `ProxyService.encode_id`. The Python
/// docstring claims `A-Za-z0-9_.` but its loop encodes `_` and `.` too.
pub fn encode_ranking_id(entity_id: &str) -> String {
    let mut encoded = String::with_capacity(entity_id.len() * 2);
    for character in entity_id.chars() {
        if character.is_ascii_alphanumeric() {
            encoded.push(character);
        } else {
            encoded.push('_');
            // Python's `%x` is lowercase and unpadded, so Rust's `:x` matches.
            write!(encoded, "{:x}", u32::from(character)).expect("a String accepts a hex write");
        }
    }
    encoded
}
