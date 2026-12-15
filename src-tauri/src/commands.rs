use crate::accounts::{AccountService, RemoteApi};
use crate::auth;
use crate::db::{self, now, Database, DatabaseConfig};
use crate::error::{ApiError, ApiResult};
use crate::game::{self, GameRuntime, GameSession};
use crate::models::*;
use crate::profile::{
    self, BuildLauncherPayload, BuildPlatformDto, BuildResultDto, LauncherProfile, RuntimeInfo,
};
use base64::Engine;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, State};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AppMode {
    Studio,
    Player,
}

impl AppMode {
    pub fn as_str(self) -> &'static str {
        match self {
            AppMode::Studio => "studio",
            AppMode::Player => "player",
        }
    }
}

pub struct AppState {
    pub accounts: Arc<AccountService>,
    pub game: Mutex<GameRuntime>,
    pub mode: AppMode,
    pub profile: Option<LauncherProfile>,
}

fn current_games(state: &AppState) -> ApiResult<Vec<GameProfileDto>> {
    let games = state
        .profile
        .as_ref()
        .map(LauncherProfile::game_profiles)
        .unwrap_or_default();
    if games.is_empty() {
        return Err(ApiError::new(
            "not_a_player",
            "The game is not connected. Open the launcher created in Nutser Studio.",
        ));
    }
    Ok(games)
}

fn find_game(state: &AppState, game_id: &str) -> ApiResult<GameProfileDto> {
    state
        .profile
        .as_ref()
        .and_then(|profile| profile.game_profile(game_id))
        .ok_or_else(|| ApiError::not_found("The game was not found in this launcher."))
}

fn require_player(state: &AppState) -> ApiResult<()> {
    if state.mode != AppMode::Player {
        return Err(ApiError::new(
            "studio_mode",
            "This action is only available in the built launcher.",
        ));
    }
    Ok(())
}

fn require_studio(state: &AppState) -> ApiResult<()> {
    if state.mode != AppMode::Studio {
        return Err(ApiError::new(
            "player_mode",
            "The launcher has already been created. Manage it in Nutser Studio.",
        ));
    }
    Ok(())
}

#[tauri::command]
pub fn get_runtime_info(state: State<'_, AppState>) -> ApiResult<RuntimeInfo> {
    let profile = state.profile.as_ref().map(|profile| {
        let mut public = profile.clone();
        // Database settings, SMTP credentials, and the server address are never passed to the player.
        public.database = DatabaseConfig::default();
        public.email = crate::profile::EmailConfig::default();
        public.auth = crate::profile::AuthConfig::default();
        public
    });
    Ok(RuntimeInfo {
        mode: state.mode.as_str().to_string(),
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        profile,
        dev_build: cfg!(debug_assertions),
    })
}

#[tauri::command]
pub fn build_launcher(
    state: State<'_, AppState>,
    payload: BuildLauncherPayload,
) -> ApiResult<BuildResultDto> {
    require_studio(&state)?;
    profile::build_launcher(&payload)
}

#[tauri::command]
pub fn get_build_platforms(state: State<'_, AppState>) -> ApiResult<Vec<BuildPlatformDto>> {
    require_studio(&state)?;
    Ok(profile::build_platforms())
}

#[tauri::command]
pub async fn save_runtime(
    state: State<'_, AppState>,
    platform: String,
) -> ApiResult<Option<String>> {
    require_studio(&state)?;
    let source = profile::platform_runtime_path(platform.trim()).ok_or_else(|| {
        ApiError::not_found("The component for this platform was not found.")
    })?;
    let file_name = source
        .file_name()
        .map(|value| value.to_string_lossy().to_string())
        .unwrap_or_else(|| "nutser".to_string());
    let picked = tauri::async_runtime::spawn_blocking(move || {
        rfd::FileDialog::new()
            .set_title("Save platform component")
            .set_file_name(&file_name)
            .save_file()
    })
    .await
    .map_err(|error| ApiError::internal("save dialog", error))?;
    let Some(destination) = picked else {
        return Ok(None);
    };
    std::fs::copy(&source, &destination)?;
    Ok(Some(destination.to_string_lossy().to_string()))
}

#[tauri::command]
pub async fn save_installers(
    state: State<'_, AppState>,
    installers: Vec<String>,
) -> ApiResult<Option<String>> {
    require_studio(&state)?;
    let sources: Vec<PathBuf> = installers
        .iter()
        .map(|installer| PathBuf::from(installer.trim()))
        .filter(|path| path.is_file())
        .collect();
    if sources.is_empty() {
        return Err(ApiError::validation("There are no installers to save."));
    }
    let picked = tauri::async_runtime::spawn_blocking(|| {
        rfd::FileDialog::new()
            .set_title("Where should the installers be saved?")
            .pick_folder()
    })
    .await
    .map_err(|error| ApiError::internal("save dialog", error))?;
    let Some(directory) = picked else {
        return Ok(None);
    };
    for source in sources {
        let Some(name) = source.file_name() else {
            continue;
        };
        std::fs::copy(&source, directory.join(name))?;
    }
    Ok(Some(directory.to_string_lossy().to_string()))
}

#[tauri::command]
pub fn test_database(
    state: State<'_, AppState>,
    config: DatabaseConfig,
) -> ApiResult<DatabaseInfoDto> {
    require_studio(&state)?;
    config.validate()?;
    if config.is_portable() {
        let dir = std::env::temp_dir().join(format!("nutser-db-test-{}", auth::random_token(6)));
        std::fs::create_dir_all(&dir)?;
        let path = dir.join("nutser.db");
        let result = Database::sqlite(&path).and_then(|database| database.info());
        let _ = std::fs::remove_dir_all(&dir);
        result
    } else {
        db::test_connection(&config)
    }
}

#[tauri::command]
pub fn test_auth_api(
    state: State<'_, AppState>,
    url: String,
) -> ApiResult<String> {
    require_studio(&state)?;
    let api = RemoteApi::new(&url)?;
    api.health()?;
    Ok("Account server is reachable".to_string())
}

#[tauri::command]
pub async fn pick_output_directory() -> ApiResult<Option<String>> {
    let directory = tauri::async_runtime::spawn_blocking(|| {
        rfd::FileDialog::new()
            .set_title("Where should the new launcher be saved?")
            .pick_folder()
            .map(|path| path.to_string_lossy().to_string())
    })
    .await
    .map_err(|error| ApiError::internal("folder dialog", error))?;
    Ok(directory)
}

#[tauri::command]
pub async fn pick_directory(title: Option<String>) -> ApiResult<Option<String>> {
    let directory = tauri::async_runtime::spawn_blocking(move || {
        let dialog = rfd::FileDialog::new();
        let dialog = if let Some(title) = title {
            dialog.set_title(&title)
        } else {
            dialog.set_title("Choose a folder")
        };
        dialog
            .pick_folder()
            .map(|path| path.to_string_lossy().to_string())
    })
    .await
    .map_err(|error| ApiError::internal("folder dialog", error))?;
    Ok(directory)
}

#[tauri::command]
pub async fn pick_game_executable() -> ApiResult<Option<String>> {
    let picked = tauri::async_runtime::spawn_blocking(|| {
        rfd::FileDialog::new()
            .set_title("Choose the game executable")
            .add_filter("Executable files", &["exe", "bat", "cmd"])
            .pick_file()
            .map(|path| path.to_string_lossy().to_string())
    })
    .await
    .map_err(|error| ApiError::internal("file dialog", error))?;
    Ok(picked)
}

#[tauri::command]
pub async fn pick_database_file() -> ApiResult<Option<String>> {
    let picked = tauri::async_runtime::spawn_blocking(|| {
        rfd::FileDialog::new()
            .set_title("Choose the SQLite database file")
            .add_filter("SQLite", &["db", "sqlite", "sqlite3"])
            .pick_file()
            .map(|path| path.to_string_lossy().to_string())
    })
    .await
    .map_err(|error| ApiError::internal("file dialog", error))?;
    Ok(picked)
}

#[tauri::command]
pub async fn pick_logo_file() -> ApiResult<Option<String>> {
    let picked = tauri::async_runtime::spawn_blocking(|| -> ApiResult<Option<String>> {
        let path = rfd::FileDialog::new()
            .set_title("Choose the launcher logo")
            .add_filter("Images", &["png", "jpg", "jpeg", "webp", "svg"])
            .pick_file();
        let Some(path) = path else {
            return Ok(None);
        };
        let bytes = std::fs::read(&path)?;
        if bytes.len() > 1_500_000 {
            return Err(ApiError::validation(
                "The logo is too large. Maximum size is 1.5 MB.",
            ));
        }
        let extension = path
            .extension()
            .and_then(|value| value.to_str())
            .unwrap_or_default()
            .to_lowercase();
        let mime = match extension.as_str() {
            "png" => "image/png",
            "jpg" | "jpeg" => "image/jpeg",
            "webp" => "image/webp",
            "svg" => "image/svg+xml",
            _ => {
                return Err(ApiError::validation(
                    "PNG, JPG, WebP, and SVG logos are supported.",
                ))
            }
        };
        let encoded = base64::engine::general_purpose::STANDARD.encode(bytes);
        Ok(Some(format!("data:{mime};base64,{encoded}")))
    })
    .await
    .map_err(|error| ApiError::internal("logo dialog", error))?;
    picked
}

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct DownloadProgress {
    game_id: String,
    received: u64,
    total: u64,
    stage: String,
}

#[tauri::command]
pub async fn download_game(
    app: AppHandle,
    state: State<'_, AppState>,
    token: String,
    game_id: String,
) -> ApiResult<()> {
    require_player(&state)?;
    state.accounts.lookup_session(&token)?;
    let game = find_game(&state, &game_id)?;
    if game.installed {
        return Ok(());
    }
    if game.download_url.trim().is_empty() {
        return Err(ApiError::new(
            "download_not_configured",
            "No download link is configured for this game.",
        ));
    }
    let url = game.download_url.trim().to_string();
    let executable = PathBuf::from(&game.executable);
    let destination = if game.working_dir.trim().is_empty() {
        executable
            .parent()
            .map(Path::to_path_buf)
            .unwrap_or_else(|| PathBuf::from("."))
    } else {
        PathBuf::from(game.working_dir.trim())
    };
    let game_id_for_task = game.id.clone();
    let app_for_task = app.clone();

    tauri::async_runtime::spawn_blocking(move || {
        download_game_blocking(
            &app_for_task,
            &game_id_for_task,
            &url,
            &destination,
            &executable,
        )
    })
    .await
    .map_err(|error| ApiError::internal("download task", error))?
}

fn download_game_blocking(
    app: &AppHandle,
    game_id: &str,
    url: &str,
    destination: &Path,
    executable: &Path,
) -> ApiResult<()> {
    std::fs::create_dir_all(destination)?;
    let response = ureq::AgentBuilder::new()
        .timeout(std::time::Duration::from_secs(60))
        .build()
        .get(url)
        .call()
        .map_err(|error| {
            eprintln!("[nutser] download: {error}");
            ApiError::new(
                "download_failed",
                "Could not download the game. Check your internet connection.",
            )
        })?;
    let total = response
        .header("Content-Length")
        .and_then(|value| value.parse::<u64>().ok())
        .unwrap_or(0);
    let is_zip = url.to_lowercase().split('?').next().unwrap_or("").ends_with(".zip")
        || response
            .header("Content-Type")
            .map(|value| value.to_lowercase().contains("zip"))
            .unwrap_or(false);

    let temp = destination.join(".nutser-download.tmp");
    {
        let mut reader = response.into_reader();
        let mut file = std::fs::File::create(&temp)?;
        let mut buffer = [0u8; 64 * 1024];
        let mut received = 0u64;
        loop {
            let read = reader.read(&mut buffer)?;
            if read == 0 {
                break;
            }
            file.write_all(&buffer[..read])?;
            received += read as u64;
            let _ = app.emit(
                "game-download",
                DownloadProgress {
                    game_id: game_id.to_string(),
                    received,
                    total,
                    stage: "download".to_string(),
                },
            );
        }
    }

    let _ = app.emit(
        "game-download",
        DownloadProgress {
            game_id: game_id.to_string(),
            received: total,
            total,
            stage: "install".to_string(),
        },
    );

    if is_zip {
        let file = std::fs::File::open(&temp)?;
        let mut archive = zip::ZipArchive::new(file).map_err(|error| {
            ApiError::new(
                "download_failed",
                format!("The downloaded archive is corrupted or not a ZIP file: {error}"),
            )
        })?;
        for index in 0..archive.len() {
            let mut entry = archive.by_index(index).map_err(|error| {
                ApiError::internal("zip entry", error)
            })?;
            let Some(name) = entry.enclosed_name() else {
                continue;
            };
            let output = destination.join(name);
            if entry.is_dir() {
                std::fs::create_dir_all(&output)?;
                continue;
            }
            if let Some(parent) = output.parent() {
                std::fs::create_dir_all(parent)?;
            }
            let mut file = std::fs::File::create(&output)?;
            std::io::copy(&mut entry, &mut file)?;
        }
        let _ = std::fs::remove_file(&temp);
    } else {
        if let Some(parent) = executable.parent() {
            std::fs::create_dir_all(parent)?;
        }
        if temp.as_path() != executable {
            std::fs::copy(&temp, executable)?;
            let _ = std::fs::remove_file(&temp);
        }
    }

    if !executable.is_file() {
        return Err(ApiError::new(
            "download_incomplete",
            "The game downloaded, but the executable was not found. Check the archive link.",
        ));
    }
    let _ = app.emit(
        "game-download",
        DownloadProgress {
            game_id: game_id.to_string(),
            received: total,
            total,
            stage: "done".to_string(),
        },
    );
    Ok(())
}

#[tauri::command]
pub async fn pick_screenshots() -> ApiResult<Vec<String>> {
    let picked = tauri::async_runtime::spawn_blocking(|| -> ApiResult<Vec<String>> {
        let files = rfd::FileDialog::new()
            .set_title("Choose game screenshots")
            .add_filter("Images", &["png", "jpg", "jpeg", "webp"])
            .pick_files()
            .unwrap_or_default();
        let mut result = Vec::new();
        for path in files.into_iter().take(8) {
            let bytes = std::fs::read(&path)?;
            if bytes.len() > 1_500_000 {
                return Err(ApiError::validation(
                    "One of the screenshots is larger than 1.5 MB.",
                ));
            }
            let extension = path
                .extension()
                .and_then(|value| value.to_str())
                .unwrap_or_default()
                .to_lowercase();
            let mime = match extension.as_str() {
                "png" => "image/png",
                "jpg" | "jpeg" => "image/jpeg",
                "webp" => "image/webp",
                _ => continue,
            };
            result.push(format!(
                "data:{mime};base64,{}",
                base64::engine::general_purpose::STANDARD.encode(bytes)
            ));
        }
        Ok(result)
    })
    .await
    .map_err(|error| ApiError::internal("screenshots dialog", error))?;
    picked
}

#[tauri::command]
pub fn open_url(url: String) -> ApiResult<()> {
    let url = url.trim();
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err(ApiError::validation("Invalid link."));
    }
    #[cfg(target_os = "windows")]
    {
        crate::hidden_command("cmd")
            .args(["/C", "start", "", url])
            .spawn()?;
    }
    #[cfg(target_os = "macos")]
    {
        crate::hidden_command("open").arg(url).spawn()?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        crate::hidden_command("xdg-open").arg(url).spawn()?;
    }
    Ok(())
}

#[tauri::command]
pub fn open_path(path: String) -> ApiResult<()> {
    let path = std::path::Path::new(path.trim());
    if !path.exists() {
        return Err(ApiError::not_found("Folder not found."));
    }
    profile::open_in_explorer(path)
}

#[tauri::command]
pub fn run_launcher(state: State<'_, AppState>, executable: String) -> ApiResult<()> {
    require_studio(&state)?;
    let path = std::path::Path::new(executable.trim());
    if !path.is_file() {
        return Err(ApiError::not_found("The launcher executable was not found."));
    }
    crate::hidden_command(path).spawn()?;
    Ok(())
}

#[tauri::command]
pub async fn save_installer(
    state: State<'_, AppState>,
    installer: String,
) -> ApiResult<Option<String>> {
    require_studio(&state)?;
    let source = PathBuf::from(installer.trim());
    if !source.is_file() {
        return Err(ApiError::not_found("The launcher installer was not found."));
    }
    let file_name = source
        .file_name()
        .map(|value| value.to_string_lossy().to_string())
        .unwrap_or_else(|| "launcher-setup.exe".to_string());
    let picked = tauri::async_runtime::spawn_blocking(move || {
        rfd::FileDialog::new()
            .set_title("Save launcher installer")
            .set_file_name(&file_name)
            .add_filter("Windows installer", &["exe"])
            .save_file()
    })
    .await
    .map_err(|error| ApiError::internal("save dialog", error))?;
    let Some(destination) = picked else {
        return Ok(None);
    };
    std::fs::copy(&source, &destination)?;
    Ok(Some(destination.to_string_lossy().to_string()))
}

#[tauri::command]
pub fn register(state: State<'_, AppState>, payload: RegisterPayload) -> ApiResult<SessionDto> {
    require_player(&state)?;
    state.accounts.register(payload)
}

#[tauri::command]
pub fn login(state: State<'_, AppState>, payload: LoginPayload) -> ApiResult<LoginResponse> {
    require_player(&state)?;
    state.accounts.login(payload)
}

#[tauri::command]
pub fn verify_totp(
    state: State<'_, AppState>,
    payload: VerifyTotpPayload,
) -> ApiResult<SessionDto> {
    require_player(&state)?;
    state.accounts.verify_totp(payload)
}

#[tauri::command]
pub fn start_totp_setup(
    state: State<'_, AppState>,
    token: String,
) -> ApiResult<SetupChallengeDto> {
    require_player(&state)?;
    state.accounts.start_totp_setup(&token)
}

#[tauri::command]
pub fn confirm_totp_setup(
    state: State<'_, AppState>,
    token: String,
    payload: ConfirmTotpPayload,
) -> ApiResult<UserDto> {
    require_player(&state)?;
    state.accounts.confirm_totp_setup(&token, payload)
}

#[tauri::command]
pub fn disable_totp(
    state: State<'_, AppState>,
    token: String,
    payload: DisableTotpPayload,
) -> ApiResult<UserDto> {
    require_player(&state)?;
    state.accounts.disable_totp(&token, payload)
}

#[tauri::command]
pub async fn start_email_verification(
    state: State<'_, AppState>,
    token: String,
) -> ApiResult<EmailVerificationStartedDto> {
    require_player(&state)?;
    let accounts = Arc::clone(&state.accounts);
    tauri::async_runtime::spawn_blocking(move || {
        accounts.start_email_verification(&token)
    })
    .await
    .map_err(|error| ApiError::internal("email task", error))?
}

#[tauri::command]
pub fn confirm_email(
    state: State<'_, AppState>,
    token: String,
    payload: ConfirmEmailPayload,
) -> ApiResult<UserDto> {
    require_player(&state)?;
    state.accounts.confirm_email(&token, payload)
}

#[tauri::command]
pub fn restore_session(state: State<'_, AppState>, token: String) -> ApiResult<SessionDto> {
    require_player(&state)?;
    state.accounts.restore_session(&token)
}

#[tauri::command]
pub fn logout(state: State<'_, AppState>, token: String) -> ApiResult<()> {
    state.accounts.logout(&token)
}

#[tauri::command]
pub fn get_dashboard(state: State<'_, AppState>, token: String) -> ApiResult<DashboardDto> {
    require_player(&state)?;
    let snapshot = state.accounts.snapshot(&token, 6)?;
    let mut games = current_games(&state)?;
    for game in &mut games {
        game.available = !game.server_access
            || !state.accounts.is_remote()
            || snapshot.entitlements.iter().any(|id| id == &game.id);
    }
    let game = games
        .first()
        .cloned()
        .ok_or_else(|| ApiError::not_found("There are no games in the launcher."))?;

    let status = {
        let mut runtime = state
            .game
            .lock()
            .map_err(|_| ApiError::internal("game lock", "poisoned"))?;
        game::status(&mut runtime, &game)
    };

    Ok(DashboardDto {
        user: snapshot.user,
        game,
        games,
        status,
        activity: snapshot.activity,
        launch_count: snapshot.launch_count,
        member_since: snapshot.member_since,
        server_time: now(),
    })
}

#[tauri::command]
pub fn launch_game(
    state: State<'_, AppState>,
    token: String,
    game_id: String,
) -> ApiResult<LaunchResultDto> {
    require_player(&state)?;
    let (user, _) = state.accounts.lookup_session(&token)?;
    let profile = find_game(&state, &game_id)?;
    if !profile.installed {
        return Err(ApiError::new(
            "game_not_installed",
            "The game is not installed. Download it in the launcher library.",
        ));
    }
    if profile.server_access && state.accounts.is_remote() {
        let access = state.accounts.entitlements(&token)?;
        if !access.iter().any(|id| id == &profile.id) {
            return Err(ApiError::new(
                "game_access_denied",
                "No access to this game. Ask the administrator for access.",
            ));
        }
    }

    let mut runtime = state
        .game
        .lock()
        .map_err(|_| ApiError::internal("game lock", "poisoned"))?;
    let auth_url = state
        .profile
        .as_ref()
        .map(|profile| profile.auth.server_url().to_string())
        .filter(|url| !url.is_empty());
    let session = GameSession {
        token: &token,
        username: &user.username,
        user_id: user.id,
        auth_url: auth_url.as_deref(),
    };
    let result = game::launch(
        &mut runtime,
        &profile,
        &session,
        Arc::clone(&state.accounts),
    )?;
    drop(runtime);
    state.accounts.record_activity(
        &token,
        "game_launch",
        "Game launch",
        &profile.name,
    )?;
    Ok(result)
}

#[tauri::command]
pub fn get_game_status(state: State<'_, AppState>, token: String) -> ApiResult<GameStatusDto> {
    require_player(&state)?;
    state.accounts.lookup_session(&token)?;
    let games = current_games(&state)?;
    let game = games
        .first()
        .cloned()
        .ok_or_else(|| ApiError::not_found("There are no games in the launcher."))?;
    let mut runtime = state
        .game
        .lock()
        .map_err(|_| ApiError::internal("game lock", "poisoned"))?;
    Ok(game::status(&mut runtime, &game))
}

#[tauri::command]
pub fn stop_game(state: State<'_, AppState>, token: String) -> ApiResult<GameStatusDto> {
    require_player(&state)?;
    state.accounts.lookup_session(&token)?;
    let game = current_games(&state)?
        .first()
        .cloned()
        .ok_or_else(|| ApiError::not_found("There are no games in the launcher."))?;
    let mut runtime = state
        .game
        .lock()
        .map_err(|_| ApiError::internal("game lock", "poisoned"))?;
    let status = game::stop(&mut runtime, &game)?;
    drop(runtime);
    state.accounts.record_activity(
        &token,
        "game",
        "Game stopped",
        &game.name,
    )?;
    Ok(status)
}

#[tauri::command]
pub fn update_profile(
    state: State<'_, AppState>,
    token: String,
    payload: UpdateProfilePayload,
) -> ApiResult<UserDto> {
    require_player(&state)?;
    state.accounts.update_profile(&token, payload)
}

#[tauri::command]
pub fn change_password(
    state: State<'_, AppState>,
    token: String,
    payload: ChangePasswordPayload,
) -> ApiResult<()> {
    require_player(&state)?;
    state.accounts.change_password(&token, payload)
}
