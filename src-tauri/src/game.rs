use crate::accounts::AccountService;
use crate::api_server::{self, GameApi};
use crate::db::now;
use crate::error::{ApiError, ApiResult};
use crate::models::{GameProfileDto, GameStatusDto, LaunchResultDto};
use std::ffi::OsStr;
use std::path::Path;
use std::process::Child;
use std::sync::Arc;
use sysinfo::System;

#[derive(Default)]
pub struct GameRuntime {
    pub child: Option<Child>,
    pub pid: Option<u32>,
    pub started_at: Option<i64>,
    game_id: Option<String>,
    api: Option<GameApi>,
}

/// Game session data. The game does not get database access: only
/// a one-time token and the launcher's local API.
pub struct GameSession<'a> {
    pub token: &'a str,
    pub username: &'a str,
    pub user_id: i64,
    pub auth_url: Option<&'a str>,
}

pub fn launch(
    runtime: &mut GameRuntime,
    profile: &GameProfileDto,
    session: &GameSession<'_>,
    accounts: Arc<AccountService>,
) -> ApiResult<LaunchResultDto> {
    if !profile.configured {
        return Err(ApiError::new(
            "game_not_configured",
            "The game is not connected to this launcher.",
        ));
    }

    if runtime.child.is_some() {
        if let Some(child) = runtime.child.as_mut() {
            if child.try_wait().ok().flatten().is_none() {
                return Err(ApiError::conflict("The game is already running."));
            }
        }
        runtime.child = None;
        runtime.pid = None;
        runtime.started_at = None;
        runtime.game_id = None;
        runtime.api = None;
    }

    if process_pid(&profile.executable).is_some() {
        return Err(ApiError::conflict("The game is already running."));
    }

    let executable = Path::new(&profile.executable);
    let mut command = crate::hidden_command(executable);
    if !profile.arguments.is_empty() {
        let args = shlex::split(&profile.arguments).ok_or_else(|| {
            ApiError::validation("Could not parse the launch arguments.")
        })?;
        command.args(args);
    }
    if !profile.working_dir.is_empty() {
        command.current_dir(&profile.working_dir);
    } else if let Some(parent) = executable.parent() {
        command.current_dir(parent);
    }

    let api = api_server::start(accounts, profile.name.clone())?;
    command.env("NUTSER_SESSION", session.token);
    command.env("NUTSER_USER", session.username);
    command.env("NUTSER_USER_ID", session.user_id.to_string());
    command.env("NUTSER_API_URL", &api.url);
    command.env("NUTSER_API_KEY", &api.key);
    if !profile.server.trim().is_empty() {
        command.env("NUTSER_GAME_SERVER", profile.server.trim());
        // Compatibility with the Triad Ops master server.
        command.env("TRIAD_MASTER_ADDR", profile.server.trim());
    }
    if !profile.server_name.trim().is_empty() {
        command.env("NUTSER_GAME_SERVER_NAME", profile.server_name.trim());
    }
    if let Some(auth_url) = session.auth_url.filter(|url| !url.trim().is_empty()) {
        command.env("NUTSER_AUTH_URL", auth_url.trim());
    }

    let child = match command.spawn() {
        Ok(child) => child,
        Err(error) => {
            return Err(ApiError::internal(
                "game spawn",
                format!("{}: {error}", profile.executable),
            ))
        }
    };
    let pid = child.id();
    let started_at = now();

    runtime.child = Some(child);
    runtime.pid = Some(pid);
    runtime.started_at = Some(started_at);
    runtime.game_id = Some(profile.id.clone());
    runtime.api = Some(api);

    Ok(LaunchResultDto { pid, started_at })
}

pub fn status(runtime: &mut GameRuntime, profile: &GameProfileDto) -> GameStatusDto {
    if !profile.configured {
        return GameStatusDto {
            running: false,
            pid: None,
            started_at: None,
            game_id: None,
        };
    }

    if let Some(child) = runtime.child.as_mut() {
        match child.try_wait() {
            Ok(None) => {
                return GameStatusDto {
                    running: true,
                    pid: runtime.pid,
                    started_at: runtime.started_at,
                    game_id: runtime.game_id.clone(),
                };
            }
            _ => {
                runtime.child = None;
                runtime.pid = None;
                runtime.started_at = None;
                runtime.game_id = None;
            }
        }
    }

    if let Some(pid) = process_pid(&profile.executable) {
        return GameStatusDto {
            running: true,
            pid: Some(pid),
            started_at: None,
            game_id: runtime.game_id.clone(),
        };
    }

    runtime.api = None;
    runtime.game_id = None;
    GameStatusDto {
        running: false,
        pid: None,
        started_at: None,
        game_id: None,
    }
}

pub fn stop(runtime: &mut GameRuntime, profile: &GameProfileDto) -> ApiResult<GameStatusDto> {
    runtime.api = None;
    runtime.game_id = None;
    if let Some(mut child) = runtime.child.take() {
        let _ = child.kill();
        let _ = child.wait();
        runtime.pid = None;
        runtime.started_at = None;
    } else if profile.configured {
        if let Some(pid) = process_pid(&profile.executable) {
            let mut system = System::new_all();
            system.refresh_all();
            if let Some(process) = system.process(sysinfo::Pid::from_u32(pid)) {
                let _ = process.kill();
            }
        }
    }

    Ok(GameStatusDto {
        running: false,
        pid: None,
        started_at: None,
        game_id: None,
    })
}

fn process_pid(executable: &str) -> Option<u32> {
    let file_name = Path::new(executable)
        .file_name()?
        .to_string_lossy()
        .to_string();
    if file_name.is_empty() {
        return None;
    }
    let mut system = System::new_all();
    system.refresh_processes(sysinfo::ProcessesToUpdate::All, true);
    let process_name = OsStr::new(&file_name);
    let pid = system
        .processes_by_exact_name(process_name)
        .next()
        .map(|process| process.pid().as_u32());
    pid
}
