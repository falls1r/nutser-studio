use crate::accounts::AccountService;
use crate::auth;
use crate::error::{ApiError, ApiResult};
use std::io::{BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread::{self, JoinHandle};
use std::time::Duration;

/// Local HTTP API for the game. The game receives only the address, a one-time key
/// and the session token — never the database connection string.
pub struct GameApi {
    pub url: String,
    pub key: String,
    stop: Arc<AtomicBool>,
    handle: Option<JoinHandle<()>>,
}

impl GameApi {
    pub fn stop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
        if let Some(handle) = self.handle.take() {
            let _ = handle.join();
        }
    }
}

impl Drop for GameApi {
    fn drop(&mut self) {
        self.stop();
    }
}

pub fn start(accounts: Arc<AccountService>, game_name: String) -> ApiResult<GameApi> {
    let listener = TcpListener::bind(("127.0.0.1", 0))
        .map_err(|error| ApiError::internal("api bind", error))?;
    listener
        .set_nonblocking(true)
        .map_err(|error| ApiError::internal("api nonblocking", error))?;
    let port = listener
        .local_addr()
        .map_err(|error| ApiError::internal("api address", error))?
        .port();

    let key = auth::random_token(24);
    let stop = Arc::new(AtomicBool::new(false));
    let thread_stop = Arc::clone(&stop);
    let thread_key = key.clone();

    let handle = thread::spawn(move || {
        while !thread_stop.load(Ordering::Relaxed) {
            match listener.accept() {
                Ok((stream, _)) => {
                    let _ = serve(stream, &accounts, &thread_key, &game_name);
                }
                Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => {
                    thread::sleep(Duration::from_millis(120));
                }
                Err(_) => break,
            }
        }
    });

    Ok(GameApi {
        url: format!("http://127.0.0.1:{port}"),
        key,
        stop,
        handle: Some(handle),
    })
}

fn serve(
    mut stream: TcpStream,
    accounts: &AccountService,
    key: &str,
    game_name: &str,
) -> std::io::Result<()> {
    stream.set_read_timeout(Some(Duration::from_secs(2)))?;
    stream.set_write_timeout(Some(Duration::from_secs(2)))?;

    let mut reader = BufReader::new(stream.try_clone()?);
    let mut head = Vec::with_capacity(1024);
    let mut chunk = [0u8; 1024];
    let header_end = loop {
        let read = reader.read(&mut chunk)?;
        if read == 0 {
            break None;
        }
        head.extend_from_slice(&chunk[..read]);
        if let Some(position) = head.windows(4).position(|window| window == b"\r\n\r\n") {
            break Some(position + 4);
        }
        if head.len() > 16_384 {
            break None;
        }
    };
    let Some(header_end) = header_end else {
        return respond(
            &mut stream,
            "400 Bad Request",
            r#"{"error":"bad_request"}"#,
        );
    };

    let text = String::from_utf8_lossy(&head[..header_end]);
    let mut lines = text.lines();
    let mut request = lines.next().unwrap_or_default().split_whitespace();
    let method = request.next().unwrap_or_default();
    let path = request
        .next()
        .unwrap_or_default()
        .split('?')
        .next()
        .unwrap_or_default();

    let mut headers = Vec::new();
    for line in lines {
        if let Some((name, value)) = line.split_once(':') {
            headers.push((name.trim().to_ascii_lowercase(), value.trim().to_string()));
        }
    }

    let content_length = header_value(&headers, "content-length")
        .and_then(|value| value.parse::<usize>().ok())
        .unwrap_or(0);
    if content_length > 262_144 {
        return respond(
            &mut stream,
            "413 Payload Too Large",
            r#"{"error":"payload_too_large"}"#,
        );
    }
    let mut body = head[header_end..].to_vec();
    if body.len() < content_length {
        let mut rest = vec![0u8; content_length - body.len()];
        reader.read_exact(&mut rest)?;
        body.extend_from_slice(&rest);
    }
    body.truncate(content_length);

    let supplied_key = header_value(&headers, "x-nutser-key").unwrap_or_default();
    let key_ok = secure_eq(supplied_key, key);
    let token = bearer_token(&headers);

    match (method, path) {
        ("GET", "/health") => respond(&mut stream, "200 OK", r#"{"status":"ok"}"#),
        ("GET", "/v1/session") => {
            if !key_ok {
                return respond(&mut stream, "401 Unauthorized", r#"{"error":"unauthorized"}"#);
            }
            let Some(token) = token else {
                return respond(&mut stream, "401 Unauthorized", r#"{"error":"unauthorized"}"#);
            };
            match accounts.lookup_session(token) {
                Ok((user, expires_at)) => {
                    let body = serde_json::json!({
                        "id": user.id,
                        "username": user.username,
                        "displayName": user.display_name,
                        "emailVerified": user.email_verified,
                        "expiresAt": expires_at,
                        "game": game_name,
                    })
                    .to_string();
                    respond(&mut stream, "200 OK", &body)
                }
                Err(error) if error.code == "unauthorized" => {
                    respond(&mut stream, "401 Unauthorized", r#"{"error":"unauthorized"}"#)
                }
                Err(_) => respond(
                    &mut stream,
                    "503 Service Unavailable",
                    r#"{"error":"temporarily_unavailable"}"#,
                ),
            }
        }
        ("GET", "/v1/game/profile") => {
            if !key_ok {
                return respond(&mut stream, "401 Unauthorized", r#"{"error":"unauthorized"}"#);
            }
            let Some(token) = token else {
                return respond(&mut stream, "401 Unauthorized", r#"{"error":"unauthorized"}"#);
            };
            match accounts.game_profile(token) {
                Ok(Some(payload)) => respond(&mut stream, "200 OK", &payload),
                Ok(None) => respond(&mut stream, "404 Not Found", r#"{"error":"not_found"}"#),
                Err(error) if error.code == "unauthorized" => {
                    respond(&mut stream, "401 Unauthorized", r#"{"error":"unauthorized"}"#)
                }
                Err(_) => respond(
                    &mut stream,
                    "503 Service Unavailable",
                    r#"{"error":"temporarily_unavailable"}"#,
                ),
            }
        }
        ("PUT", "/v1/game/profile") | ("POST", "/v1/game/profile") => {
            if !key_ok {
                return respond(&mut stream, "401 Unauthorized", r#"{"error":"unauthorized"}"#);
            }
            let Some(token) = token else {
                return respond(&mut stream, "401 Unauthorized", r#"{"error":"unauthorized"}"#);
            };
            let payload = String::from_utf8_lossy(&body).to_string();
            match accounts.save_game_profile(token, &payload) {
                Ok(()) => respond(&mut stream, "204 No Content", ""),
                Err(error) if error.code == "unauthorized" => {
                    respond(&mut stream, "401 Unauthorized", r#"{"error":"unauthorized"}"#)
                }
                Err(error) if error.code == "validation" => respond(
                    &mut stream,
                    "400 Bad Request",
                    r#"{"error":"invalid_profile"}"#,
                ),
                Err(error) if error.code == "conflict" => respond(
                    &mut stream,
                    "409 Conflict",
                    r#"{"error":"profile_account_mismatch"}"#,
                ),
                Err(_) => respond(
                    &mut stream,
                    "503 Service Unavailable",
                    r#"{"error":"temporarily_unavailable"}"#,
                ),
            }
        }
        (_, "/v1/session") | (_, "/v1/game/profile") => {
            respond(&mut stream, "405 Method Not Allowed", r#"{"error":"method_not_allowed"}"#)
        }
        _ => respond(&mut stream, "404 Not Found", r#"{"error":"not_found"}"#),
    }
}

fn bearer_token(headers: &[(String, String)]) -> Option<&str> {
    let authorization = header_value(headers, "authorization")?;
    authorization
        .strip_prefix("Bearer ")
        .or_else(|| authorization.strip_prefix("bearer "))
        .map(str::trim)
        .filter(|value| !value.is_empty())
}

fn header_value<'a>(headers: &'a [(String, String)], name: &str) -> Option<&'a str> {
    headers
        .iter()
        .find(|(header_name, _)| header_name == name)
        .map(|(_, value)| value.as_str())
}

fn secure_eq(first: &str, second: &str) -> bool {    let first = first.as_bytes();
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

fn respond(stream: &mut TcpStream, status: &str, body: &str) -> std::io::Result<()> {
    let response = format!(
        "HTTP/1.1 {status}\r\n\
         Content-Type: application/json; charset=utf-8\r\n\
         Content-Length: {}\r\n\
         Cache-Control: no-store\r\n\
         Pragma: no-cache\r\n\
         Connection: close\r\n\
         X-Content-Type-Options: nosniff\r\n\
         \r\n\
         {body}",
        body.len()
    );
    stream.write_all(response.as_bytes())?;
    stream.flush()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::auth;
    use crate::auth::ChallengeStore;
    use crate::db::Database;
    use std::io::Read;
    use std::path::PathBuf;

    fn temp_db() -> PathBuf {
        let path = std::env::temp_dir().join(format!(
            "nutser-api-{}.db",
            auth::random_token(6)
        ));
        path
    }

    fn request(url: &str, key: Option<&str>, token: Option<&str>) -> String {
        send(url, "GET", "/v1/session", key, token, None)
    }

    fn send(
        url: &str,
        method: &str,
        path: &str,
        key: Option<&str>,
        token: Option<&str>,
        body: Option<&str>,
    ) -> String {
        let address = url.strip_prefix("http://").unwrap();
        let mut stream = TcpStream::connect(address).unwrap();
        let mut request =
            format!("{method} {path} HTTP/1.1\r\nHost: {address}\r\nConnection: close\r\n");
        if let Some(key) = key {
            request.push_str(&format!("X-Nutser-Key: {key}\r\n"));
        }
        if let Some(token) = token {
            request.push_str(&format!("Authorization: Bearer {token}\r\n"));
        }
        if let Some(body) = body {
            request.push_str(&format!("Content-Length: {}\r\n", body.len()));
        }
        request.push_str("\r\n");
        if let Some(body) = body {
            request.push_str(body);
        }
        stream.write_all(request.as_bytes()).unwrap();
        let mut response = String::new();
        stream.read_to_string(&mut response).unwrap();
        response
    }

    #[test]
    fn validates_session_over_local_api() {
        let path = temp_db();
        let db = Arc::new(Database::sqlite(&path).unwrap());
        let hash = auth::hash_password("Nutser2026!").unwrap();
        let user_id = db
            .insert_user("apiuser", "api@nutser.gg", &hash, "SECRET")
            .unwrap();
        let (token, _) = db.create_session(user_id, false).unwrap();
        let accounts = Arc::new(AccountService::Local {
            db: Arc::clone(&db),
            challenges: Arc::new(ChallengeStore::default()),
            email: crate::profile::EmailConfig::default(),
            game_name: "Test Game".to_string(),
        });

        let mut api = start(Arc::clone(&accounts), "Test Game".to_string()).unwrap();
        let unauthorized = request(&api.url, Some("wrong"), Some(&token));
        assert!(unauthorized.starts_with("HTTP/1.1 401"));

        let response = request(&api.url, Some(&api.key), Some(&token));
        assert!(response.starts_with("HTTP/1.1 200"));
        assert!(response.contains("\"username\":\"apiuser\""));
        assert!(response.contains("\"game\":\"Test Game\""));
        assert!(!response.contains("password"));

        api.stop();
        drop(accounts);
        drop(db);
        let _ = std::fs::remove_file(path);
    }

    #[test]
    fn stores_game_profile_in_accounts_db() {
        let path = temp_db();
        let db = Arc::new(Database::sqlite(&path).unwrap());
        let hash = auth::hash_password("Nutser2026!").unwrap();
        let user_id = db
            .insert_user("statsuser", "stats@nutser.gg", &hash, "SECRET")
            .unwrap();
        let (token, _) = db.create_session(user_id, false).unwrap();
        let accounts = Arc::new(AccountService::Local {
            db: Arc::clone(&db),
            challenges: Arc::new(ChallengeStore::default()),
            email: crate::profile::EmailConfig::default(),
            game_name: "Test Game".to_string(),
        });
        let mut api = start(Arc::clone(&accounts), "Test Game".to_string()).unwrap();

        let payload = r#"{"schema":1,"mmr":2222,"stats":{"matches":9,"kills":90}}"#;
        let unauthorized = send(
            &api.url,
            "PUT",
            "/v1/game/profile",
            None,
            Some(&token),
            Some(payload),
        );
        assert!(unauthorized.starts_with("HTTP/1.1 401"));

        let foreign = send(
            &api.url,
            "PUT",
            "/v1/game/profile",
            Some(&api.key),
            Some(&token),
            Some(r#"{"user_id":999,"mmr":5000}"#),
        );
        assert!(foreign.starts_with("HTTP/1.1 409"), "{foreign}");

        let saved = send(
            &api.url,
            "PUT",
            "/v1/game/profile",
            Some(&api.key),
            Some(&token),
            Some(payload),
        );
        assert!(saved.starts_with("HTTP/1.1 204"), "{saved}");

        let loaded = send(
            &api.url,
            "GET",
            "/v1/game/profile",
            Some(&api.key),
            Some(&token),
            None,
        );
        assert!(loaded.starts_with("HTTP/1.1 200"), "{loaded}");
        assert!(loaded.contains("\"mmr\":2222"), "{loaded}");

        let stored = db.load_game_stats(user_id).unwrap().unwrap();
        let value: serde_json::Value = serde_json::from_str(&stored).unwrap();
        assert_eq!(value["mmr"], 2222);

        api.stop();
        drop(accounts);
        drop(db);
        let _ = std::fs::remove_file(path);
    }
}

