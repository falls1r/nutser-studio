use crate::db::now;
use crate::error::{ApiError, ApiResult};
use crate::models::TotpSetupDto;
use argon2::password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString};
use argon2::Argon2;
use rand::{Rng, RngCore};
use rand_core::OsRng;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::sync::Mutex;
use totp_rs::{Builder, Secret, Totp};

pub const ISSUER: &str = "Nutser";
pub const CHALLENGE_TTL: i64 = 10 * 60;
pub const SESSION_SHORT_TTL: i64 = 12 * 60 * 60;
pub const SESSION_LONG_TTL: i64 = 30 * 24 * 60 * 60;
const MAX_ATTEMPTS: u8 = 5;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ChallengeKind {
    Setup,
    Login,
}

#[derive(Debug, Clone)]
pub struct PendingChallenge {
    pub user_id: i64,
    pub secret: String,
    pub account: String,
    pub kind: ChallengeKind,
    pub expires_at: i64,
    pub attempts: u8,
}

#[derive(Default)]
pub struct ChallengeStore {
    inner: Mutex<HashMap<String, PendingChallenge>>,
}

impl ChallengeStore {
    pub fn issue(
        &self,
        user_id: i64,
        secret: String,
        account: String,
        kind: ChallengeKind,
    ) -> ApiResult<(String, i64)> {
        let token = random_token(28);
        let expires_at = now() + CHALLENGE_TTL;
        let mut challenges = self
            .inner
            .lock()
            .map_err(|_| ApiError::internal("challenge lock", "poisoned"))?;
        let now_ts = now();
        challenges.retain(|_, challenge| challenge.expires_at > now_ts);
        challenges.insert(
            token.clone(),
            PendingChallenge {
                user_id,
                secret,
                account,
                kind,
                expires_at,
                attempts: 0,
            },
        );
        Ok((token, expires_at))
    }

    pub fn get(&self, token: &str) -> ApiResult<PendingChallenge> {
        let challenges = self
            .inner
            .lock()
            .map_err(|_| ApiError::internal("challenge lock", "poisoned"))?;
        let challenge = challenges
            .get(token)
            .cloned()
            .ok_or_else(|| ApiError::new("challenge_expired", "The code has expired. Start signing in again."))?;
        if challenge.expires_at <= now() {
            return Err(ApiError::new(
                "challenge_expired",
                "The confirmation time has expired. Start signing in again.",
            ));
        }
        Ok(challenge)
    }

    pub fn fail(&self, token: &str) -> ApiResult<u8> {
        let mut challenges = self
            .inner
            .lock()
            .map_err(|_| ApiError::internal("challenge lock", "poisoned"))?;
        if let Some(challenge) = challenges.get_mut(token) {
            challenge.attempts = challenge.attempts.saturating_add(1);
            if challenge.attempts >= MAX_ATTEMPTS {
                challenges.remove(token);
                return Ok(MAX_ATTEMPTS);
            }
            return Ok(challenge.attempts);
        }
        Ok(MAX_ATTEMPTS)
    }

    pub fn consume(&self, token: &str) -> ApiResult<()> {
        let mut challenges = self
            .inner
            .lock()
            .map_err(|_| ApiError::internal("challenge lock", "poisoned"))?;
        challenges.remove(token);
        Ok(())
    }
}

pub fn hash_password(password: &str) -> ApiResult<String> {
    let salt = SaltString::generate(&mut OsRng);
    Ok(Argon2::default()
        .hash_password(password.as_bytes(), &salt)?
        .to_string())
}

pub fn verify_password(password: &str, hash: &str) -> bool {
    PasswordHash::new(hash)
        .map(|parsed| {
            Argon2::default()
                .verify_password(password.as_bytes(), &parsed)
                .is_ok()
        })
        .unwrap_or(false)
}

pub fn random_token(bytes: usize) -> String {
    let mut buffer = vec![0u8; bytes];
    rand::rng().fill_bytes(&mut buffer);
    buffer.iter().map(|byte| format!("{byte:02x}")).collect()
}

pub fn hash_token(token: &str) -> String {
    Sha256::digest(token.as_bytes())
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

/// Six-digit code for e-mail confirmation.
pub fn generate_numeric_code() -> String {
    let value = rand::rng().random_range(0..1_000_000u32);
    format!("{value:06}")
}

/// The code is stored as SHA-256(salt:code) so the database never exposes the code itself.
pub fn hash_email_code(salt: &str, code: &str) -> String {
    hash_token(&format!("{salt}:{code}"))
}

pub fn normalize_username(value: &str) -> ApiResult<String> {
    let value = value.trim();
    let count = value.chars().count();
    if !(3..=24).contains(&count) {
        return Err(ApiError::validation(
            "Username must be 3 to 24 characters.",
        ));
    }
    if !value
        .chars()
        .all(|c| c.is_alphanumeric() || c == '_' || c == '-')
    {
        return Err(ApiError::validation(
            "Username may contain letters, digits, _ and -.",
        ));
    }
    if !value.chars().next().is_some_and(|c| c.is_alphanumeric()) {
        return Err(ApiError::validation(
            "Username must start with a letter or digit.",
        ));
    }
    Ok(value.to_string())
}

pub fn normalize_email(value: &str) -> ApiResult<String> {
    let value = value.trim().to_lowercase();
    if value.len() > 120
        || value.chars().filter(|c| *c == '@').count() != 1
        || !value.contains('.')
        || value.starts_with('@')
        || value.ends_with('.')
    {
        return Err(ApiError::validation("Enter a valid e-mail address."));
    }
    Ok(value)
}

pub fn normalize_display_name(value: &str) -> ApiResult<String> {
    let value = value.trim();
    let count = value.chars().count();
    if !(2..=40).contains(&count) {
        return Err(ApiError::validation(
            "Display name must be 2 to 40 characters.",
        ));
    }
    Ok(value.to_string())
}

pub fn validate_password(password: &str) -> ApiResult<()> {
    if password.chars().count() < 8 {
        return Err(ApiError::validation(
            "Password must be at least 8 characters.",
        ));
    }
    if password.chars().count() > 128 {
        return Err(ApiError::validation("The password is too long."));
    }
    if !password.chars().any(|c| c.is_alphabetic())
        || !password.chars().any(|c| c.is_numeric())
    {
        return Err(ApiError::validation(
            "Password must contain at least one letter and one digit.",
        ));
    }
    Ok(())
}

pub fn normalize_code(code: &str) -> String {
    code.chars().filter(|c| c.is_ascii_digit()).collect()
}

fn totp_for(secret: &str, account: &str, issuer: &str) -> ApiResult<Totp> {
    let secret = Secret::try_from_base32(secret)
        .map_err(|_| ApiError::new("totp_invalid", "Could not read the 2FA key."))?;
    Builder::new()
        .with_secret(secret)
        .with_issuer(Some(issuer))
        .with_account_name(account)
        .with_skew(1)
        .build()
        .map_err(ApiError::from)
}

pub fn generate_secret() -> String {
    Secret::generate().to_base32()
}

pub fn build_setup(secret: &str, account: &str, issuer: &str) -> ApiResult<TotpSetupDto> {
    let totp = totp_for(secret, account, issuer)?;
    let otpauth_url = totp.to_url()?;
    let qr_base64 = totp.to_qr_base64()?;
    Ok(TotpSetupDto {
        secret: secret.to_string(),
        otpauth_url,
        qr_data_url: format!("data:image/png;base64,{qr_base64}"),
        issuer: issuer.to_string(),
        account: account.to_string(),
    })
}

pub fn check_code(secret: &str, account: &str, code: &str) -> ApiResult<bool> {
    let code = normalize_code(code);
    if code.len() != 6 {
        return Ok(false);
    }
    let totp = totp_for(secret, account, ISSUER)?;
    Ok(totp.check_current(&code).is_some())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn password_hash_roundtrip() {
        let hash = hash_password("Nutser2026!").unwrap();
        assert!(verify_password("Nutser2026!", &hash));
        assert!(!verify_password("wrong-pass1", &hash));
        assert!(!verify_password("Nutser2026!", "not-a-hash"));
    }

    #[test]
    fn totp_setup_and_code_roundtrip() {
        let secret = generate_secret();
        let account = "orion@nutser.gg";
        let setup = build_setup(&secret, account, ISSUER).unwrap();
        assert!(setup.qr_data_url.starts_with("data:image/png;base64,"));
        assert!(setup.otpauth_url.starts_with("otpauth://totp/"));

        let code = totp_for(&secret, account, ISSUER)
            .unwrap()
            .generate_current()
            .to_string();
        assert!(check_code(&secret, account, &code).unwrap());
        assert_eq!(normalize_code(" 12 34 56 "), "123456");
        assert!(!check_code(&secret, account, "123").unwrap());
    }

    #[test]
    fn validators_accept_and_reject() {
        assert_eq!(normalize_username("  Orion-01 ").unwrap(), "Orion-01");
        assert!(normalize_username("-orion").is_err());
        assert_eq!(
            normalize_email(" Player@Nutser.GG ").unwrap(),
            "player@nutser.gg"
        );
        assert!(normalize_email("player@localhost").is_err());
        assert!(validate_password("Nutser2026!").is_ok());
        assert!(validate_password("short1").is_err());
        assert!(validate_password("onlyletters").is_err());
    }

    #[test]
    fn email_codes_are_six_digits_and_salted() {
        let code = generate_numeric_code();
        assert_eq!(code.len(), 6);
        assert!(code.chars().all(|value| value.is_ascii_digit()));

        let first = hash_email_code("salt-one", &code);
        let second = hash_email_code("salt-two", &code);
        assert_eq!(first.len(), 64);
        assert_ne!(first, second);
        assert_eq!(first, hash_email_code("salt-one", &code));
    }
}
