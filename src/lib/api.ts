import { invoke } from "@tauri-apps/api/core";
import type {
  BuildPlatform,
  BuildPayload,
  BuildResult,
  Dashboard,
  DatabaseConfig,
  DatabaseInfo,
  EmailVerificationStarted,
  GameStatus,
  LaunchResult,
  LoginResponse,
  RuntimeInfo,
  Session,
  SetupChallenge,
  User,
} from "./types";
import { mockCommand, isPreviewMode } from "./mock";

export const isTauri =
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export class NutserError extends Error {
  code: string;

  constructor(message: string, code = "unknown") {
    super(message);
    this.name = "NutserError";
    this.code = code;
  }
}

function normalizeError(value: unknown): NutserError {
  if (value instanceof NutserError) return value;
  if (typeof value === "string") return new NutserError(value);
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    if (typeof record.message === "string") {
      return new NutserError(
        record.message,
        typeof record.code === "string" ? record.code : "unknown",
      );
    }
  }
  return new NutserError("Could not perform the action. Please try again.");
}

async function command<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  try {
    if (isTauri) {
      return await invoke<T>(name, args);
    }
    if (isPreviewMode) {
      return (await mockCommand(name, args ?? {})) as T;
    }
    throw new NutserError("The application is running outside Tauri. Use npm run tauri dev.");
  } catch (error) {
    throw normalizeError(error);
  }
}

export const api = {
  runtime: () => command<RuntimeInfo>("get_runtime_info"),

  buildLauncher: (payload: BuildPayload) =>
    command<BuildResult>("build_launcher", { payload }),

  buildPlatforms: () =>
    command<BuildPlatform[]>("get_build_platforms"),

  saveRuntime: (platform: string) =>
    command<string | null>("save_runtime", { platform }),

  testDatabase: (config: DatabaseConfig) =>
    command<DatabaseInfo>("test_database", { config }),

  testAuthApi: (url: string) =>
    command<string>("test_auth_api", { url }),

  pickDatabaseFile: () => command<string | null>("pick_database_file"),

  pickOutputDirectory: () => command<string | null>("pick_output_directory"),

  pickDirectory: (title?: string) =>
    command<string | null>("pick_directory", { title: title ?? null }),

  pickGameExecutable: () => command<string | null>("pick_game_executable"),

  pickLogoFile: () => command<string | null>("pick_logo_file"),

  pickScreenshots: () => command<string[]>("pick_screenshots"),

  openUrl: (url: string) => command<void>("open_url", { url }),

  openPath: (path: string) => command<void>("open_path", { path }),

  runLauncher: (executable: string) =>
    command<void>("run_launcher", { executable }),

  saveInstaller: (installer: string) =>
    command<string | null>("save_installer", { installer }),

  saveInstallers: (installers: string[]) =>
    command<string | null>("save_installers", { installers }),

  register: (payload: {
    username: string;
    email: string;
    password: string;
    remember: boolean;
  }) => command<Session>("register", { payload }),

  login: (payload: { identifier: string; password: string; remember: boolean }) =>
    command<LoginResponse>("login", { payload }),

  verifyTotp: (payload: { challenge: string; code: string; remember: boolean }) =>
    command<Session>("verify_totp", { payload }),

  startTotpSetup: (token: string) =>
    command<SetupChallenge>("start_totp_setup", { token }),

  confirmTotpSetup: (
    token: string,
    payload: { challenge: string; code: string },
  ) => command<User>("confirm_totp_setup", { token, payload }),

  disableTotp: (token: string, payload: { password: string }) =>
    command<User>("disable_totp", { token, payload }),

  startEmailVerification: (token: string) =>
    command<EmailVerificationStarted>("start_email_verification", { token }),

  confirmEmail: (token: string, payload: { code: string }) =>
    command<User>("confirm_email", { token, payload }),

  restoreSession: (token: string) =>
    command<Session>("restore_session", { token }),

  logout: (token: string) => command<void>("logout", { token }),

  dashboard: (token: string) => command<Dashboard>("get_dashboard", { token }),

  launchGame: (token: string, gameId: string) =>
    command<LaunchResult>("launch_game", { token, gameId }),

  downloadGame: (token: string, gameId: string) =>
    command<void>("download_game", { token, gameId }),

  gameStatus: (token: string) =>
    command<GameStatus>("get_game_status", { token }),

  stopGame: (token: string) => command<GameStatus>("stop_game", { token }),

  updateProfile: (
    token: string,
    payload: { displayName: string; email: string },
  ) => command<User>("update_profile", { token, payload }),

  changePassword: (
    token: string,
    payload: { currentPassword: string; newPassword: string },
  ) => command<void>("change_password", { token, payload }),

  demoLogin: () => command<Session>("preview_demo_login"),
};

export { isPreviewMode };
