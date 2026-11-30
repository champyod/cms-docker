use std::collections::HashMap;
use std::net::SocketAddr;

use axum::extract::{ConnectInfo, Form, State};
use axum::http::{header, HeaderMap};
use axum::response::{IntoResponse, Redirect, Response};

use crate::auth::counter::Counter;
use crate::auth::{captcha, lockout, password, session};
use crate::config::CaptchaProvider;
use crate::http::{refuse, Refusal};
use crate::store::{
    load_admin_permissions, load_admin_user, sessions, touch_last_login, AdminUser,
    RANKING_READ_PERMISSION,
};
use crate::AppState;

use super::gate::client_address;
use super::throttle::{self, Throttle};

/// The path a failed sign-in is recorded against; the page and its POST share it.
const LOGIN_PATH: &str = "/login";

/// The request facts one failure records beside the count.
struct AttemptFacts<'a> {
    username: &'a str,
    address: &'a str,
    ua: Option<&'a str>,
}

/// Refuses when the console cannot count failures or sign a session: both are
/// prerequisites for a login that means anything, and neither has a safe fallback.
pub async fn submit(
    State(state): State<AppState>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Form(fields): Form<HashMap<String, String>>,
) -> Response {
    let username = field(&fields, "username");
    let password = field(&fields, "password");
    if username.is_empty() || password.is_empty() {
        return Redirect::to("/login?error=empty").into_response();
    }
    let address = client_address(&headers, peer.ip(), &state.config().trusted_proxies);
    let account_key = lockout::account_key(&username, &address);
    let address_key = lockout::address_key(&address);
    let username_within_limit = lockout::username_within_limit(&username);
    let counter = state.counter();
    let standing = match counter {
        Some(counter) => {
            match standing(
                counter,
                username_within_limit.then_some(account_key.as_str()),
                &address_key,
            )
            .await
            {
                Ok(standing) => standing,
                Err(error) => return refuse(&error),
            }
        }
        None => Throttle::Allow,
    };
    if standing == Throttle::Lock {
        return throttle::lockout_response();
    }
    // The challenge is verified before the credential comparison: a token that does not
    // verify ends the attempt here, so no password is ever compared behind it (F-202).
    if (state.config().captcha.enabled || standing == Throttle::Challenge)
        && !challenge_verified(&state, &fields, &address).await
    {
        return Redirect::to("/login?error=challenge").into_response();
    }
    let Some(counter) = counter else {
        return refuse("the failure counters are unreachable, so no login is accepted");
    };
    let Some(secret) = state.config().session_secret.clone() else {
        return refuse("no RANKING_SESSION_SECRET is configured");
    };
    let facts = AttemptFacts {
        username: &username,
        address: &address,
        ua: headers
            .get(header::USER_AGENT)
            .and_then(|value| value.to_str().ok()),
    };
    if !username_within_limit {
        record_failure(counter, None, &address_key, &facts).await;
        eprintln!("cms-ranking: refused oversized username from {address}");
        return Redirect::to("/login?error=credentials").into_response();
    }
    match authenticate(&state, &username, &password).await {
        Ok(Some(user)) => accept(&state, counter, &secret, user, &account_key, &address_key).await,
        Ok(None) => {
            record_failure(counter, Some(&account_key), &address_key, &facts).await;
            Redirect::to("/login?error=credentials").into_response()
        }
        Err(refusal) => refusal.response(),
    }
}

/// Verifies the presented challenge and answers whether the attempt may continue. A
/// console with the challenge switched off accepts, because that switch is the
/// deployment's own choice; an enabled challenge that cannot be verified refuses,
/// because a check nobody can pass is not a check.
async fn challenge_verified(
    state: &AppState,
    fields: &HashMap<String, String>,
    address: &str,
) -> bool {
    let config = &state.config().captcha;
    if !config.enabled {
        return true;
    }
    let requested = fields
        .get("captchaProvider")
        .and_then(|name| CaptchaProvider::parse(name))
        .or_else(|| config.active().map(|(provider, _)| provider));
    let token = requested
        .map(|provider| captcha_token(fields, provider))
        .unwrap_or_default();
    captcha::verify(
        config,
        state.http(),
        &token,
        Some(address),
        requested,
        state.counter(),
    )
    .await
    .is_ok()
}

async fn authenticate(
    state: &AppState,
    username: &str,
    password: &str,
) -> Result<Option<AdminUser>, Refusal> {
    let Some(db) = state.db() else {
        return Err(Refusal("no database is configured".to_string()));
    };
    let user = load_admin_user(db.pool(), username)
        .await
        .map_err(|error| Refusal(error.to_string()))?;
    let Some(user) = user else {
        return Ok(None);
    };
    match password::verify(&user.authentication, password) {
        Ok(true) => {}
        // A malformed stored row is not a wrong password, but the caller must not learn
        // that: it takes the same generic refusal and the same failure counter, while the
        // reason is kept for the operator in the service log.
        Err(error) => {
            eprintln!(
                "cms-ranking: unusable stored credential for admin {}: {error}",
                user.id
            );
            return Ok(None);
        }
        Ok(false) => return Ok(None),
    }
    let permissions = load_admin_permissions(db.pool(), user.id)
        .await
        .map_err(|error| Refusal(error.to_string()))?;
    // An admin without the ranking key is refused exactly like a wrong password: the
    // account exists, and saying so would confirm it to a prober.
    if permissions.has_permission(RANKING_READ_PERMISSION) {
        Ok(Some(user))
    } else {
        Ok(None)
    }
}

async fn accept(
    state: &AppState,
    counter: &Counter,
    secret: &str,
    user: AdminUser,
    account_key: &str,
    address_key: &str,
) -> Response {
    let keys = vec![account_key.to_string(), address_key.to_string()];
    let _ = counter.clear(&keys).await;
    let Some(db) = state.db() else {
        return refuse("no database is configured");
    };
    let _ = touch_last_login(db.pool(), user.id).await;
    let session_id = match session::new_id() {
        Ok(id) => id,
        Err(error) => return refuse(&error.to_string()),
    };
    if let Err(error) = sessions::insert(
        db.pool(),
        &session_id,
        user.id,
        &user.username,
        session::TTL_SECONDS,
    )
    .await
    {
        return refuse(&error.to_string());
    }
    let token = match session::issue(secret, &user.username, &session_id, now()) {
        Ok(token) => token,
        Err(error) => return refuse(&error.to_string()),
    };
    let mut response = Redirect::to("/").into_response();
    if let Ok(value) = session::set_cookie(&token, state.config().cookie_secure).parse() {
        response.headers_mut().append(header::SET_COOKIE, value);
    }
    response
}

async fn standing(
    counter: &Counter,
    account_key: Option<&str>,
    address_key: &str,
) -> Result<Throttle, String> {
    let account = match account_key {
        Some(key) => counter.read(key).await.map_err(|error| error.to_string())?,
        None => None,
    };
    let address = counter
        .read(address_key)
        .await
        .map_err(|error| error.to_string())?;
    Ok(throttle::decide(account, address))
}

async fn record_failure(
    counter: &Counter,
    account_key: Option<&str>,
    address_key: &str,
    facts: &AttemptFacts<'_>,
) {
    let entry = attempt_entry(facts);
    if let Some(account_key) = account_key {
        let _ = counter.record_failure(account_key, lockout::WINDOW).await;
        let _ = counter
            .record_identity(
                &lockout::metadata_key_for(account_key),
                facts.username,
                facts.address,
                lockout::WINDOW,
            )
            .await;
        let _ = counter
            .record_attempt(
                &lockout::attempt_account_key(facts.username, facts.address),
                &entry,
                lockout::WINDOW,
            )
            .await;
    }
    let _ = counter.record_failure(address_key, lockout::WINDOW).await;
    let _ = counter
        .record_attempt(
            &lockout::attempt_address_key(facts.address),
            &entry,
            lockout::WINDOW,
        )
        .await;
}

/// One failed sign-in as the panel reads it: the request facts beside the count.
fn attempt_entry(facts: &AttemptFacts<'_>) -> String {
    serde_json::json!({
        "at": now_ms(),
        "ip": facts.address,
        "surfaceKey": "ranking",
        "path": LOGIN_PATH,
        "ua": facts.ua,
    })
    .to_string()
}

fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|elapsed| elapsed.as_millis() as i64)
        .unwrap_or(0)
}

fn captcha_token(fields: &HashMap<String, String>, provider: CaptchaProvider) -> String {
    let names: [&str; 2] = match provider {
        CaptchaProvider::Turnstile => ["cf-turnstile-response", "captcha"],
        CaptchaProvider::HCaptcha => ["h-captcha-response", "captcha"],
        CaptchaProvider::Recaptcha => ["g-recaptcha-response", "captcha"],
    };
    names
        .iter()
        .find_map(|name| fields.get(*name).cloned())
        .unwrap_or_default()
}

fn field(fields: &HashMap<String, String>, name: &str) -> String {
    fields
        .get(name)
        .map(|value| value.trim())
        .unwrap_or_default()
        .to_string()
}

fn now() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|elapsed| elapsed.as_secs() as i64)
        .unwrap_or(0)
}
