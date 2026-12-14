use crate::db::{now, DatabaseConfig};
use crate::error::{ApiError, ApiResult};
use crate::models::GameProfileDto;
use base64::Engine;
use chacha20poly1305::aead::{Aead, KeyInit};
use chacha20poly1305::{ChaCha20Poly1305, Key, Nonce};
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};

pub const PROFILE_FILE: &str = "launcher-profile.json";
pub const SCHEMA_VERSION: u32 = 4;
const SEAL_PREFIX: &str = "NUTSER-SEALED-1:";
const SEAL_CONTEXT: &[u8] = b"nutser.launcher.profile.seal.v1";

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct AuthConfig {
    /// local | server
    pub mode: String,
    pub server_url: String,
}

impl AuthConfig {
    pub fn is_server(&self) -> bool {
        self.mode == "server" && !self.server_url.trim().is_empty()
    }

    pub fn server_url(&self) -> &str {
        self.server_url.trim().trim_end_matches('/')
    }

    pub fn validate(&self) -> ApiResult<()> {
        if self.mode == "server" {
            let url = self.server_url();
            if !(url.starts_with("https://") || url.starts_with("http://127.0.0.1") || url.starts_with("http://localhost")) {
                return Err(ApiError::validation(
                    "Укажите HTTPS-адрес сервера аккаунтов (HTTP разрешён только для localhost).",
                ));
            }
        }
        Ok(())
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct GameEntry {
    pub id: String,
    pub name: String,
    pub executable: String,
    pub arguments: String,
    pub working_dir: String,
    pub server: String,
    pub server_name: String,
    pub description: String,
    pub download_url: String,
    pub screenshots: Vec<String>,
    pub trailer_url: String,
    /// main | extra
    pub role: String,
    pub server_access: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LauncherProfile {
    pub schema_version: u32,
    pub id: String,
    /// Название лаунчера (бренд клиента). Пусто — используется имя основной игры.
    #[serde(default)]
    pub launcher_name: String,
    pub game_name: String,
    pub game_executable: String,
    pub game_arguments: String,
    pub game_working_dir: String,
    pub studio_version: String,
    pub created_at: i64,
    #[serde(default)]
    pub database: DatabaseConfig,
    #[serde(default)]
    pub email: EmailConfig,
    #[serde(default)]
    pub auth: AuthConfig,
    #[serde(default)]
    pub games: Vec<GameEntry>,
    #[serde(default)]
    pub logo_data_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct EmailConfig {
    pub smtp_host: String,
    pub smtp_port: u16,
    pub smtp_user: String,
    pub smtp_password: String,
    pub from_email: String,
    pub from_name: String,
    /// starttls | tls | none
    pub security: String,
}

impl EmailConfig {
    pub fn is_configured(&self) -> bool {
        !self.smtp_host.trim().is_empty() && !self.from_email.trim().is_empty()
    }

    pub fn port(&self) -> u16 {
        if self.smtp_port > 0 {
            return self.smtp_port;
        }
        match self.security.as_str() {
            "tls" => 465,
            "none" => 25,
            _ => 587,
        }
    }

    pub fn security_mode(&self) -> &str {
        match self.security.as_str() {
            "tls" | "starttls" | "none" => self.security.as_str(),
            _ => "starttls",
        }
    }

    pub fn validate_optional(&self) -> ApiResult<()> {
        if self.smtp_host.trim().is_empty()
            && self.from_email.trim().is_empty()
            && self.smtp_user.trim().is_empty()
        {
            return Ok(());
        }
        if !self.is_configured() {
            return Err(ApiError::validation(
                "Для подтверждения e-mail укажите SMTP-хост и адрес отправителя.",
            ));
        }
        if !self.from_email.contains('@') || self.from_email.trim().ends_with('.') {
            return Err(ApiError::validation(
                "Укажите корректный адрес отправителя писем.",
            ));
        }
        if self.port() == 0 {
            return Err(ApiError::validation("Укажите порт SMTP."));
        }
        Ok(())
    }
}

impl LauncherProfile {
    /// Название готового клиента: имя лаунчера, иначе имя основной игры.
    pub fn display_name(&self) -> &str {
        let launcher = self.launcher_name.trim();
        if launcher.is_empty() {
            self.game_name.trim()
        } else {
            launcher
        }
    }

    pub fn game_entries(&self) -> Vec<GameEntry> {
        if !self.games.is_empty() {
            return self.games.clone();
        }
        vec![GameEntry {
            id: "main".to_string(),
            name: self.game_name.clone(),
            executable: self.game_executable.clone(),
            arguments: self.game_arguments.clone(),
            working_dir: self.game_working_dir.clone(),
            server: String::new(),
            server_name: String::new(),
            description: String::new(),
            download_url: String::new(),
            screenshots: Vec::new(),
            trailer_url: String::new(),
            role: "main".to_string(),
            server_access: false,
        }]
    }

    pub fn game_profiles(&self) -> Vec<GameProfileDto> {
        self.game_entries()
            .iter()
            .map(|game| GameProfileDto {
                id: game.id.clone(),
                name: game.name.clone(),
                executable: game.executable.clone(),
                arguments: game.arguments.clone(),
                working_dir: game.working_dir.clone(),
                server: game.server.clone(),
                server_name: game.server_name.clone(),
                description: game.description.clone(),
                download_url: game.download_url.clone(),
                screenshots: game.screenshots.clone(),
                trailer_url: game.trailer_url.clone(),
                role: game.role.clone(),
                server_access: game.server_access,
                available: false,
                installed: Path::new(game.executable.trim()).is_file(),
                configured: !game.executable.trim().is_empty(),
            })
            .collect()
    }

    pub fn game_profile(&self, id: &str) -> Option<GameProfileDto> {
        let games = self.game_profiles();
        if id.trim().is_empty() {
            return games.into_iter().next();
        }
        games.into_iter().find(|game| game.id == id)
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeInfo {
    pub mode: String,
    pub app_version: String,
    pub profile: Option<LauncherProfile>,
    pub dev_build: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BuildLauncherPayload {
    #[serde(default)]
    pub launcher_name: String,
    pub game_name: String,
    pub executable: String,
    pub arguments: String,
    pub working_dir: String,
    pub output_dir: String,
    #[serde(default)]
    pub database: DatabaseConfig,
    #[serde(default)]
    pub email: EmailConfig,
    #[serde(default)]
    pub auth: AuthConfig,
    #[serde(default)]
    pub games: Vec<GameEntry>,
    #[serde(default)]
    pub logo_data_url: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BuildResultDto {
    pub directory: String,
    pub executable: String,
    pub profile_id: String,
    pub launcher_name: String,
    pub game_name: String,
    pub database: String,
    pub auth: String,
    pub dev_build: bool,
}

pub fn profile_path_for(exe: &Path) -> PathBuf {
    exe.parent()
        .unwrap_or_else(|| Path::new("."))
        .join(PROFILE_FILE)
}

pub fn load_for_executable(exe: &Path) -> ApiResult<Option<LauncherProfile>> {
    if let Ok(custom) = std::env::var("NUTSER_PROFILE") {
        let path = PathBuf::from(custom);
        if path.is_file() {
            return read_profile(&path).map(Some);
        }
    }

    let path = profile_path_for(exe);
    if !path.is_file() {
        return Ok(None);
    }
    read_profile(&path).map(Some)
}

fn read_profile(path: &Path) -> ApiResult<LauncherProfile> {
    let raw = std::fs::read_to_string(path)?;
    let trimmed = raw.trim_start_matches('\u{feff}').trim();
    let content = if let Some(payload) = trimmed.strip_prefix(SEAL_PREFIX) {
        unseal_json(payload)?
    } else {
        trimmed.to_string()
    };
    let profile: LauncherProfile = serde_json::from_str(&content)?;
    if profile.schema_version > SCHEMA_VERSION {
        return Err(ApiError::new(
            "profile_too_new",
            "Этот лаунчер создан в более новой версии Nutser Studio.",
        ));
    }
    if profile.game_name.trim().is_empty() || profile.game_executable.trim().is_empty() {
        if profile.games.is_empty() {
            return Err(ApiError::new(
                "profile_invalid",
                "Файл конфигурации лаунчера повреждён.",
            ));
        }
    }
    let entries = profile.game_entries();
    if entries.is_empty()
        || entries
            .iter()
            .any(|game| game.name.trim().is_empty() || game.executable.trim().is_empty())
    {
        return Err(ApiError::new(
            "profile_invalid",
            "В лаунчере нет ни одной настроенной игры.",
        ));
    }
    profile.auth.validate()?;
    Ok(profile)
}

fn write_profile(path: &Path, profile: &LauncherProfile) -> ApiResult<()> {
    let json = serde_json::to_string(profile)?;
    std::fs::write(path, format!("{}\n", seal_json(&json)?))?;
    Ok(())
}

fn seal_key() -> [u8; 32] {
    let digest = Sha256::digest(SEAL_CONTEXT);
    let mut key = [0u8; 32];
    key.copy_from_slice(&digest);
    key
}

fn seal_json(plain: &str) -> ApiResult<String> {
    let key = seal_key();
    let cipher = ChaCha20Poly1305::new(Key::from_slice(&key));
    let mut nonce_bytes = [0u8; 12];
    rand::rng().fill_bytes(&mut nonce_bytes);
    let ciphertext = cipher
        .encrypt(Nonce::from_slice(&nonce_bytes), plain.as_bytes())
        .map_err(|_| ApiError::new("profile_seal", "Не удалось защитить конфигурацию лаунчера."))?;
    let mut payload = Vec::with_capacity(nonce_bytes.len() + ciphertext.len());
    payload.extend_from_slice(&nonce_bytes);
    payload.extend_from_slice(&ciphertext);
    Ok(format!(
        "{SEAL_PREFIX}{}",
        base64::engine::general_purpose::STANDARD.encode(payload)
    ))
}

fn unseal_json(payload: &str) -> ApiResult<String> {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(payload.trim())
        .map_err(|_| ApiError::new("profile_invalid", "Файл конфигурации лаунчера повреждён."))?;
    if bytes.len() <= 12 {
        return Err(ApiError::new(
            "profile_invalid",
            "Файл конфигурации лаунчера повреждён.",
        ));
    }
    let (nonce_bytes, ciphertext) = bytes.split_at(12);
    let key = seal_key();
    let cipher = ChaCha20Poly1305::new(Key::from_slice(&key));
    let plain = cipher
        .decrypt(Nonce::from_slice(nonce_bytes), ciphertext)
        .map_err(|_| ApiError::new("profile_invalid", "Файл конфигурации лаунчера повреждён."))?;
    String::from_utf8(plain)
        .map_err(|_| ApiError::new("profile_invalid", "Файл конфигурации лаунчера повреждён."))
}

pub fn validate_build_input(payload: &BuildLauncherPayload) -> ApiResult<()> {
    let games = if payload.games.is_empty() {
        vec![GameEntry {
            id: String::new(),
            name: payload.game_name.clone(),
            executable: payload.executable.clone(),
            arguments: payload.arguments.clone(),
            working_dir: payload.working_dir.clone(),
            server: String::new(),
            server_name: String::new(),
            description: String::new(),
            download_url: String::new(),
            screenshots: Vec::new(),
            trailer_url: String::new(),
            role: "main".to_string(),
            server_access: false,
        }]
    } else {
        payload.games.clone()
    };
    if games.is_empty() {
        return Err(ApiError::validation("Добавьте хотя бы одну игру."));
    }
    if payload.launcher_name.trim().chars().count() > 64 {
        return Err(ApiError::validation(
            "Название лаунчера должно содержать не больше 64 символов.",
        ));
    }
    for (index, game) in games.iter().enumerate() {
        let name = game.name.trim();
        if name.is_empty() || name.chars().count() > 64 {
            return Err(ApiError::validation(format!(
                "Название игры №{} должно содержать от 1 до 64 символов.",
                index + 1
            )));
        }
        if !Path::new(game.executable.trim()).is_file()
            && game.download_url.trim().is_empty()
        {
            return Err(ApiError::validation(format!(
                "Исполняемый файл игры «{}» не найден. Укажите файл или ссылку на скачивание.",
                name
            )));
        }
        if !game.download_url.trim().is_empty()
            && !game.download_url.trim().starts_with("https://")
            && !game.download_url.trim().starts_with("http://")
        {
            return Err(ApiError::validation(format!(
                "Ссылка на скачивание игры «{}» должна начинаться с https:// или http://.",
                name
            )));
        }
        if !game.trailer_url.trim().is_empty()
            && !game.trailer_url.trim().starts_with("https://")
            && !game.trailer_url.trim().starts_with("http://")
        {
            return Err(ApiError::validation(format!(
                "Ссылка на трейлер игры «{}» должна начинаться с https:// или http://.",
                name
            )));
        }
        if game.screenshots.len() > 8 {
            return Err(ApiError::validation(format!(
                "Для игры «{}» можно добавить не больше 8 скриншотов.",
                name
            )));
        }
        for screenshot in &game.screenshots {
            if !screenshot.starts_with("data:image/") {
                return Err(ApiError::validation(format!(
                    "Скриншот игры «{}» должен быть изображением.",
                    name
                )));
            }
            if screenshot.len() > 2_000_000 {
                return Err(ApiError::validation(format!(
                    "Один из скриншотов игры «{}» слишком большой.",
                    name
                )));
            }
        }
        if !game.arguments.trim().is_empty() && shlex::split(game.arguments.trim()).is_none() {
            return Err(ApiError::validation(format!(
                "В аргументах игры «{}» есть незакрытая кавычка.",
                name
            )));
        }
        if !game.working_dir.trim().is_empty() && !Path::new(game.working_dir.trim()).is_dir()
        {
            return Err(ApiError::validation(format!(
                "Рабочая папка игры «{}» не найдена.",
                name
            )));
        }
    }
    if !Path::new(payload.output_dir.trim()).is_dir() {
        return Err(ApiError::validation(
            "Выберите существующую папку для сохранения лаунчера.",
        ));
    }
    if !payload.logo_data_url.trim().is_empty() {
        if !payload.logo_data_url.starts_with("data:image/") {
            return Err(ApiError::validation("Логотип должен быть изображением PNG, JPG, WebP или SVG."));
        }
        if payload.logo_data_url.len() > 2_000_000 {
            return Err(ApiError::validation("Логотип слишком большой. Максимум 1,5 МБ."));
        }
    }
    payload.auth.validate()?;
    if payload.auth.is_server() {
        payload.email.validate_optional()?;
    } else {
        if games.iter().any(|game| game.server_access) {
            return Err(ApiError::validation(
                "Доступ через сервер доступен только в режиме «Онлайн-сервер».",
            ));
        }
        payload.database.validate()?;
        payload.email.validate_optional()?;
    }
    Ok(())
}

/// Подменяет иконку exe на выбранный логотип (Windows).
///
/// Обновляет группу иконок 32512 и ресурсы RT_ICON 1..7 (16–256 px),
/// которые использует Tauri/Explorer. Ошибка не должна ломать сборку:
/// окно всё равно получит иконку через `setIcon`.
#[cfg(windows)]
fn apply_exe_icon(exe: &Path, logo_data_url: &str) -> Result<(), String> {
    use base64::Engine as _;
    use image::ImageEncoder as _;
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::System::LibraryLoader::{
        BeginUpdateResourceW, EndUpdateResourceW, UpdateResourceW,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{RT_GROUP_ICON, RT_ICON};

    let encoded = logo_data_url
        .split_once(',')
        .map(|(_, data)| data.trim())
        .ok_or_else(|| "логотип не является data URL".to_string())?;
    let raw = base64::engine::general_purpose::STANDARD
        .decode(encoded)
        .map_err(|error| format!("base64: {error}"))?;
    let source = image::load_from_memory(&raw).map_err(|error| format!("decode: {error}"))?;

    const SIZES: [u32; 7] = [16, 24, 32, 48, 64, 128, 256];
    let mut images: Vec<(u32, Vec<u8>)> = Vec::with_capacity(SIZES.len());
    for size in SIZES {
        let scaled = source
            .resize_exact(size, size, image::imageops::FilterType::Lanczos3)
            .to_rgba8();
        let mut png = Vec::new();
        image::codecs::png::PngEncoder::new(&mut png)
            .write_image(scaled.as_raw(), size, size, image::ExtendedColorType::Rgba8)
            .map_err(|error| format!("png: {error}"))?;
        images.push((size, png));
    }

    // GRPICONDIR + GRPICONDIRENTRY для новой группы.
    let mut group = Vec::new();
    group.extend_from_slice(&0u16.to_le_bytes());
    group.extend_from_slice(&1u16.to_le_bytes());
    group.extend_from_slice(&(images.len() as u16).to_le_bytes());
    for (index, (size, png)) in images.iter().enumerate() {
        let dimension = if *size >= 256 { 0 } else { *size as u8 };
        group.push(dimension);
        group.push(dimension);
        group.push(0);
        group.push(0);
        group.extend_from_slice(&1u16.to_le_bytes());
        group.extend_from_slice(&32u16.to_le_bytes());
        group.extend_from_slice(&(png.len() as u32).to_le_bytes());
        group.extend_from_slice(&((index as u16) + 1).to_le_bytes());
    }

    let wide: Vec<u16> = exe
        .as_os_str()
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();

    unsafe {
        let handle = BeginUpdateResourceW(wide.as_ptr(), 0);
        if handle.is_null() {
            return Err("BeginUpdateResource".to_string());
        }
        let mut success = true;
        for (index, (_, png)) in images.iter().enumerate() {
            let id = (index as u16) + 1;
            let name = id as usize as *const u16;
            if UpdateResourceW(
                handle,
                RT_ICON,
                name,
                1033,
                png.as_ptr() as *const core::ffi::c_void,
                png.len() as u32,
            ) == 0
            {
                success = false;
                break;
            }
        }
        if success {
            let group_name = 32512usize as *const u16;
            success = UpdateResourceW(
                handle,
                RT_GROUP_ICON,
                group_name,
                1033,
                group.as_ptr() as *const core::ffi::c_void,
                group.len() as u32,
            ) != 0;
        }
        let _ = EndUpdateResourceW(handle, if success { 0 } else { 1 });
        if !success {
            return Err("UpdateResource".to_string());
        }
    }
    Ok(())
}

pub fn build_launcher(payload: &BuildLauncherPayload) -> ApiResult<BuildResultDto> {
    if cfg!(debug_assertions) && !cfg!(test) {
        return Err(ApiError::new(
            "release_required",
            "Собрать рабочий лаунчер можно только из release-версии Nutser Studio. \
             Запустите npm run tauri build и откройте установленное приложение.",
        ));
    }
    validate_build_input(payload)?;

    let mut games = if payload.games.is_empty() {
        vec![GameEntry {
            id: String::new(),
            name: payload.game_name.clone(),
            executable: payload.executable.clone(),
            arguments: payload.arguments.clone(),
            working_dir: payload.working_dir.clone(),
            server: String::new(),
            server_name: String::new(),
            description: String::new(),
            download_url: String::new(),
            screenshots: Vec::new(),
            trailer_url: String::new(),
            role: "main".to_string(),
            server_access: false,
        }]
    } else {
        payload.games.clone()
    };
    let mut used_ids = std::collections::HashSet::new();
    for (index, game) in games.iter_mut().enumerate() {
        game.name = game.name.trim().to_string();
        game.id = if game.id.trim().is_empty() {
            let base = game_id_from_name(&game.name);
            let mut candidate = base.clone();
            let mut suffix = 2;
            while used_ids.contains(&candidate) {
                candidate = format!("{base}-{suffix}");
                suffix += 1;
            }
            candidate
        } else {
            game.id.trim().to_lowercase()
        };
        used_ids.insert(game.id.clone());
        game.executable = game.executable.trim().to_string();
        game.arguments = game.arguments.trim().to_string();
        game.working_dir = game.working_dir.trim().to_string();
        game.server = game.server.trim().to_string();
        game.server_name = game.server_name.trim().to_string();
        game.description = game.description.trim().to_string();
        game.download_url = game.download_url.trim().to_string();
        game.trailer_url = game.trailer_url.trim().to_string();
        game.screenshots = game
            .screenshots
            .iter()
            .map(|value| value.trim().to_string())
            .filter(|value| !value.is_empty())
            .take(8)
            .collect();
        game.role = match game.role.trim() {
            "main" => "main",
            "extra" => "extra",
            _ if index == 0 => "main",
            _ => "extra",
        }
        .to_string();
        if game.role == "main" {
            game.server_access = false;
        }
    }
    let primary = games.first().cloned().unwrap_or_default();
    let launcher_name = {
        let configured = payload.launcher_name.trim();
        if configured.is_empty() {
            primary.name.clone()
        } else {
            configured.to_string()
        }
    };

    let current_exe = std::env::current_exe()?;
    let output_root = Path::new(payload.output_dir.trim());
    let folder_name = format!(
        "{} — Launcher",
        sanitize_file_name(&launcher_name)
    );
    let mut target_dir = output_root.join(folder_name);
    let mut suffix = 2;
    while target_dir.exists() {
        target_dir = output_root.join(format!(
            "{} ({suffix})",
            sanitize_file_name(&launcher_name)
        ));
        suffix += 1;
    }
    std::fs::create_dir_all(&target_dir)?;
    std::fs::create_dir_all(target_dir.join("data"))?;

    let exe_name = format!(
        "{} Launcher.exe",
        sanitize_file_name(&launcher_name)
    );
    let target_exe = target_dir.join(&exe_name);
    std::fs::copy(&current_exe, &target_exe).map_err(|error| {
        ApiError::internal(
            "copy launcher",
            format!("{} -> {}: {error}", current_exe.display(), target_exe.display()),
        )
    })?;

    #[cfg(windows)]
    {
        let logo = payload.logo_data_url.trim();
        if !logo.is_empty() {
            if let Err(error) = apply_exe_icon(&target_exe, logo) {
                eprintln!("[nutser] иконка лаунчера не заменена: {error}");
            }
        }
    }

    let profile = LauncherProfile {
        schema_version: SCHEMA_VERSION,
        id: crate::auth::random_token(8),
        launcher_name: launcher_name.clone(),
        game_name: primary.name.clone(),
        game_executable: primary.executable.clone(),
        game_arguments: primary.arguments.clone(),
        game_working_dir: primary.working_dir.clone(),
        studio_version: env!("CARGO_PKG_VERSION").to_string(),
        created_at: now(),
        database: payload.database.clone(),
        email: payload.email.clone(),
        auth: payload.auth.clone(),
        games,
        logo_data_url: payload.logo_data_url.trim().to_string(),
    };
    write_profile(&target_dir.join(PROFILE_FILE), &profile)?;

    let readme = format!(
        "{name} Launcher\n\n\
         Запуск: {exe}\n\
         Аккаунты, безопасность и запуск игры настроены автоматически.\n\
         Не изменяйте и не удаляйте файлы лаунчера — это может нарушить его работу.\n\
         По вопросам доступа к аккаунту обращайтесь к администратору игры.\n",
        name = launcher_name,
        exe = exe_name,
    );
    std::fs::write(target_dir.join("README.txt"), readme)?;

    Ok(BuildResultDto {
        directory: target_dir.to_string_lossy().to_string(),
        executable: target_exe.to_string_lossy().to_string(),
        profile_id: profile.id,
        launcher_name: launcher_name.clone(),
        game_name: profile.game_name,
        database: if profile.auth.is_server() {
            "онлайн-сервер".to_string()
        } else {
            profile.database.describe()
        },
        auth: if profile.auth.is_server() {
            format!("Сервер: {}", profile.auth.server_url())
        } else {
            "Локальные аккаунты".to_string()
        },
        dev_build: cfg!(debug_assertions),
    })
}

fn game_id_from_name(name: &str) -> String {
    let mut id = String::new();
    for character in name.chars() {
        if character.is_alphanumeric() {
            for lower in character.to_lowercase() {
                id.push(lower);
            }
        } else if !id.is_empty() && !id.ends_with('-') {
            id.push('-');
        }
    }
    let trimmed = id.trim_matches('-').to_string();
    if trimmed.is_empty() {
        "game".to_string()
    } else {
        trimmed
    }
}

pub fn sanitize_file_name(value: &str) -> String {    let mut result = String::with_capacity(value.len());
    for character in value.chars() {
        if character.is_alphanumeric() || character == ' ' || character == '-' || character == '_' {
            result.push(character);
        } else {
            result.push('_');
        }
    }
    let trimmed = result.trim().trim_matches('.').to_string();
    if trimmed.is_empty() {
        "Game".to_string()
    } else {
        trimmed
    }
}

pub fn open_in_explorer(path: &Path) -> ApiResult<()> {
    #[cfg(target_os = "windows")]
    {
        crate::hidden_command("explorer.exe").arg(path).spawn()?;
    }
    #[cfg(target_os = "macos")]
    {
        crate::hidden_command("open").arg(path).spawn()?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        crate::hidden_command("xdg-open").arg(path).spawn()?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_root() -> PathBuf {
        let root = std::env::temp_dir().join(format!(
            "nutser-build-{}",
            crate::auth::random_token(6)
        ));
        std::fs::create_dir_all(&root).unwrap();
        root
    }

    #[test]
    fn builds_portable_launcher_folder() {
        let root = temp_root();
        let payload = BuildLauncherPayload {
            launcher_name: "Neon Horizon".to_string(),
            game_name: "Neon Horizon".to_string(),
            executable: r"C:\Windows\System32\notepad.exe".to_string(),
            arguments: "-dx12 -novid".to_string(),
            working_dir: r"C:\Windows\System32".to_string(),
            output_dir: root.to_string_lossy().to_string(),
            database: DatabaseConfig::default(),
            email: EmailConfig::default(),
            auth: AuthConfig::default(),
            games: Vec::new(),
            logo_data_url: String::new(),
        };

        let result = build_launcher(&payload).unwrap();
        let target = PathBuf::from(&result.directory);
        assert!(target.join("Neon Horizon Launcher.exe").is_file());
        assert!(target.join(PROFILE_FILE).is_file());
        assert!(target.join("README.txt").is_file());
        assert!(target.join("data").is_dir());
        assert_eq!(result.dev_build, cfg!(debug_assertions));

        let profile = read_profile(&target.join(PROFILE_FILE)).unwrap();
        assert_eq!(profile.game_name, "Neon Horizon");
        assert_eq!(profile.game_arguments, "-dx12 -novid");
        assert_eq!(profile.game_executable, r"C:\Windows\System32\notepad.exe");
        assert!(profile.database.is_portable());
        assert_eq!(result.profile_id, profile.id);

        let sealed = std::fs::read_to_string(target.join(PROFILE_FILE)).unwrap();
        assert!(sealed.starts_with(SEAL_PREFIX));
        assert!(!sealed.contains("database"));
        assert!(!sealed.contains("gameName"));

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn rejects_invalid_build_input() {
        let root = temp_root();
        let payload = BuildLauncherPayload {
            launcher_name: String::new(),
            game_name: "Test".to_string(),
            executable: root.join("missing.exe").to_string_lossy().to_string(),
            arguments: String::new(),
            working_dir: String::new(),
            output_dir: root.to_string_lossy().to_string(),
            database: DatabaseConfig::default(),
            email: EmailConfig::default(),
            auth: AuthConfig::default(),
            games: Vec::new(),
            logo_data_url: String::new(),
        };
        assert!(build_launcher(&payload).is_err());

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn builds_launcher_with_multiple_games() {
        let root = temp_root();
        let payload = BuildLauncherPayload {
            launcher_name: "Nutser".to_string(),
            game_name: "First".to_string(),
            executable: r"C:\Windows\System32\notepad.exe".to_string(),
            arguments: String::new(),
            working_dir: String::new(),
            output_dir: root.to_string_lossy().to_string(),
            database: DatabaseConfig::default(),
            email: EmailConfig::default(),
            auth: AuthConfig {
                mode: "server".to_string(),
                server_url: "https://auth.example.com".to_string(),
            },
            games: vec![
                GameEntry {
                    id: "first".to_string(),
                    name: "First".to_string(),
                    executable: r"C:\Windows\System32\notepad.exe".to_string(),
                    arguments: String::new(),
                    working_dir: String::new(),
                    server: String::new(),
                    server_name: String::new(),
                    description: String::new(),
                    download_url: String::new(),
                    screenshots: Vec::new(),
                    trailer_url: String::new(),
                    role: "main".to_string(),
                    server_access: false,
                },
                GameEntry {
                    id: "second".to_string(),
                    name: "Second".to_string(),
                    executable: r"C:\Windows\System32\calc.exe".to_string(),
                    arguments: String::new(),
                    working_dir: String::new(),
                    server: String::new(),
                    server_name: String::new(),
                    description: String::new(),
                    download_url: String::new(),
                    screenshots: Vec::new(),
                    trailer_url: String::new(),
                    role: "extra".to_string(),
                    server_access: true,
                },
            ],
            logo_data_url: String::new(),
        };
        let result = build_launcher(&payload).unwrap();
        let profile = read_profile(
            &Path::new(&result.executable)
                .parent()
                .unwrap()
                .join(PROFILE_FILE),
        )
        .unwrap();
        assert_eq!(profile.games.len(), 2);
        assert_eq!(profile.launcher_name, "Nutser");
        assert_eq!(profile.display_name(), "Nutser");
        assert_eq!(result.launcher_name, "Nutser");
        assert!(Path::new(&result.executable)
            .file_name()
            .unwrap()
            .to_string_lossy()
            .contains("Nutser Launcher"));
        let games = profile.game_profiles();
        assert_eq!(games[0].name, "First");
        assert_eq!(games[1].name, "Second");
        assert_eq!(games[1].id, "second");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn sealed_profiles_hide_connection_secrets() {
        let plain = r#"{"database":{"url":"postgres://user:password@db/game"}}"#;
        let sealed = seal_json(plain).unwrap();
        assert!(sealed.starts_with(SEAL_PREFIX));
        assert!(!sealed.contains("postgres"));
        assert!(!sealed.contains("password"));

        let payload = sealed.strip_prefix(SEAL_PREFIX).unwrap();
        assert_eq!(unseal_json(payload).unwrap(), plain);
    }

    #[test]
    fn optional_email_settings_are_validated() {        let mut email = EmailConfig::default();
        assert!(email.validate_optional().is_ok());
        assert!(!email.is_configured());

        email.smtp_host = "smtp.example.com".to_string();
        assert!(email.validate_optional().is_err());

        email.from_email = "no-reply@example.com".to_string();
        assert!(email.is_configured());
        assert!(email.validate_optional().is_ok());
        assert_eq!(email.port(), 587);

        email.security = "tls".to_string();
        assert_eq!(email.port(), 465);
    }

    #[test]
    fn reads_profile_with_bom() {
        let root = temp_root();
        let path = root.join(PROFILE_FILE);
        let json = r#"{"schemaVersion":1,"id":"bom","gameName":"BOM Test","gameExecutable":"C:\\Windows\\System32\\notepad.exe","gameArguments":"","gameWorkingDir":"C:\\Windows\\System32","studioVersion":"1.0.0","createdAt":1765353600}"#;
        std::fs::write(&path, format!("\u{feff}{json}")).unwrap();
        let profile = read_profile(&path).unwrap();
        assert_eq!(profile.game_name, "BOM Test");
        assert_eq!(profile.id, "bom");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn sanitizes_folder_names() {
        assert_eq!(sanitize_file_name("Neon: Horizon?"), "Neon_ Horizon_");
        assert_eq!(sanitize_file_name("  ...  "), "___");
        assert_eq!(sanitize_file_name("   "), "Game");
    }
}
