mod accounts;
mod api_server;
mod auth;
mod commands;
mod db;
mod email;
mod error;
mod game;
mod models;
mod profile;
pub mod server;

use accounts::{AccountService, RemoteApi};
use auth::ChallengeStore;
use commands::{AppMode, AppState};
use db::{Database, DatabaseKind};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tauri::Manager;

/// Starts a process without a console window.
///
/// On Windows, `CREATE_NO_WINDOW` is set so games and their console
/// helpers (cmd, bat, scripts) do not flash black windows when started from
/// the built launcher.
pub(crate) fn hidden_command(program: impl AsRef<std::ffi::OsStr>) -> std::process::Command {
    let mut command = std::process::Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    command
}

fn initial_state(app: &tauri::App) -> Result<AppState, Box<dyn std::error::Error>> {
    let exe_path = std::env::current_exe()?;
    let launcher_profile = profile::load_for_executable(&exe_path)?;
    let mode = if launcher_profile.is_some() {
        AppMode::Player
    } else {
        AppMode::Studio
    };

    let app_data = app.path().app_data_dir()?;
    let exe_dir = exe_path.parent().unwrap_or_else(|| Path::new("."));

    let (accounts, profile) = if let Some(launcher_profile) = launcher_profile {
        if launcher_profile.auth.is_server() {
            let api = RemoteApi::new(launcher_profile.auth.server_url())?;
            (AccountService::Remote(api), Some(launcher_profile))
        } else {
            let mut config = launcher_profile.database.clone();
            if config.kind == DatabaseKind::Sqlite {
                if let Some(custom) = std::env::var_os("NUTSER_DB_PATH") {
                    config.sqlite_path = PathBuf::from(custom).to_string_lossy().to_string();
                }
            }

            let database = if config.kind == DatabaseKind::Sqlite {
                let portable_dir = exe_dir.join("data");
                let portable_db = portable_dir.join("nutser.db");
                match Database::connect(&config, Some(&portable_db)) {
                    Ok(database) => database,
                    Err(_) if config.is_portable() => {
                        eprintln!(
                            "[nutser] portable database unavailable; using application folder"
                        );
                        let fallback_dir = app_data.join("players").join(&launcher_profile.id);
                        Database::sqlite(&fallback_dir.join("nutser.db"))?
                    }
                    Err(error) => return Err(error.into()),
                }
            } else {
                let data_dir = app_data.join("players").join(&launcher_profile.id);
                std::fs::create_dir_all(&data_dir)?;
                Database::connect(&config, None)?
            };

            let service = AccountService::Local {
                db: Arc::new(database),
                challenges: Arc::new(ChallengeStore::default()),
                email: launcher_profile.email.clone(),
                game_name: launcher_profile.display_name().to_string(),
            };
            (service, Some(launcher_profile))
        }
    } else {
        let data_dir = app_data.join("studio");
        let database = Database::sqlite(&data_dir.join("nutser.db"))?;
        let service = AccountService::Local {
            db: Arc::new(database),
            challenges: Arc::new(ChallengeStore::default()),
            email: profile::EmailConfig::default(),
            game_name: "Nutser Studio".to_string(),
        };
        (service, None)
    };

    Ok(AppState {
        accounts: Arc::new(accounts),
        game: std::sync::Mutex::new(game::GameRuntime::default()),
        mode,
        profile,
    })
}

/// Builds the finished launcher without launching the Studio UI.
///
/// `nutser.exe --build-launcher <payload.json>` — used for
/// automated client rebuilds. The result is written next to the
/// payload file as `<payload>.result.json`.
fn run_build_cli() -> Option<i32> {
    let mut args = std::env::args().skip(1);
    if args.next().as_deref() != Some("--build-launcher") {
        return None;
    }
    let Some(payload_path) = args.next() else {
        eprintln!("[nutser] --build-launcher: no payload file path specified");
        return Some(2);
    };

    let payload_path = PathBuf::from(payload_path);
    let result_path = payload_path.with_extension("result.json");

    let outcome = std::fs::read_to_string(&payload_path)
        .map_err(|error| format!("failed to read payload: {error}"))
        .and_then(|raw| {
            serde_json::from_str::<profile::BuildLauncherPayload>(&raw)
                .map_err(|error| format!("invalid payload: {error}"))
        })
        .and_then(|payload| {
            profile::build_launcher(&payload).map_err(|error| error.message)
        });

    match outcome {
        Ok(built) => {
            let body = serde_json::to_string_pretty(&built)
                .unwrap_or_else(|_| "{}".to_string());
            let _ = std::fs::write(&result_path, body);
            Some(0)
        }
        Err(message) => {
            let body = serde_json::json!({ "error": message });
            let _ = std::fs::write(&result_path, body.to_string());
            eprintln!("[nutser] launcher build failed: {message}");
            Some(1)
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    if let Some(code) = run_build_cli() {
        std::process::exit(code);
    }

    tauri::Builder::default()
        .setup(|app| {
            let player_mode = std::env::var_os("NUTSER_PROFILE")
                .map(|value| PathBuf::from(value).is_file())
                .unwrap_or(false)
                || std::env::current_exe()
                    .map(|exe| profile::profile_path_for(&exe).is_file())
                    .unwrap_or(false);
            let state = match initial_state(app) {
                Ok(state) => state,
                Err(error) => {
                    if player_mode {
                        eprintln!("[nutser] failed to start launcher");
                    } else {
                        eprintln!("[nutser] failed to start Studio: {error}");
                    }
                    let message = if player_mode {
                        "The launcher could not connect to the account server.\n\n\
                         Check your internet connection. If the error persists, \
                         contact the game administrator."
                            .to_string()
                    } else {
                        format!(
                            "Could not connect to the launcher database.\n\n{error}\n\n\
                             Check the connection string or the database file permissions."
                        )
                    };
                    let _ = rfd::MessageDialog::new()
                        .set_title(if player_mode { "Launcher" } else { "Nutser Studio" })
                        .set_description(&message)
                        .set_level(rfd::MessageLevel::Error)
                        .show();
                    return Err(error);
                }
            };
            if let Some(launcher_profile) = &state.profile {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.set_title(launcher_profile.display_name());
                    // The built launcher opens borderless: no system frame,
                    // fullscreen above the desktop.
                    let _ = window.maximize();
                }
            }
            app.manage(state);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_runtime_info,
            commands::build_launcher,
            commands::get_build_platforms,
            commands::save_runtime,
            commands::save_installers,
            commands::test_database,
            commands::test_auth_api,
            commands::pick_output_directory,
            commands::pick_directory,
            commands::pick_game_executable,
            commands::pick_database_file,
            commands::pick_logo_file,
            commands::pick_screenshots,
            commands::download_game,
            commands::open_url,
            commands::open_path,
            commands::run_launcher,
            commands::save_installer,
            commands::register,
            commands::login,
            commands::verify_totp,
            commands::start_totp_setup,
            commands::confirm_totp_setup,
            commands::disable_totp,
            commands::start_email_verification,
            commands::confirm_email,
            commands::restore_session,
            commands::logout,
            commands::get_dashboard,
            commands::launch_game,
            commands::get_game_status,
            commands::stop_game,
            commands::update_profile,
            commands::change_password
        ])
        .run(tauri::generate_context!())
        .expect("error while running Nutser Studio");
}
