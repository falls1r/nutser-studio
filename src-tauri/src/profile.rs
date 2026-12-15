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
                    "Enter the HTTPS address of the account server (HTTP is allowed only for localhost).",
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
    /// Launcher name (client brand). Empty — the main game name is used.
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
    /// Whether two-factor authentication is available to players.
    #[serde(default = "default_true")]
    pub two_factor: bool,
    /// Whether e-mail confirmation is available to players.
    #[serde(default = "default_true")]
    pub email_confirmation: bool,
}

fn default_true() -> bool {
    true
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

    #[allow(dead_code)]
    pub fn validate_optional(&self) -> ApiResult<()> {
        if self.smtp_host.trim().is_empty()
            && self.from_email.trim().is_empty()
            && self.smtp_user.trim().is_empty()
        {
            return Ok(());
        }
        if !self.is_configured() {
            return Err(ApiError::validation(
                "To enable e-mail confirmation, specify an SMTP host and sender address.",
            ));
        }
        if !self.from_email.contains('@') || self.from_email.trim().ends_with('.') {
            return Err(ApiError::validation(
                "Enter a valid sender e-mail address.",
            ));
        }
        if self.port() == 0 {
            return Err(ApiError::validation("Enter the SMTP port."));
        }
        Ok(())
    }
}

impl LauncherProfile {
    /// Name of the finished client: launcher name, otherwise the main game name.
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
    #[serde(default = "default_true")]
    pub two_factor: bool,
    #[serde(default = "default_true")]
    pub email_confirmation: bool,
    #[serde(default)]
    pub targets: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BuildPlatformDto {
    pub id: String,
    pub label: String,
    pub os: String,
    pub arch: String,
    pub available: bool,
    /// current | bundled | missing
    pub kind: String,
    pub runtime_path: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BuildArtifactDto {
    pub platform: String,
    pub label: String,
    pub installer: String,
    pub executable: String,
    pub directory: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BuildResultDto {
    pub directory: String,
    pub executable: String,
    pub installer: String,
    pub artifacts: Vec<BuildArtifactDto>,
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
            "This launcher was created in a newer version of Nutser Studio.",
        ));
    }
    if profile.game_name.trim().is_empty() || profile.game_executable.trim().is_empty() {
        if profile.games.is_empty() {
            return Err(ApiError::new(
                "profile_invalid",
                "The launcher configuration file is corrupted.",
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
            "The launcher has no configured games.",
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
        .map_err(|_| ApiError::new("profile_seal", "Could not protect the launcher configuration."))?;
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
        .map_err(|_| ApiError::new("profile_invalid", "The launcher configuration file is corrupted."))?;
    if bytes.len() <= 12 {
        return Err(ApiError::new(
            "profile_invalid",
            "The launcher configuration file is corrupted.",
        ));
    }
    let (nonce_bytes, ciphertext) = bytes.split_at(12);
    let key = seal_key();
    let cipher = ChaCha20Poly1305::new(Key::from_slice(&key));
    let plain = cipher
        .decrypt(Nonce::from_slice(nonce_bytes), ciphertext)
        .map_err(|_| ApiError::new("profile_invalid", "The launcher configuration file is corrupted."))?;
    String::from_utf8(plain)
        .map_err(|_| ApiError::new("profile_invalid", "The launcher configuration file is corrupted."))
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
        return Err(ApiError::validation("Add at least one game."));
    }
    if payload.launcher_name.trim().chars().count() > 64 {
        return Err(ApiError::validation(
            "Launcher name must be at most 64 characters.",
        ));
    }
    for (index, game) in games.iter().enumerate() {
        let name = game.name.trim();
        if name.is_empty() || name.chars().count() > 64 {
            return Err(ApiError::validation(format!(
                "Game name #{} must be 1 to 64 characters.",
                index + 1
            )));
        }
        if !Path::new(game.executable.trim()).is_file()
            && game.download_url.trim().is_empty()
        {
            return Err(ApiError::validation(format!(
                "The executable for game “{}” was not found. Specify a file or download link.",
                name
            )));
        }
        if !game.download_url.trim().is_empty()
            && !game.download_url.trim().starts_with("https://")
            && !game.download_url.trim().starts_with("http://")
        {
            return Err(ApiError::validation(format!(
                "The download link for game “{}” must start with https:// or http://.",
                name
            )));
        }
        if !game.trailer_url.trim().is_empty()
            && !game.trailer_url.trim().starts_with("https://")
            && !game.trailer_url.trim().starts_with("http://")
        {
            return Err(ApiError::validation(format!(
                "The trailer link for game “{}” must start with https:// or http://.",
                name
            )));
        }
        if game.screenshots.len() > 8 {
            return Err(ApiError::validation(format!(
                "You can add at most 8 screenshots for game “{}”.",
                name
            )));
        }
        for screenshot in &game.screenshots {
            if !screenshot.starts_with("data:image/") {
                return Err(ApiError::validation(format!(
                    "Screenshot for game “{}” must be an image.",
                    name
                )));
            }
            if screenshot.len() > 2_000_000 {
                return Err(ApiError::validation(format!(
                    "One of the screenshots for game “{}” is too large.",
                    name
                )));
            }
        }
        if !game.arguments.trim().is_empty() && shlex::split(game.arguments.trim()).is_none() {
            return Err(ApiError::validation(format!(
                "The arguments for game “{}” contain an unclosed quote.",
                name
            )));
        }
        if !game.working_dir.trim().is_empty() && !Path::new(game.working_dir.trim()).is_dir()
        {
            return Err(ApiError::validation(format!(
                "The working folder for game “{}” was not found.",
                name
            )));
        }
    }
    if !Path::new(payload.output_dir.trim()).is_dir() {
        return Err(ApiError::validation(
            "Choose an existing folder to save the launcher.",
        ));
    }
    if !payload.logo_data_url.trim().is_empty() {
        if !payload.logo_data_url.starts_with("data:image/") {
            return Err(ApiError::validation("The logo must be a PNG, JPG, WebP, or SVG image."));
        }
        if payload.logo_data_url.len() > 2_000_000 {
            return Err(ApiError::validation("The logo is too large. Maximum 1.5 MB."));
        }
    }
    payload.auth.validate()?;
    if !payload.auth.is_server() {
        return Err(ApiError::validation(
            "Accounts must not be stored on the player's computer. Choose \
             “Online server” and specify the Nutser Auth API address.",
        ));
    }
    Ok(())
}

/// Replaces the exe icon with the selected logo (Windows).
///
/// Updates icon group 32512 and RT_ICON 1..7 resources (16–256 px),
/// used by Tauri/Explorer. A failure must not break the build:
/// the window will still get its icon via `setIcon`.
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
        .ok_or_else(|| "logo is not a data URL".to_string())?;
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

    // GRPICONDIR + GRPICONDIRENTRY for the new group.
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

#[derive(Clone, Copy)]
struct PlatformDef {
    id: &'static str,
    label: &'static str,
    os: &'static str,
    arch: &'static str,
}

const PLATFORMS: [PlatformDef; 5] = [
    PlatformDef { id: "win-x64", label: "Windows x64", os: "windows", arch: "x64" },
    PlatformDef { id: "win-x86", label: "Windows x86", os: "windows", arch: "x86" },
    PlatformDef { id: "win-arm64", label: "Windows ARM64", os: "windows", arch: "arm64" },
    PlatformDef { id: "linux-x64", label: "Linux x64", os: "linux", arch: "x64" },
    PlatformDef { id: "linux-arm64", label: "Linux ARM64", os: "linux", arch: "arm64" },
];

pub fn current_platform_id() -> &'static str {
    if cfg!(windows) {
        if cfg!(target_arch = "x86") {
            "win-x86"
        } else if cfg!(target_arch = "aarch64") {
            "win-arm64"
        } else {
            "win-x64"
        }
    } else if cfg!(target_os = "linux") {
        if cfg!(target_arch = "aarch64") {
            "linux-arm64"
        } else {
            "linux-x64"
        }
    } else {
        "unsupported"
    }
}

fn platform_def(id: &str) -> Option<PlatformDef> {
    PLATFORMS.iter().copied().find(|platform| platform.id == id)
}

fn runtime_root() -> Option<PathBuf> {
    if let Ok(custom) = std::env::var("NUTSER_RUNTIMES") {
        let path = PathBuf::from(custom);
        if path.is_dir() {
            return Some(path);
        }
    }
    let mut candidates = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("runtimes"));
            candidates.push(dir.join("resources").join("runtimes"));
        }
    }
    candidates.push(Path::new(env!("CARGO_MANIFEST_DIR")).join("runtimes"));
    candidates.into_iter().find(|path| path.is_dir())
}

pub fn platform_runtime_path(id: &str) -> Option<PathBuf> {
    let def = platform_def(id)?;
    if id == current_platform_id() {
        if let Ok(exe) = std::env::current_exe() {
            return Some(exe);
        }
    }
    let root = runtime_root()?;
    let file = if def.os == "windows" {
        "nutser.exe"
    } else {
        "nutser"
    };
    let path = root.join(id).join(file);
    path.is_file().then_some(path)
}

#[cfg(windows)]
fn windows_installer_available() -> bool {
    locate_makensis().is_some()
}

#[cfg(not(windows))]
fn windows_installer_available() -> bool {
    false
}

fn tar_available() -> bool {
    std::process::Command::new("tar")
        .arg("--version")
        .output()
        .map(|output| output.status.success())
        .unwrap_or(false)
}

fn platform_available(def: PlatformDef, path: Option<&Path>) -> bool {
    if path.is_none() {
        return false;
    }
    if def.os == "windows" {
        windows_installer_available()
    } else {
        tar_available()
    }
}

pub fn build_platforms() -> Vec<BuildPlatformDto> {
    PLATFORMS
        .iter()
        .map(|def| {
            let path = platform_runtime_path(def.id);
            let kind = if def.id == current_platform_id() {
                "current"
            } else if path.is_some() {
                "bundled"
            } else {
                "missing"
            };
            BuildPlatformDto {
                id: def.id.to_string(),
                label: def.label.to_string(),
                os: def.os.to_string(),
                arch: def.arch.to_string(),
                available: platform_available(*def, path.as_deref()),
                kind: kind.to_string(),
                runtime_path: path.map(|path| path.to_string_lossy().to_string()),
            }
        })
        .collect()
}

#[cfg(windows)]
fn nsis_escape(value: &str) -> String {
    value.replace('$', "$$").replace('"', "'")
}

/// Looks for `makensis.exe`: first next to the installed Studio (in resources),
/// then in the Tauri cache and the system NSIS installation.
#[cfg(windows)]
fn locate_makensis() -> Option<PathBuf> {
    if let Ok(custom) = std::env::var("NUTSER_MAKENSIS") {
        let path = PathBuf::from(custom);
        if path.is_file() {
            return Some(path);
        }
    }

    let mut candidates = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("nsis").join("makensis.exe"));
            candidates.push(dir.join("resources").join("nsis").join("makensis.exe"));
        }
    }
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        candidates.push(
            PathBuf::from(local)
                .join("tauri")
                .join("NSIS-3.13")
                .join("makensis.exe"),
        );
    }
    candidates.push(PathBuf::from(r"C:\Program Files (x86)\NSIS\makensis.exe"));
    candidates.push(PathBuf::from(r"C:\Program Files\NSIS\makensis.exe"));
    candidates.into_iter().find(|path| path.is_file())
}

/// Builds the launcher installer via NSIS — the same kind of setup as Studio.
#[cfg(windows)]
fn build_windows_installer(
    name: &str,
    folder_name: &str,
    exe_name: &str,
    target_dir: &Path,
    output_root: &Path,
    version: &str,
    arch: &str,
) -> ApiResult<String> {
    if cfg!(test) {
        return Ok(String::new());
    }

    let makensis = locate_makensis().ok_or_else(|| {
        ApiError::new(
            "installer_unavailable",
            "NSIS (makensis.exe) not found. Rebuild Nutser Studio \
             or set the NUTSER_MAKENSIS environment variable.",
        )
    })?;

    let base = sanitize_file_name(name);
    let mut setup_path = output_root.join(format!("{base}_{version}_{arch}-setup.exe"));
    let mut suffix = 2;
    while setup_path.exists() {
        setup_path = output_root.join(format!(
            "{base}_({suffix})_{version}_{arch}-setup.exe"
        ));
        suffix += 1;
    }

    let exe_path = target_dir.join(exe_name);
    let profile_path = target_dir.join(PROFILE_FILE);
    let readme_path = target_dir.join("README.txt");

    let script = format!(
        r#"Unicode true
ManifestDPIAware true
!include "MUI2.nsh"

Name "{name}"
OutFile "{out}"
InstallDir "$LOCALAPPDATA\Programs\{folder}"
InstallDirRegKey HKCU "Software\Nutser\{folder}" "InstallDir"
RequestExecutionLevel user
SetCompressor /SOLID lzma
ShowInstDetails show

!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\{exe}"
!define MUI_FINISHPAGE_RUN_TEXT "Run {name}"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Section "Install"
  SetOutPath "$INSTDIR"
  File "{exe_path}"
  File "{profile_path}"
  File "{readme_path}"
  WriteUninstaller "$INSTDIR\uninstall.exe"
  CreateDirectory "$SMPROGRAMS\{name}"
  CreateShortCut "$SMPROGRAMS\{name}\{name}.lnk" "$INSTDIR\{exe}"
  CreateShortCut "$DESKTOP\{name}.lnk" "$INSTDIR\{exe}"
  WriteRegStr HKCU "Software\Nutser\{folder}" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\{folder}" "DisplayName" "{name}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\{folder}" "DisplayVersion" "{version}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\{folder}" "Publisher" "Nutser"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\{folder}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\{folder}" "DisplayIcon" "$INSTDIR\{exe}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\{folder}" "UninstallString" "$\"$INSTDIR\uninstall.exe$\""
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\{folder}" "QuietUninstallString" "$\"$INSTDIR\uninstall.exe$\" /S"
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\{folder}" "NoModify" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\{folder}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  Delete "$INSTDIR\{exe}"
  Delete "$INSTDIR\{profile_file}"
  Delete "$INSTDIR\README.txt"
  Delete "$INSTDIR\uninstall.exe"
  Delete "$SMPROGRAMS\{name}\{name}.lnk"
  RMDir "$SMPROGRAMS\{name}"
  Delete "$DESKTOP\{name}.lnk"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "Software\Nutser\{folder}"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\{folder}"
SectionEnd
"#,
        name = nsis_escape(name),
        out = setup_path.display(),
        folder = nsis_escape(folder_name),
        exe = exe_name,
        exe_path = exe_path.display(),
        profile_path = profile_path.display(),
        profile_file = PROFILE_FILE,
        readme_path = readme_path.display(),
        version = version,
    );

    let script_path = std::env::temp_dir().join(format!(
        "nutser-installer-{}.nsi",
        crate::auth::random_token(8)
    ));
    std::fs::write(&script_path, format!("\u{feff}{script}"))?;

    let output = crate::hidden_command(&makensis)
        .arg("/V2")
        .arg(&script_path)
        .output();
    let _ = std::fs::remove_file(&script_path);
    let output = output.map_err(|error| ApiError::internal("makensis", error))?;
    if !output.status.success() {
        let details = String::from_utf8_lossy(&output.stderr);
        return Err(ApiError::new(
            "installer_build_failed",
            format!("Could not build the launcher installer. {details}"),
        ));
    }
    Ok(setup_path.to_string_lossy().to_string())
}

#[cfg(windows)]
#[allow(clippy::too_many_arguments)]
fn build_windows_installer_for(
    name: &str,
    folder_name: &str,
    exe_name: &str,
    target_dir: &Path,
    output_root: &Path,
    version: &str,
    arch: &str,
) -> ApiResult<String> {
    build_windows_installer(
        name,
        folder_name,
        exe_name,
        target_dir,
        output_root,
        version,
        arch,
    )
}

#[cfg(not(windows))]
#[allow(clippy::too_many_arguments)]
fn build_windows_installer_for(
    _name: &str,
    _folder_name: &str,
    _exe_name: &str,
    _target_dir: &Path,
    _output_root: &Path,
    _version: &str,
    _arch: &str,
) -> ApiResult<String> {
    Err(ApiError::new(
        "platform_unavailable",
        "Windows installers can only be built on Windows.",
    ))
}

fn shell_safe(value: &str) -> String {
    value
        .chars()
        .map(|character| {
            if character.is_alphanumeric()
                || character == ' '
                || character == '-'
                || character == '_'
                || character == '.'
            {
                character
            } else {
                '_'
            }
        })
        .collect()
}

/// Linux/macOS: builds a self-extracting `.run` — the equivalent of setup.exe.
fn build_linux_installer(
    name: &str,
    _folder_name: &str,
    exe_name: &str,
    target_dir: &Path,
    output_root: &Path,
    version: &str,
    arch: &str,
) -> ApiResult<String> {
    if cfg!(test) {
        return Ok(String::new());
    }

    let base = sanitize_file_name(name);
    let mut run_path = output_root.join(format!("{base}_{version}_linux-{arch}.run"));
    let mut suffix = 2;
    while run_path.exists() {
        run_path = output_root.join(format!(
            "{base}_({suffix})_{version}_linux-{arch}.run"
        ));
        suffix += 1;
    }

    let staging =
        std::env::temp_dir().join(format!("nutser-unix-{}", crate::auth::random_token(8)));
    let app_dir = staging.join(&base);
    std::fs::create_dir_all(&app_dir)?;

    let bin_name = base.replace(' ', "-");
    std::fs::copy(target_dir.join(exe_name), app_dir.join(&bin_name))?;
    std::fs::copy(target_dir.join(PROFILE_FILE), app_dir.join(PROFILE_FILE))?;
    std::fs::copy(target_dir.join("README.txt"), app_dir.join("README.txt"))?;

    let archive = staging.join("payload.tar.gz");
    let status = std::process::Command::new("tar")
        .arg("-czf")
        .arg(&archive)
        .arg("-C")
        .arg(&app_dir)
        .arg(".")
        .status()
        .map_err(|error| ApiError::internal("tar", error))?;
    if !status.success() {
        let _ = std::fs::remove_dir_all(&staging);
        return Err(ApiError::new(
            "installer_build_failed",
            "Could not package the launcher for Linux.",
        ));
    }

    let header = format!(
        r#"#!/bin/sh
set -e
APP_NAME="{app_name}"
BIN_NAME="{bin_name}"
APP_DIR="$HOME/.local/share/$APP_NAME"
mkdir -p "$APP_DIR" "$HOME/.local/bin" "$HOME/.local/share/applications"
ARCHIVE_LINE=$(awk '/^__NUTSER_ARCHIVE_BELOW__$/ {{print NR + 1; exit 0;}}' "$0")
tail -n +"$ARCHIVE_LINE" "$0" | tar xz -C "$APP_DIR"
chmod +x "$APP_DIR/$BIN_NAME"
ln -sf "$APP_DIR/$BIN_NAME" "$HOME/.local/bin/$BIN_NAME"
cat > "$HOME/.local/share/applications/$BIN_NAME.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=$APP_NAME
Exec="$APP_DIR/$BIN_NAME"
Terminal=false
Categories=Game;
EOF
printf 'Installed: %s\n' "$APP_DIR/$BIN_NAME"
exit 0
__NUTSER_ARCHIVE_BELOW__
"#,
        app_name = shell_safe(name),
        bin_name = bin_name,
    );

    {
        use std::io::Write as _;
        let mut output = std::fs::File::create(&run_path)?;
        output.write_all(header.as_bytes())?;
        let mut archive_file = std::fs::File::open(&archive)?;
        std::io::copy(&mut archive_file, &mut output)?;
    }

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&run_path, std::fs::Permissions::from_mode(0o755))?;
    }

    let _ = std::fs::remove_dir_all(&staging);
    Ok(run_path.to_string_lossy().to_string())
}

pub fn build_launcher(payload: &BuildLauncherPayload) -> ApiResult<BuildResultDto> {
    if cfg!(debug_assertions) && !cfg!(test) {
        return Err(ApiError::new(
            "release_required",
            "A working launcher can only be built from a release build of Nutser Studio. \
             Run npm run tauri build and open the installed application.",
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

    let output_root = Path::new(payload.output_dir.trim());
    let folder_name = sanitize_file_name(&launcher_name);
    let mut base_dir = output_root.join(&folder_name);
    let mut suffix = 2;
    while base_dir.exists() {
        base_dir = output_root.join(format!("{} ({suffix})", folder_name));
        suffix += 1;
    }
    std::fs::create_dir_all(&base_dir)?;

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
        two_factor: payload.two_factor,
        email_confirmation: payload.email_confirmation,
    };

    let mut target_ids: Vec<String> = Vec::new();
    let requested: Vec<String> = if payload.targets.is_empty() {
        vec![current_platform_id().to_string()]
    } else {
        payload
            .targets
            .iter()
            .map(|target| target.trim().to_lowercase())
            .filter(|target| !target.is_empty())
            .collect()
    };
    for target in requested {
        if !target_ids.contains(&target) {
            target_ids.push(target);
        }
    }
    if target_ids.is_empty() {
        return Err(ApiError::validation("Select at least one platform to build."));
    }

    let version = env!("CARGO_PKG_VERSION");
    let mut artifacts: Vec<BuildArtifactDto> = Vec::new();

    for target_id in &target_ids {
        let definition = platform_def(target_id).ok_or_else(|| {
            ApiError::validation(format!("Unknown build platform: {target_id}."))
        })?;
        let runtime = platform_runtime_path(target_id).ok_or_else(|| {
            ApiError::new(
                "runtime_missing",
                format!(
                    "Component for platform {} was not found. Download or build it.",
                    definition.label
                ),
            )
        })?;
        if !platform_available(definition, Some(&runtime)) {
            return Err(ApiError::new(
                "platform_unavailable",
                format!(
                    "Platform {} is not available on this machine: no installer/packager found.",
                    definition.label
                ),
            ));
        }

        let target_dir = base_dir.join(target_id);
        std::fs::create_dir_all(&target_dir)?;
        let exe_name = if definition.os == "windows" {
            format!("{}.exe", sanitize_file_name(&launcher_name))
        } else {
            sanitize_file_name(&launcher_name)
        };
        let target_exe = target_dir.join(&exe_name);
        std::fs::copy(&runtime, &target_exe).map_err(|error| {
            ApiError::internal(
                "copy launcher",
                format!(
                    "{} -> {}: {error}",
                    runtime.display(),
                    target_exe.display()
                ),
            )
        })?;

        #[cfg(windows)]
        {
            if definition.os == "windows" {
                let logo = payload.logo_data_url.trim();
                if !logo.is_empty() {
                    if let Err(error) = apply_exe_icon(&target_exe, logo) {
                        eprintln!("[nutser] launcher icon was not replaced: {error}");
                    }
                }
            }
        }

        write_profile(&target_dir.join(PROFILE_FILE), &profile)?;

        let readme = format!(
            "{name}\n\n\
             Platform: {platform}\n\
             Launch: {exe}\n\
             Accounts, security, and game launch are configured automatically.\n\
             Do not modify or delete launcher files — this may break its operation.\n\
             For account access questions, contact the game administrator.\n",
            name = launcher_name,
            platform = definition.label,
            exe = exe_name,
        );
        std::fs::write(target_dir.join("README.txt"), readme)?;

        let installer = if definition.os == "windows" {
            build_windows_installer_for(
                &launcher_name,
                &folder_name,
                &exe_name,
                &target_dir,
                output_root,
                version,
                definition.arch,
            )?
        } else {
            build_linux_installer(
                &launcher_name,
                &folder_name,
                &exe_name,
                &target_dir,
                output_root,
                version,
                definition.arch,
            )?
        };

        artifacts.push(BuildArtifactDto {
            platform: definition.id.to_string(),
            label: definition.label.to_string(),
            installer,
            executable: target_exe.to_string_lossy().to_string(),
            directory: target_dir.to_string_lossy().to_string(),
        });
    }

    let first = artifacts
        .first()
        .cloned()
        .ok_or_else(|| ApiError::internal("build", "Could not build any platform."))?;

    Ok(BuildResultDto {
        directory: first.directory,
        executable: first.executable,
        installer: first.installer,
        artifacts,
        profile_id: profile.id,
        launcher_name: launcher_name.clone(),
        game_name: profile.game_name,
        database: if profile.auth.is_server() {
            "online server".to_string()
        } else {
            profile.database.describe()
        },
        auth: if profile.auth.is_server() {
            format!("Server: {}", profile.auth.server_url())
        } else {
            "Local accounts".to_string()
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
    fn builds_launcher_folder() {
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
            auth: AuthConfig {
                mode: "server".to_string(),
                server_url: "https://auth.example.com".to_string(),
            },
            games: Vec::new(),
            logo_data_url: String::new(),
            two_factor: true,
            email_confirmation: true,
            targets: Vec::new(),
        };

        let result = build_launcher(&payload).unwrap();
        let target = PathBuf::from(&result.directory);
        let launcher_exe = if cfg!(windows) {
            "Neon Horizon.exe"
        } else {
            "Neon Horizon"
        };
        assert!(target.join(launcher_exe).is_file());
        assert!(target.join(PROFILE_FILE).is_file());
        assert!(target.join("README.txt").is_file());
        assert!(!target.join("data").exists());
        assert_eq!(result.dev_build, cfg!(debug_assertions));

        let profile = read_profile(&target.join(PROFILE_FILE)).unwrap();
        assert_eq!(profile.game_name, "Neon Horizon");
        assert_eq!(profile.game_arguments, "-dx12 -novid");
        assert_eq!(profile.game_executable, r"C:\Windows\System32\notepad.exe");
        assert!(profile.auth.is_server());
        assert!(profile.two_factor);
        assert!(profile.email_confirmation);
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
            auth: AuthConfig {
                mode: "server".to_string(),
                server_url: "https://auth.example.com".to_string(),
            },
            games: Vec::new(),
            logo_data_url: String::new(),
            two_factor: true,
            email_confirmation: true,
            targets: Vec::new(),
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
            two_factor: false,
            email_confirmation: true,
            targets: Vec::new(),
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
            .eq(if cfg!(windows) { "Nutser.exe" } else { "Nutser" }));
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
