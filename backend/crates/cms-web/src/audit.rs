//! The tamper-evident trail the panel files after an administrative action: a row whose entry hash
//! chains to the previous row, over the same canonical payload the panel's verifier recomputes.

use postgres::{Client, GenericClient};
use serde_json::Value;

use crate::auth;
use crate::codec;
use crate::db;
use crate::http::Answer;
use crate::json;

pub struct Entry<'a> {
    pub verb: &'a str,
    pub entity: &'a str,
    pub entity_id: Option<String>,
    pub before: Option<Value>,
    pub after: Option<Value>,
}

/// `ip` is `local` because a request without the proxy's trust marker names no caller — the same
/// fallback the panel's `resolveForwardedAddress` uses.
const LOCAL_ADDRESS: &str = "local";

pub fn record(
    client: &mut Client,
    claim: &str,
    session: &auth::Session,
    entry: &Entry<'_>,
) -> Result<(), Answer> {
    let session_id = auth::fingerprint(&session.token);
    let mut transaction = db::as_actor(client, claim).map_err(|_| db::failure())?;
    let previous = previous_hash(&mut transaction).map_err(|_| db::failure())?;
    let payload = serde_json::json!({
        "actor_id": session.admin_id,
        "after_values": entry.after,
        "before_values": entry.before,
        "entity": entry.entity,
        "entity_id": entry.entity_id,
        "ip": LOCAL_ADDRESS,
        "reason": Value::Null,
        "result": "success",
        "session_id": session_id,
        "verb": entry.verb,
    });
    let canonical = json::canonical(&payload);
    let entry_hash = codec::sha256_hex(
        format!("{}|{canonical}", previous.clone().unwrap_or_default()).as_bytes(),
    );
    let before = entry.before.as_ref().map(json::canonical);
    let after = entry.after.as_ref().map(json::canonical);
    let params: &[&(dyn postgres::types::ToSql + Sync)] = &[
        &session.admin_id,
        &entry.verb,
        &entry.entity,
        &entry.entity_id,
        &before,
        &after,
        &LOCAL_ADDRESS,
        &session_id,
        &"success",
        &entry_hash,
        &previous,
    ];
    transaction
        .execute(
            "INSERT INTO audit_log (actor_id, verb, entity, entity_id, before_values, \
             after_values, ip, session_id, result, entry_hash, prev_hash) \
             VALUES ($1, $2, $3, $4, $5::text::jsonb, $6::text::jsonb, $7, $8, $9, $10, $11)",
            params,
        )
        .map_err(|_| db::failure())?;
    transaction.commit().map_err(|_| db::failure())
}

fn previous_hash(client: &mut impl GenericClient) -> Result<Option<String>, postgres::Error> {
    let rows = client.query(
        "SELECT entry_hash FROM audit_log ORDER BY id DESC LIMIT 1",
        &[],
    )?;
    Ok(rows.first().and_then(|row| row.get::<_, Option<String>>(0)))
}
