use crate::error::{ApiError, ApiResult};
use crate::profile::EmailConfig;
use lettre::message::header::ContentType;
use lettre::transport::smtp::authentication::Credentials;
use lettre::{Message, SmtpTransport, Transport};

/// Sends a six-digit confirmation code through the SMTP configured in Studio.
pub fn send_verification_code(
    config: &EmailConfig,
    to: &str,
    code: &str,
    game_name: &str,
    ttl_minutes: i64,
) -> ApiResult<()> {
    if !config.is_configured() {
        return Err(ApiError::new(
            "email_not_configured",
            "E-mail confirmation is temporarily unavailable. Contact the game administrator.",
        ));
    }

    let from_name = if config.from_name.trim().is_empty() {
        game_name
    } else {
        config.from_name.trim()
    };
    let from = format!("{from_name} <{}>", config.from_email.trim())
        .parse()
        .map_err(|error| {
            ApiError::new(
                "email_config",
                format!("Invalid sender e-mail address: {error}"),
            )
        })?;
    let to = to.parse().map_err(|error| {
        ApiError::new(
            "email_config",
            format!("Invalid recipient address: {error}"),
        )
    })?;

    let body = format!(
        "Hello!\n\n\
         E-mail confirmation code for the “{game_name}” launcher:\n\n\
         {code}\n\n\
         The code is valid for {ttl_minutes} minutes and works for one account only.\n\
         If you did not request confirmation, simply ignore this email.\n\n\
         — {game_name}"
    );

    let message = Message::builder()
        .from(from)
        .to(to)
        .subject(format!("{game_name}: e-mail confirmation"))
        .header(ContentType::TEXT_PLAIN)
        .body(body)
        .map_err(|error| {
            eprintln!("[nutser] email build: {error}");
            ApiError::new(
                "email_config",
                "Could not prepare the email. Contact the game administrator.",
            )
        })?;

    let mut builder = match config.security_mode() {
        "tls" => SmtpTransport::relay(config.smtp_host.trim()).map_err(|error| {
            eprintln!("[nutser] smtp tls: {error}");
            ApiError::new(
                "email_config",
                "Could not send the email. Contact the game administrator.",
            )
        })?,
        "none" => SmtpTransport::builder_dangerous(config.smtp_host.trim()),
        _ => SmtpTransport::starttls_relay(config.smtp_host.trim()).map_err(|error| {
            eprintln!("[nutser] smtp starttls: {error}");
            ApiError::new(
                "email_config",
                "Could not send the email. Contact the game administrator.",
            )
        })?,
    };

    if !config.smtp_user.trim().is_empty() {
        builder = builder.credentials(Credentials::new(
            config.smtp_user.trim().to_string(),
            config.smtp_password.clone(),
        ));
    }

    let mailer = builder.port(config.port()).build();
    mailer.send(&message).map_err(|error| {
        eprintln!("[nutser] smtp send: {error}");
        ApiError::new(
            "email_send_failed",
            "Could not send the email. Try again later or contact the game administrator.",
        )
    })?;

    Ok(())
}
