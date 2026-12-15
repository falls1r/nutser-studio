use crate::accounts::AccountService;
use crate::auth::ChallengeStore;
use crate::db::{Database, DatabaseConfig, DatabaseKind};
use crate::error::ApiError;
use crate::models::*;
use crate::profile::EmailConfig;
use serde::de::DeserializeOwned;
use serde_json::json;
use std::io::Read;
use std::path::Path;
use std::sync::Arc;
use tiny_http::{Header, Method, Request, Response, Server, StatusCode};

/// Standalone Nutser account server.
///
/// Run:
///   NUTSER_DB_KIND=postgres
///   NUTSER_DB_URL=postgres://nutser_app:...@127.0.0.1/nutser
///   NUTSER_SERVER_BIND=127.0.0.1:8787
///   cargo run --bin nutser-server --release
///
/// HTTPS is terminated by Caddy/Nginx in front of this process.
pub fn run() -> Result<(), Box<dyn std::error::Error>> {
    let bind = std::env::var("NUTSER_SERVER_BIND")
        .unwrap_or_else(|_| "127.0.0.1:8787".to_string());
    let database_config = database_config_from_env();
    if database_config.kind == DatabaseKind::Sqlite {
        let path = database_config.sqlite_path.trim();
        let path = if path.is_empty() {
            Path::new("data/nutser.db")
        } else {
            Path::new(path)
        };
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
    }

    let database = Database::connect(&database_config, Some(Path::new("data/nutser.db")))?;
    let email = email_from_env();
    let game_name =
        std::env::var("NUTSER_GAME_NAME").unwrap_or_else(|_| "Nutser".to_string());
    let accounts = Arc::new(AccountService::Local {
        db: Arc::new(database),
        challenges: Arc::new(ChallengeStore::default()),
        email,
        game_name,
    });

    let server = Server::http(&bind)
        .map_err(|error| std::io::Error::other(format!("failed to bind {bind}: {error}")))?;
    println!(
        "Nutser auth server listening on http://{bind} · DB: {}",
        database_config.kind.label()
    );
    println!("Database and SMTP secrets are read only from the server environment.");

    for request in server.incoming_requests() {
        if let Err(error) = handle(request, &accounts) {
            eprintln!("[nutser-server] {error}");
        }
    }
    Ok(())
}

fn handle(mut request: Request, accounts: &AccountService) -> Result<(), Box<dyn std::error::Error>> {
    let method = request.method().clone();
    let path = request
        .url()
        .split('?')
        .next()
        .unwrap_or_default()
        .to_string();
    let token = bearer(&request);
    let admin = header_value(request.headers(), "x-nutser-admin");
    let mut body = Vec::new();
    request.as_reader().take(262_144).read_to_end(&mut body)?;

    let result = route(
        &method,
        &path,
        token.as_deref(),
        admin.as_deref(),
        &body,
        accounts,
    );
    match result {
        Ok(value) => respond(request, 200, value)?,
        Err(error) => {
            let status = status_for(&error);
            respond(
                request,
                status,
                json!({ "code": error.code, "message": error.message }),
            )?;
        }
    }
    Ok(())
}

fn route(
    method: &Method,
    path: &str,
    token: Option<&str>,
    admin: Option<&str>,
    body: &[u8],
    accounts: &AccountService,
) -> Result<serde_json::Value, ApiError> {
    match (method, path) {
        (Method::Get, "/health") | (Method::Get, "/v1/health") => Ok(json!({
            "status": "ok",
            "service": "nutser-auth"
        })),
        (Method::Post, "/v1/register") => {
            to_json(accounts.register(parse(body)?)?)
        }
        (Method::Post, "/v1/login") => {
            to_json(accounts.login(parse(body)?)?)
        }
        (Method::Post, "/v1/verify-totp") => {
            to_json(accounts.verify_totp(parse(body)?)?)
        }
        (Method::Get, "/v1/session") => {
            let token = require_token(token)?;
            to_json(accounts.restore_session(token)?)
        }
        (Method::Post, "/v1/logout") => {
            let token = require_token(token)?;
            accounts.logout(token)?;
            Ok(json!({ "ok": true }))
        }
        (Method::Get, "/v1/dashboard") => {
            let token = require_token(token)?;
            to_json(accounts.snapshot(token, 6)?)
        }
        (Method::Get, "/v1/game/profile") => {
            let token = require_token(token)?;
            match accounts.game_profile(token)? {
                Some(payload) => serde_json::from_str(&payload)
                    .map_err(|error| ApiError::internal("game profile", error)),
                None => Err(ApiError::not_found("The game profile has not been created yet.")),
            }
        }
        (Method::Put, "/v1/game/profile") | (Method::Post, "/v1/game/profile") => {
            let token = require_token(token)?;
            let payload = String::from_utf8_lossy(body).to_string();
            accounts.save_game_profile(token, &payload)?;
            Ok(json!({ "ok": true }))
        }
        (Method::Patch, "/v1/profile") => {
            let token = require_token(token)?;
            to_json(accounts.update_profile(token, parse(body)?)?)
        }
        (Method::Post, "/v1/password") => {
            let token = require_token(token)?;
            accounts.change_password(token, parse(body)?)?;
            Ok(json!({ "ok": true }))
        }
        (Method::Post, "/v1/totp/setup") => {
            let token = require_token(token)?;
            to_json(accounts.start_totp_setup(token)?)
        }
        (Method::Post, "/v1/totp/confirm") => {
            let token = require_token(token)?;
            to_json(accounts.confirm_totp_setup(token, parse(body)?)?)
        }
        (Method::Post, "/v1/totp/disable") => {
            let token = require_token(token)?;
            to_json(accounts.disable_totp(token, parse(body)?)?)
        }
        (Method::Post, "/v1/email/start") => {
            let token = require_token(token)?;
            to_json(accounts.start_email_verification(token)?)
        }
        (Method::Post, "/v1/email/confirm") => {
            let token = require_token(token)?;
            to_json(accounts.confirm_email(token, parse(body)?)?)
        }
        (Method::Post, "/v1/activity") => {
            let token = require_token(token)?;
            let payload: ActivityPayload = parse(body)?;
            accounts.record_activity(token, &payload.kind, &payload.title, &payload.detail)?;
            Ok(json!({ "ok": true }))
        }
        (Method::Get, "/v1/access") => {
            let token = require_token(token)?;
            to_json(AccessListDto {
                games: accounts.entitlements(token)?,
            })
        }
        (Method::Post, "/v1/access/grant") => {
            let expected = std::env::var("NUTSER_ADMIN_TOKEN").unwrap_or_default();
            let supplied = admin.unwrap_or_default();
            if expected.is_empty() || !secure_eq(supplied, &expected) {
                return Err(ApiError::unauthorized("Invalid administrator key."));
            }
            let payload: GrantAccessPayload = parse(body)?;
            let AccountService::Local { db, .. } = accounts else {
                return Err(ApiError::internal("access", "remote account service"));
            };
            let user = db
                .find_user(payload.username.trim())?
                .ok_or_else(|| ApiError::not_found("User not found."))?;
            if payload.allow {
                db.grant_game(user.id, payload.game_id.trim())?;
                db.activity(
                    user.id,
                    "account",
                    "Game access granted",
                    payload.game_id.trim(),
                )?;
            } else {
                db.revoke_game(user.id, payload.game_id.trim())?;
                db.activity(
                    user.id,
                    "account",
                    "Game access revoked",
                    payload.game_id.trim(),
                )?;
            }
            Ok(json!({ "ok": true }))
        }
        _ => Err(ApiError::not_found("API method not found.")),
    }
}

fn parse<T: DeserializeOwned>(body: &[u8]) -> Result<T, ApiError> {
    serde_json::from_slice(body)
        .map_err(|_| ApiError::validation("Invalid JSON in request."))
}

fn to_json<T: serde::Serialize>(value: T) -> Result<serde_json::Value, ApiError> {
    serde_json::to_value(value).map_err(|error| ApiError::internal("server json", error))
}

fn require_token(token: Option<&str>) -> Result<&str, ApiError> {
    token
        .filter(|value| !value.trim().is_empty())
        .ok_or_else(|| ApiError::unauthorized("Account sign-in required."))
}

fn bearer(request: &Request) -> Option<String> {
    request
        .headers()
        .iter()
        .find(|header| header.field.equiv("Authorization"))
        .and_then(|header| header.value.as_str().strip_prefix("Bearer "))
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_string)
}

fn header_value(headers: &[tiny_http::Header], name: &str) -> Option<String> {
    headers
        .iter()
        .find(|header| header.field.to_string().eq_ignore_ascii_case(name))
        .map(|header| header.value.as_str().trim().to_string())
        .filter(|value| !value.is_empty())
}

fn secure_eq(first: &str, second: &str) -> bool {
    let first = first.as_bytes();
    let second = second.as_bytes();
    if first.len() != second.len() {
        return false;
    }
    first
        .iter()
        .zip(second)
        .fold(0u8, |acc, (left, right)| acc | (left ^ right))
        == 0
}

fn status_for(error: &ApiError) -> u16 {
    match error.code {
        "unauthorized" => 401,
        "conflict" => 409,
        "not_found" => 404,
        "too_many_requests" | "too_many_attempts" | "email_cooldown" => 429,
        "internal_error" => 500,
        _ => 400,
    }
}

fn respond(
    request: Request,
    status: u16,
    body: serde_json::Value,
) -> Result<(), Box<dyn std::error::Error>> {
    let body = serde_json::to_string(&body)?;
    let response = Response::from_string(body)
        .with_status_code(StatusCode(status))
        .with_header(
            Header::from_bytes("Content-Type", "application/json; charset=utf-8")
                .map_err(|_| std::io::Error::other("invalid header"))?,
        )
        .with_header(
            Header::from_bytes("Cache-Control", "no-store")
                .map_err(|_| std::io::Error::other("invalid header"))?,
        )
        .with_header(
            Header::from_bytes("X-Content-Type-Options", "nosniff")
                .map_err(|_| std::io::Error::other("invalid header"))?,
        );
    request.respond(response)?;
    Ok(())
}

fn database_config_from_env() -> DatabaseConfig {
    let kind = match std::env::var("NUTSER_DB_KIND")
        .unwrap_or_else(|_| "sqlite".to_string())
        .to_lowercase()
        .as_str()
    {
        "postgres" | "postgresql" => DatabaseKind::Postgres,
        "mysql" | "mariadb" => DatabaseKind::Mysql,
        _ => DatabaseKind::Sqlite,
    };
    DatabaseConfig {
        kind,
        sqlite_path: std::env::var("NUTSER_DB_PATH").unwrap_or_default(),
        url: std::env::var("NUTSER_DB_URL").unwrap_or_default(),
    }
}

fn email_from_env() -> EmailConfig {
    let port = std::env::var("NUTSER_SMTP_PORT")
        .ok()
        .and_then(|value| value.parse().ok())
        .unwrap_or(587);
    EmailConfig {
        smtp_host: std::env::var("NUTSER_SMTP_HOST").unwrap_or_default(),
        smtp_port: port,
        smtp_user: std::env::var("NUTSER_SMTP_USER").unwrap_or_default(),
        smtp_password: std::env::var("NUTSER_SMTP_PASSWORD").unwrap_or_default(),
        from_email: std::env::var("NUTSER_SMTP_FROM").unwrap_or_default(),
        from_name: std::env::var("NUTSER_SMTP_FROM_NAME")
            .unwrap_or_else(|_| "Nutser".to_string()),
        security: std::env::var("NUTSER_SMTP_SECURITY")
            .unwrap_or_else(|_| "starttls".to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::auth;

    #[test]
    fn register_and_session_routes_work() {
        let path = std::env::temp_dir().join(format!(
            "nutser-server-test-{}.db",
            auth::random_token(6)
        ));
        let db = Arc::new(Database::sqlite(&path).unwrap());
        let accounts = AccountService::Local {
            db,
            challenges: Arc::new(ChallengeStore::default()),
            email: EmailConfig::default(),
            game_name: "Test Game".to_string(),
        };
        let body = serde_json::to_vec(&RegisterPayload {
            username: "routeuser".to_string(),
            email: "route@nutser.gg".to_string(),
            password: "Nutser2026!".to_string(),
            remember: false,
        })
        .unwrap();

        let value = route(
            &Method::Post,
            "/v1/register",
            None,
            None,
            &body,
            &accounts,
        )
        .unwrap();
        let session: SessionDto = serde_json::from_value(value).unwrap();
        assert_eq!(session.user.username, "routeuser");

        let value = route(
            &Method::Get,
            "/v1/session",
            Some(&session.token),
            None,
            &[],
            &accounts,
        )
        .unwrap();
        let restored: SessionDto = serde_json::from_value(value).unwrap();
        assert_eq!(restored.user.username, "routeuser");

        drop(accounts);
        let _ = std::fs::remove_file(path);
    }
}

