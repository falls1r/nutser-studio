use crate::error::{ApiError, ApiResult};
use crate::profile::EmailConfig;
use lettre::message::header::ContentType;
use lettre::transport::smtp::authentication::Credentials;
use lettre::{Message, SmtpTransport, Transport};

/// Отправляет шестизначный код подтверждения через SMTP, настроенный в Studio.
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
            "Подтверждение e-mail временно недоступно. Обратитесь к администратору игры.",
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
                format!("Некорректный адрес отправителя писем: {error}"),
            )
        })?;
    let to = to.parse().map_err(|error| {
        ApiError::new(
            "email_config",
            format!("Некорректный адрес получателя: {error}"),
        )
    })?;

    let body = format!(
        "Здравствуйте!\n\n\
         Код подтверждения e-mail для лаунчера «{game_name}»:\n\n\
         {code}\n\n\
         Код действует {ttl_minutes} мин. и подходит только для одного аккаунта.\n\
         Если вы не запрашивали подтверждение, просто проигнорируйте письмо.\n\n\
         — {game_name}"
    );

    let message = Message::builder()
        .from(from)
        .to(to)
        .subject(format!("{game_name}: подтверждение e-mail"))
        .header(ContentType::TEXT_PLAIN)
        .body(body)
        .map_err(|error| {
            eprintln!("[nutser] email build: {error}");
            ApiError::new(
                "email_config",
                "Не удалось подготовить письмо. Обратитесь к администратору игры.",
            )
        })?;

    let mut builder = match config.security_mode() {
        "tls" => SmtpTransport::relay(config.smtp_host.trim()).map_err(|error| {
            eprintln!("[nutser] smtp tls: {error}");
            ApiError::new(
                "email_config",
                "Не удалось отправить письмо. Обратитесь к администратору игры.",
            )
        })?,
        "none" => SmtpTransport::builder_dangerous(config.smtp_host.trim()),
        _ => SmtpTransport::starttls_relay(config.smtp_host.trim()).map_err(|error| {
            eprintln!("[nutser] smtp starttls: {error}");
            ApiError::new(
                "email_config",
                "Не удалось отправить письмо. Обратитесь к администратору игры.",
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
            "Не удалось отправить письмо. Попробуйте позже или обратитесь к администратору игры.",
        )
    })?;

    Ok(())
}
