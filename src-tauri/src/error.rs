use serde::Serialize;
use std::fmt;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ApiError {
    pub code: &'static str,
    pub message: String,
}

impl ApiError {
    pub fn new(code: &'static str, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
        }
    }

    pub fn validation(message: impl Into<String>) -> Self {
        Self::new("validation_error", message)
    }

    pub fn unauthorized(message: impl Into<String>) -> Self {
        Self::new("unauthorized", message)
    }

    pub fn not_found(message: impl Into<String>) -> Self {
        Self::new("not_found", message)
    }

    pub fn conflict(message: impl Into<String>) -> Self {
        Self::new("conflict", message)
    }

    pub fn internal(context: &str, error: impl fmt::Display) -> Self {
        eprintln!("[nutser] {context}: {error}");
        Self::new(
            "internal_error",
            "Что-то пошло не так. Попробуйте ещё раз.",
        )
    }
}

impl fmt::Display for ApiError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}", self.message)
    }
}

impl std::error::Error for ApiError {}

impl From<rusqlite::Error> for ApiError {
    fn from(value: rusqlite::Error) -> Self {
        ApiError::internal("database", value)
    }
}

impl From<std::io::Error> for ApiError {
    fn from(value: std::io::Error) -> Self {
        ApiError::internal("io", value)
    }
}

impl From<argon2::password_hash::Error> for ApiError {
    fn from(value: argon2::password_hash::Error) -> Self {
        ApiError::internal("password hash", value)
    }
}

impl From<postgres::Error> for ApiError {
    fn from(value: postgres::Error) -> Self {
        ApiError::internal("postgres", value)
    }
}

impl From<mysql::Error> for ApiError {
    fn from(value: mysql::Error) -> Self {
        ApiError::internal("mysql", value)
    }
}

impl From<serde_json::Error> for ApiError {
    fn from(value: serde_json::Error) -> Self {
        ApiError::internal("json", value)
    }
}

impl From<totp_rs::TotpError> for ApiError {
    fn from(value: totp_rs::TotpError) -> Self {
        ApiError::internal("totp", value)
    }
}

pub type ApiResult<T> = Result<T, ApiError>;
