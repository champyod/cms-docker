//! Who may do what: the effective permission set the panel resolves from group membership plus
//! per-admin overrides, never from the admins table's legacy columns.

use std::collections::BTreeSet;

use postgres::{Client, GenericClient};

use crate::auth::Session;
use crate::http::Answer;
use crate::{db, json};

const ALL_PERMISSION: &str = "all:all";
const NEVER_WILDCARDED: &str = "backup:schedule";
pub const UNAUTHORIZED: &str = "{\"success\":false,\"error\":\"Unauthorized\"}";

pub struct Permissions {
    granted: BTreeSet<String>,
}

impl Permissions {
    pub fn has(&self, key: &str) -> bool {
        self.granted.contains(key)
            || (self.granted.contains(ALL_PERMISSION) && self.granted.len() == 1)
    }
}

pub fn unauthorized() -> Answer {
    Answer::json("401 Unauthorized", UNAUTHORIZED.to_owned())
}

pub fn forbidden(key: &str) -> Answer {
    Answer::json(
        "403 Forbidden",
        format!(
            "{{\"success\":false,\"error\":{}}}",
            json::string(&format!("Forbidden: Missing {key} permission"))
        ),
    )
}

/// Which sentence the panel puts in a 403: a route gated by `verifyApiPermission` says `Forbidden:
/// Missing …`, while a route answered by the service layer reports that layer's own `Unauthorized:
/// Missing …` for the same missing permission.
#[derive(Clone, Copy)]
pub enum Wording {
    Route,
    Service,
}

pub fn forbidden_with(key: &str, wording: Wording) -> Answer {
    let prefix = match wording {
        Wording::Route => "Forbidden",
        Wording::Service => "Unauthorized",
    };
    Answer::json(
        "403 Forbidden",
        format!(
            "{{\"success\":false,\"error\":{}}}",
            json::string(&format!("{prefix}: Missing {key} permission"))
        ),
    )
}

/// `verifyApiAuth`: any signed-in caller passes, because the actions behind the route check their own
/// permissions. An unknown or disabled admin is still the 401.
pub fn authenticated(session: &Session, url: &str) -> Result<Permissions, Answer> {
    let mut client = db::connect(url).map_err(|_| db::failure())?;
    load(&mut client, session.admin_id)
}

/// The gate a ported route runs before it reads a body: the caller's permission set, or the answer it
/// gets instead. A route whose granted path is not ported calls this and stops on `Ok`.
pub fn gate(session: &Session, url: &str, key: &str, wording: Wording) -> Result<Permissions, Answer> {
    let mut client = db::connect(url).map_err(|_| db::failure())?;
    let gate = load(&mut client, session.admin_id)?;
    if !gate.has(key) {
        return Err(forbidden_with(key, wording));
    }
    Ok(gate)
}

/// A route whose only ported answer is its refusal: the gate runs before the body, as the panel's does,
/// so a caller without the key gets its 403 whether or not a body was sent. A caller that holds the key
/// falls through, because the granted path is a service call this relay has not ported and no answer is
/// invented for it.
pub fn refuse_only(session: &Session, url: &str, key: &str, wording: Wording) -> Option<Answer> {
    match gate(session, url, key, wording) {
        Ok(_) => None,
        Err(answer) => Some(answer),
    }
}

/// `getFreshPermissions` for a signed-in request: a 401 when the session names no enabled admin,
/// the effective set otherwise, and the generic 500 when the database refuses the read.
pub fn load(client: &mut Client, admin_id: i32) -> Result<Permissions, Answer> {
    let claimed = db::admin_claim(admin_id);
    let mut transaction = db::as_actor(client, &claimed).map_err(|_| db::failure())?;
    let granted = match resolve(&mut transaction, admin_id) {
        Ok(Some(granted)) => granted,
        Ok(None) => return Err(unauthorized()),
        Err(_) => return Err(db::failure()),
    };
    if transaction.commit().is_err() {
        return Err(db::failure());
    }
    Ok(Permissions { granted })
}

impl Permissions {
    /// `verifyApiPermission`'s second half: the key, or the panel's 403 naming it.
    pub fn require(&self, key: &str) -> Result<(), Answer> {
        if self.has(key) {
            return Ok(());
        }
        Err(forbidden(key))
    }
}
/// `getFreshPermissions`: `None` is an unknown or disabled admin, which fails closed as a 401.
fn resolve(
    client: &mut impl GenericClient,
    admin_id: i32,
) -> Result<Option<BTreeSet<String>>, postgres::Error> {
    let admin = client.query("SELECT enabled FROM admins WHERE id = $1", &[&admin_id])?;
    let Some(row) = admin.first() else {
        return Ok(None);
    };
    let enabled: Option<bool> = row.get(0);
    if !enabled.unwrap_or(false) {
        return Ok(None);
    }
    let group_keys = client.query(
        "SELECT p.key FROM admin_groups ag \
           JOIN group_permissions gp ON gp.group_id = ag.group_id \
           JOIN permissions p ON p.id = gp.permission_id \
         WHERE ag.admin_id = $1",
        &[&admin_id],
    )?;
    let overrides = client.query(
        "SELECT p.key, o.effect FROM admin_permission_overrides o \
           JOIN permissions p ON p.id = o.permission_id \
         WHERE o.admin_id = $1",
        &[&admin_id],
    )?;
    let mut granted: BTreeSet<String> = group_keys
        .iter()
        .map(|row| row.get::<_, String>(0))
        .collect();
    let mut denied: BTreeSet<String> = BTreeSet::new();
    let mut allowed: Vec<String> = Vec::new();
    for row in &overrides {
        let key: String = row.get(0);
        let effect: String = row.get(1);
        if effect == "allow" {
            allowed.push(key);
        } else {
            denied.insert(key);
        }
    }
    for key in allowed {
        granted.insert(key);
    }
    if granted.contains(ALL_PERMISSION) && !denied.contains(ALL_PERMISSION) {
        for row in client.query("SELECT key FROM permissions", &[])? {
            let key: String = row.get(0);
            if key != NEVER_WILDCARDED {
                granted.insert(key);
            }
        }
    } else {
        granted.remove(ALL_PERMISSION);
    }
    for key in denied {
        granted.remove(&key);
    }
    Ok(Some(granted))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_refusal_names_the_layer_that_wrote_it() {
        assert_eq!(
            forbidden_with("task:read", Wording::Route).body,
            b"{\"success\":false,\"error\":\"Forbidden: Missing task:read permission\"}"
        );
        assert_eq!(
            forbidden_with("task:read", Wording::Service).body,
            b"{\"success\":false,\"error\":\"Unauthorized: Missing task:read permission\"}"
        );
    }
}
