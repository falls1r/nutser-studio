use crate::auth::{
    self, build_setup, check_code, normalize_code, ChallengeKind, ChallengeStore,
};
use crate::db::{now, Database};
use crate::email;
use crate::error::{ApiError, ApiResult};
use crate::models::*;
use crate::profile::EmailConfig;
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use std::sync::Arc;
use std::time::Duration;

const EMAIL_CODE_TTL: i64 = 10 * 60;
const EMAIL_RESEND_AFTER: i64 = 60;
const MAX_EMAIL_ATTEMPTS: i64 = 5;

#[derive(Clone)]
pub enum AccountService {
    Local {
        db: Arc<Database>,
        challenges: Arc<ChallengeStore>,
        email: EmailConfig,
        game_name: String,
    },
    Remote(RemoteApi),
}

impl AccountService {
    pub fn register(&self, payload: RegisterPayload) -> ApiResult<SessionDto> {
        match self {
            Self::Local { db, .. } => local_register(db, payload),
            Self::Remote(api) => api.post("/v1/register", None, &payload),
        }
    }

    pub fn login(&self, payload: LoginPayload) -> ApiResult<LoginResponse> {
        match self {
            Self::Local { db, challenges, .. } => local_login(db, challenges, payload),
            Self::Remote(api) => api.post("/v1/login", None, &payload),
        }
    }

    pub fn verify_totp(&self, payload: VerifyTotpPayload) -> ApiResult<SessionDto> {
        match self {
            Self::Local { db, challenges, .. } => {
                local_verify_totp(db, challenges, payload)
            }
            Self::Remote(api) => api.post("/v1/verify-totp", None, &payload),
        }
    }

    pub fn restore_session(&self, token: &str) -> ApiResult<SessionDto> {
        match self {
            Self::Local { db, .. } => {
                let (user, expires_at) = db.require_user(token)?;
                Ok(SessionDto {
                    token: token.to_string(),
                    expires_at,
                    user: user.dto(),
                })
            }
            Self::Remote(api) => {
                let mut session: SessionDto = api.get("/v1/session", Some(token))?;
                session.token = token.to_string();
                Ok(session)
            }
        }
    }

    pub fn lookup_session(&self, token: &str) -> ApiResult<(UserDto, i64)> {
        match self {
            Self::Local { db, .. } => {
                let (user, expires_at) = db.require_user(token)?;
                Ok((user.dto(), expires_at))
            }
            Self::Remote(api) => {
                let session: SessionDto = api.get("/v1/session", Some(token))?;
                Ok((session.user, session.expires_at))
            }
        }
    }

    pub fn logout(&self, token: &str) -> ApiResult<()> {
        match self {
            Self::Local { db, .. } => db.delete_session(token),
            Self::Remote(api) => api.post_empty("/v1/logout", Some(token), &()),
        }
    }

    pub fn start_totp_setup(&self, token: &str) -> ApiResult<SetupChallengeDto> {
        match self {
            Self::Local {
                db,
                challenges,
                game_name,
                ..
            } => {
                let (user, _) = db.require_user(token)?;
                let secret = auth::generate_secret();
                db.update_totp_secret(user.id, &secret)?;
                let setup = build_setup(&secret, &user.email, game_name)?;
                let (challenge, expires_at) = challenges.issue(
                    user.id,
                    secret,
                    user.email,
                    ChallengeKind::Setup,
                )?;
                Ok(SetupChallengeDto {
                    challenge,
                    expires_at,
                    setup,
                })
            }
            Self::Remote(api) => api.post("/v1/totp/setup", Some(token), &()),
        }
    }

    pub fn confirm_totp_setup(
        &self,
        token: &str,
        payload: ConfirmTotpPayload,
    ) -> ApiResult<UserDto> {
        match self {
            Self::Local { db, challenges, .. } => {
                let (user, _) = db.require_user(token)?;
                let challenge = challenges.get(&payload.challenge)?;
                if challenge.user_id != user.id || challenge.kind != ChallengeKind::Setup {
                    return Err(ApiError::new(
                        "challenge_invalid",
                        "The 2FA setup session does not match the account. Start again.",
                    ));
                }

                let code = normalize_code(&payload.code);
                if code.len() != 6 {
                    return Err(ApiError::validation("Enter the 6-digit code from the app."));
                }
                if !check_code(&challenge.secret, &challenge.account, &code)? {
                    let attempts = challenges.fail(&payload.challenge)?;
                    if attempts >= 5 {
                        return Err(ApiError::new(
                            "too_many_attempts",
                            "Too many incorrect attempts. Start setup again.",
                        ));
                    }
                    return Err(ApiError::new(
                        "invalid_code",
                        format!(
                            "Invalid code. Attempts remaining: {}.",
                            5u8.saturating_sub(attempts)
                        ),
                    ));
                }

                challenges.consume(&payload.challenge)?;
                db.enable_totp(user.id)?;
                db.activity(
                    user.id,
                    "security",
                    "Two-factor authentication active",
                    "Google Authenticator connected",
                )?;
                Ok(db.find_user_by_id(user.id)?.dto())
            }
            Self::Remote(api) => api.post("/v1/totp/confirm", Some(token), &payload),
        }
    }

    pub fn disable_totp(
        &self,
        token: &str,
        payload: DisableTotpPayload,
    ) -> ApiResult<UserDto> {
        match self {
            Self::Local { db, .. } => {
                let (user, _) = db.require_user(token)?;
                if !user.totp_enabled {
                    return Err(ApiError::new(
                        "totp_not_enabled",
                        "Two-factor authentication is already disabled.",
                    ));
                }
                if !auth::verify_password(&payload.password, &user.password_hash) {
                    return Err(ApiError::new("invalid_password", "Incorrect password."));
                }
                db.disable_totp(user.id)?;
                db.activity(
                    user.id,
                    "security",
                    "Two-factor authentication disabled",
                    "Sign-in is now protected by password only",
                )?;
                Ok(db.find_user_by_id(user.id)?.dto())
            }
            Self::Remote(api) => api.post("/v1/totp/disable", Some(token), &payload),
        }
    }

    pub fn start_email_verification(&self, token: &str) -> ApiResult<EmailVerificationStartedDto> {
        match self {
            Self::Local {
                db,
                email,
                game_name,
                ..
            } => local_start_email(db, email, game_name, token),
            Self::Remote(api) => api.post("/v1/email/start", Some(token), &()),
        }
    }

    pub fn confirm_email(
        &self,
        token: &str,
        payload: ConfirmEmailPayload,
    ) -> ApiResult<UserDto> {
        match self {
            Self::Local { db, .. } => local_confirm_email(db, token, payload),
            Self::Remote(api) => api.post("/v1/email/confirm", Some(token), &payload),
        }
    }

    pub fn update_profile(
        &self,
        token: &str,
        payload: UpdateProfilePayload,
    ) -> ApiResult<UserDto> {
        match self {
            Self::Local { db, .. } => local_update_profile(db, token, payload),
            Self::Remote(api) => api.patch("/v1/profile", Some(token), &payload),
        }
    }

    pub fn change_password(
        &self,
        token: &str,
        payload: ChangePasswordPayload,
    ) -> ApiResult<()> {
        match self {
            Self::Local { db, .. } => local_change_password(db, token, payload),
            Self::Remote(api) => api.post_empty("/v1/password", Some(token), &payload),
        }
    }

    pub fn snapshot(&self, token: &str, limit: i64) -> ApiResult<AccountSnapshotDto> {
        match self {
            Self::Local { db, .. } => {
                let (user, _) = db.require_user(token)?;
                Ok(AccountSnapshotDto {
                    user: user.dto(),
                    activity: db.activities(user.id, limit)?,
                    launch_count: db.activity_count(user.id, "game_launch")?,
                    member_since: user.created_at,
                    entitlements: db.game_access(user.id)?,
                })
            }
            Self::Remote(api) => api.get("/v1/dashboard", Some(token)),
        }
    }

    pub fn is_remote(&self) -> bool {
        matches!(self, Self::Remote(_))
    }

    /// Game progress row from the account database, as the game's own JSON.
    pub fn game_profile(&self, token: &str) -> ApiResult<Option<String>> {
        match self {
            Self::Local { db, .. } => {
                let (user, _) = db.require_user(token)?;
                db.load_game_stats(user.id)
            }
            Self::Remote(api) => api.get_text_optional("/v1/game/profile", Some(token)),
        }
    }

    pub fn save_game_profile(&self, token: &str, payload: &str) -> ApiResult<()> {
        // The launcher stores game-owned JSON without interpreting it, but it
        // still refuses garbage and keeps the row bounded.
        let (user, _) = self.lookup_session(token)?;
        let mut value: serde_json::Value = serde_json::from_str(payload)
            .map_err(|_| ApiError::validation("Invalid game profile JSON."))?;
        if !value.is_object() {
            return Err(ApiError::validation("The game profile must be a JSON object."));
        }
        // A stale local cache from a previous account must never be written
        // into the new account. The row owner always comes from the session.
        if let Some(claimed) = value.get("user_id").and_then(|id| id.as_i64()) {
            if claimed != 0 && claimed != user.id {
                return Err(ApiError::conflict(
                    "The profile belongs to another account.",
                ));
            }
        }
        value["user_id"] = serde_json::json!(user.id);
        let payload = serde_json::to_string(&value)
            .map_err(|error| ApiError::internal("game profile", error))?;
        match self {
            Self::Local { db, .. } => db.save_game_stats(user.id, &payload),
            Self::Remote(api) => api.put_raw("/v1/game/profile", Some(token), &payload),
        }
    }

    pub fn entitlements(&self, token: &str) -> ApiResult<Vec<String>> {
        match self {
            Self::Local { db, .. } => {
                let (user, _) = db.require_user(token)?;
                db.game_access(user.id)
            }
            Self::Remote(api) => {
                let access: AccessListDto = api.get("/v1/access", Some(token))?;
                Ok(access.games)
            }
        }
    }

    pub fn record_activity(
        &self,
        token: &str,
        kind: &str,
        title: &str,
        detail: &str,
    ) -> ApiResult<()> {
        match self {
            Self::Local { db, .. } => {
                let (user, _) = db.require_user(token)?;
                db.activity(user.id, kind, title, detail)
            }
            Self::Remote(api) => api.post_empty(
                "/v1/activity",
                Some(token),
                &ActivityPayload {
                    kind: kind.to_string(),
                    title: title.to_string(),
                    detail: detail.to_string(),
                },
            ),        }
    }
}

fn local_register(db: &Database, payload: RegisterPayload) -> ApiResult<SessionDto> {
    let username = auth::normalize_username(&payload.username)?;
    let email = auth::normalize_email(&payload.email)?;
    auth::validate_password(&payload.password)?;

    if db.username_taken(&username)? {
        return Err(ApiError::conflict("This username is already taken."));
    }
    if db.email_taken(&email, None)? {
        return Err(ApiError::conflict("An account with this e-mail already exists."));
    }

    let password_hash = auth::hash_password(&payload.password)?;
    let secret = auth::generate_secret();
    let user_id = db.insert_user(&username, &email, &password_hash, &secret)?;

    db.activity(
        user_id,
        "account",
        "Account created",
        "Welcome to the launcher",
    )?;

    let (token, expires_at) = db.create_session(user_id, payload.remember)?;
    db.activity(
        user_id,
        "login",
        "Launcher sign-in",
        "Account created; 2FA can be enabled in the profile",
    )?;
    let user = db.find_user_by_id(user_id)?;

    Ok(SessionDto {
        token,
        expires_at,
        user: user.dto(),
    })
}

fn local_login(
    db: &Database,
    challenges: &ChallengeStore,
    payload: LoginPayload,
) -> ApiResult<LoginResponse> {
    let identifier = payload.identifier.trim();
    if identifier.is_empty() || payload.password.is_empty() {
        return Err(ApiError::validation("Enter your username and password."));
    }

    let user = match db.find_user(identifier)? {
        Some(user) if auth::verify_password(&payload.password, &user.password_hash) => user,
        _ => {
            return Err(ApiError::new(
                "invalid_credentials",
                "Incorrect username or password.",
            ))
        }
    };

    if user.totp_enabled {
        let secret = user
            .totp_secret
            .clone()
            .ok_or_else(|| ApiError::internal("totp state", "enabled account without a secret"))?;
        let (challenge, expires_at) = challenges.issue(
            user.id,
            secret,
            user.email,
            ChallengeKind::Login,
        )?;
        return Ok(LoginResponse::TotpRequired {
            challenge,
            expires_at,
        });
    }

    let (token, expires_at) = db.create_session(user.id, payload.remember)?;
    db.activity(user.id, "login", "Launcher sign-in", "Confirmed by password")?;
    let user = db.find_user_by_id(user.id)?;
    Ok(LoginResponse::Authenticated {
        session: SessionDto {
            token,
            expires_at,
            user: user.dto(),
        },
    })
}

fn local_verify_totp(
    db: &Database,
    challenges: &ChallengeStore,
    payload: VerifyTotpPayload,
) -> ApiResult<SessionDto> {
    let challenge = challenges.get(&payload.challenge)?;
    if challenge.kind != ChallengeKind::Login {
        return Err(ApiError::new(
            "challenge_invalid",
            "This is a 2FA setup code. Confirm it in the profile.",
        ));
    }
    let code = normalize_code(&payload.code);
    if code.len() != 6 {
        return Err(ApiError::validation("Enter the 6-digit code from the app."));
    }

    if !check_code(&challenge.secret, &challenge.account, &code)? {
        let attempts = challenges.fail(&payload.challenge)?;
        if attempts >= 5 {
            return Err(ApiError::new(
                "too_many_attempts",
                "Too many incorrect attempts. Start signing in again.",
            ));
        }
        return Err(ApiError::new(
            "invalid_code",
            format!(
                "Invalid code. Attempts remaining: {}.",
                5u8.saturating_sub(attempts)
            ),
        ));
    }

    challenges.consume(&payload.challenge)?;
    db.activity(
        challenge.user_id,
        "security",
        "Two-factor authentication active",
        "Sign-in confirmed",
    )?;
    let (token, expires_at) = db.create_session(challenge.user_id, payload.remember)?;
    let user = db.find_user_by_id(challenge.user_id)?;
    db.activity(
        challenge.user_id,
        "login",
        "Launcher sign-in",
        "Confirmed by 2FA code",
    )?;

    Ok(SessionDto {
        token,
        expires_at,
        user: user.dto(),
    })
}

fn local_start_email(
    db: &Database,
    config: &EmailConfig,
    game_name: &str,
    token: &str,
) -> ApiResult<EmailVerificationStartedDto> {
    let (user, _) = db.require_user(token)?;
    if user.email_verified {
        return Err(ApiError::new(
            "email_already_verified",
            "This e-mail is already confirmed.",
        ));
    }

    if !config.is_configured() {
        return Err(ApiError::new(
            "email_not_configured",
            "E-mail confirmation is temporarily unavailable. Contact the game administrator.",
        ));
    }

    if let Some(existing) = db.email_code(user.id)? {
        let wait = EMAIL_RESEND_AFTER - (now() - existing.sent_at);
        if wait > 0 {
            return Err(ApiError::new(
                "email_cooldown",
                format!("You can resend the code in {wait} sec."),
            ));
        }
    }

    let code = auth::generate_numeric_code();
    let salt = auth::random_token(8);
    let code_hash = format!("{salt}:{}", auth::hash_email_code(&salt, &code));
    let expires_at = now() + EMAIL_CODE_TTL;
    email::send_verification_code(
        config,
        &user.email,
        &code,
        game_name,
        EMAIL_CODE_TTL / 60,
    )?;

    db.store_email_code(user.id, &user.email, &code_hash, expires_at)?;
    db.activity(
        user.id,
        "security",
        "E-mail confirmation requested",
        &user.email,
    )?;

    Ok(EmailVerificationStartedDto {
        email: user.email,
        expires_at,
        resend_after: EMAIL_RESEND_AFTER,
    })
}

fn local_confirm_email(
    db: &Database,
    token: &str,
    payload: ConfirmEmailPayload,
) -> ApiResult<UserDto> {
    let (user, _) = db.require_user(token)?;
    if user.email_verified {
        return Err(ApiError::new(
            "email_already_verified",
            "This e-mail is already confirmed.",
        ));
    }

    let Some(row) = db.email_code(user.id)? else {
        return Err(ApiError::new(
            "email_code_missing",
            "No code has been requested. Click “Confirm e-mail”.",
        ));
    };

    if row.user_id != user.id {
        db.delete_email_code(user.id)?;
        return Err(ApiError::new(
            "email_code_invalid",
            "The code is corrupted. Request a new one.",
        ));
    }
    if !row.email.eq_ignore_ascii_case(&user.email) {
        db.delete_email_code(user.id)?;
        return Err(ApiError::new(
            "email_changed",
            "The e-mail changed after the code was sent. Request a new code.",
        ));
    }
    if row.expires_at <= now() {
        db.delete_email_code(user.id)?;
        return Err(ApiError::new(
            "email_code_expired",
            "The code has expired. Request a new one.",
        ));
    }
    if row.attempts >= MAX_EMAIL_ATTEMPTS {
        db.delete_email_code(user.id)?;
        return Err(ApiError::new(
            "too_many_attempts",
            "Too many incorrect attempts. Request a new code.",
        ));
    }

    let code = normalize_code(&payload.code);
    let Some((salt, expected)) = row.code_hash.split_once(':') else {
        db.delete_email_code(user.id)?;
        return Err(ApiError::new(
            "email_code_invalid",
            "The code is corrupted. Request a new one.",
        ));
    };
    if code.len() != 6 || !expected.eq_ignore_ascii_case(&auth::hash_email_code(salt, &code)) {
        let attempts = db.fail_email_code(user.id)?;
        if attempts >= MAX_EMAIL_ATTEMPTS {
            db.delete_email_code(user.id)?;
            return Err(ApiError::new(
                "too_many_attempts",
                "Too many incorrect attempts. Request a new code.",
            ));
        }
        return Err(ApiError::new(
            "invalid_code",
            format!(
                "Invalid code. Attempts remaining: {}.",
                MAX_EMAIL_ATTEMPTS - attempts
            ),
        ));
    }

    db.set_email_verified(user.id)?;
    db.delete_email_code(user.id)?;
    db.activity(user.id, "security", "E-mail confirmed", &user.email)?;
    Ok(db.find_user_by_id(user.id)?.dto())
}

fn local_update_profile(
    db: &Database,
    token: &str,
    payload: UpdateProfilePayload,
) -> ApiResult<UserDto> {
    let display_name = auth::normalize_display_name(&payload.display_name)?;
    let email = auth::normalize_email(&payload.email)?;
    let (user, _) = db.require_user(token)?;

    if db.email_taken(&email, Some(user.id))? {
        return Err(ApiError::conflict("This e-mail is already in use."));
    }

    let email_changed = !user.email.eq_ignore_ascii_case(&email);
    db.update_profile(user.id, &display_name, &email)?;
    if email_changed {
        db.reset_email_verification(user.id)?;
        db.delete_email_code(user.id)?;
    }
    db.activity(
        user.id,
        "account",
        "Profile updated",
        if email_changed {
            "E-mail changed, confirmation required"
        } else {
            email.as_str()
        },
    )?;
    Ok(db.find_user_by_id(user.id)?.dto())
}

fn local_change_password(
    db: &Database,
    token: &str,
    payload: ChangePasswordPayload,
) -> ApiResult<()> {
    let (user, _) = db.require_user(token)?;
    if !auth::verify_password(&payload.current_password, &user.password_hash) {
        return Err(ApiError::new(
            "invalid_password",
            "The current password is incorrect.",
        ));
    }
    auth::validate_password(&payload.new_password)?;
    if payload.new_password == payload.current_password {
        return Err(ApiError::validation(
            "The new password must be different from the current one.",
        ));
    }
    let hash = auth::hash_password(&payload.new_password)?;
    db.update_password(user.id, &hash)?;
    db.delete_other_sessions(user.id, token)?;
    db.activity(
        user.id,
        "security",
        "Password changed",
        "Other sessions closed",
    )?;
    Ok(())
}

#[derive(Deserialize)]
struct RemoteError {
    message: String,
}

#[derive(Clone)]
pub struct RemoteApi {
    base: String,
    agent: ureq::Agent,
}

impl RemoteApi {
    pub fn new(base: &str) -> ApiResult<Self> {
        let base = base.trim().trim_end_matches('/').to_string();
        if base.is_empty() {
            return Err(ApiError::new(
                "server_not_configured",
                "No account server is configured in the launcher.",
            ));
        }
        let agent = ureq::AgentBuilder::new()
            .timeout(Duration::from_secs(20))
            .build();
        Ok(Self { base, agent })
    }

    pub fn health(&self) -> ApiResult<()> {
        let _: serde_json::Value = self.get("/v1/health", None)?;
        Ok(())
    }

    fn url(&self, path: &str) -> String {
        format!("{}{}", self.base, path)
    }

    fn get<T: DeserializeOwned>(&self, path: &str, token: Option<&str>) -> ApiResult<T> {
        let mut request = self.agent.get(&self.url(path));
        if let Some(token) = token {
            request = request.set("Authorization", &format!("Bearer {token}"));
        }
        let response = request.call().map_err(remote_error)?;
        response
            .into_json::<T>()
            .map_err(|error| ApiError::internal("api response", error))
    }

    fn post<T: Serialize, R: DeserializeOwned>(
        &self,
        path: &str,
        token: Option<&str>,
        body: &T,
    ) -> ApiResult<R> {
        let mut request = self.agent.post(&self.url(path));
        if let Some(token) = token {
            request = request.set("Authorization", &format!("Bearer {token}"));
        }
        let response = request.send_json(body).map_err(remote_error)?;
        response
            .into_json::<R>()
            .map_err(|error| ApiError::internal("api response", error))
    }

    fn patch<T: Serialize, R: DeserializeOwned>(
        &self,
        path: &str,
        token: Option<&str>,
        body: &T,
    ) -> ApiResult<R> {
        let mut request = self.agent.patch(&self.url(path));
        if let Some(token) = token {
            request = request.set("Authorization", &format!("Bearer {token}"));
        }
        let response = request.send_json(body).map_err(remote_error)?;
        response
            .into_json::<R>()
            .map_err(|error| ApiError::internal("api response", error))
    }

    fn post_empty<T: Serialize>(
        &self,
        path: &str,
        token: Option<&str>,
        body: &T,
    ) -> ApiResult<()> {
        let mut request = self.agent.post(&self.url(path));
        if let Some(token) = token {
            request = request.set("Authorization", &format!("Bearer {token}"));
        }
        request.send_json(body).map_err(remote_error)?;
        Ok(())
    }

    /// Optional raw JSON document. `404` means the account has no game
    /// profile yet, which is a normal first launch.
    fn get_text_optional(&self, path: &str, token: Option<&str>) -> ApiResult<Option<String>> {
        let mut request = self.agent.get(&self.url(path));
        if let Some(token) = token {
            request = request.set("Authorization", &format!("Bearer {token}"));
        }
        match request.call() {
            Ok(response) => response
                .into_string()
                .map(Some)
                .map_err(|error| ApiError::internal("api response", error)),
            Err(ureq::Error::Status(404, _)) => Ok(None),
            Err(error) => Err(remote_error(error)),
        }
    }

    fn put_raw(&self, path: &str, token: Option<&str>, body: &str) -> ApiResult<()> {
        let mut request = self
            .agent
            .put(&self.url(path))
            .set("Content-Type", "application/json");
        if let Some(token) = token {
            request = request.set("Authorization", &format!("Bearer {token}"));
        }
        request.send_string(body).map_err(remote_error)?;
        Ok(())
    }
}

fn remote_error(error: ureq::Error) -> ApiError {
    match error {
        ureq::Error::Status(status, response) => {
            let message = response
                .into_json::<RemoteError>()
                .map(|value| value.message)
                .unwrap_or_else(|_| format!("The account server returned error {status}."));
            match status {
                401 => ApiError::unauthorized(message),
                409 => ApiError::conflict(message),
                404 => ApiError::not_found(message),
                429 => ApiError::new("too_many_requests", message),
                _ => ApiError::new("server_error", message),
            }
        }
        _ => ApiError::new(
            "server_unavailable",
            "The account server is unavailable. Check your internet connection.",
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn remote_url_is_trimmed() {
        let api = RemoteApi::new("https://example.com/").unwrap();
        assert_eq!(api.url("/v1/health"), "https://example.com/v1/health");
    }

    #[test]
    fn remote_roundtrip_when_test_server_is_set() {
        let Ok(base) = std::env::var("NUTSER_TEST_API") else {
            return;
        };
        let api = RemoteApi::new(&base).unwrap();
        api.health().unwrap();
        let username = format!("it{}", auth::random_token(4));
        let payload = RegisterPayload {
            username: username.clone(),
            email: format!("{username}@nutser.gg"),
            password: "Nutser2026!".to_string(),
            remember: false,
        };
        let session: SessionDto = api.post("/v1/register", None, &payload).unwrap();
        assert_eq!(session.user.username, username);

        let (user, _) = api
            .get::<SessionDto>("/v1/session", Some(&session.token))
            .map(|value| (value.user, value.expires_at))
            .unwrap();
        assert_eq!(user.username, username);

        let login: LoginResponse = api
            .post(
                "/v1/login",
                None,
                &LoginPayload {
                    identifier: username,
                    password: "Nutser2026!".to_string(),
                    remember: false,
                },
            )
            .unwrap();
        assert!(matches!(login, LoginResponse::Authenticated { .. }));
        api.post_empty("/v1/logout", Some(&session.token), &())
            .unwrap();
    }
}
