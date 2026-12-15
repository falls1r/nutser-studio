import { NutserError } from "./api";
import type {
  Activity,
  BuildArtifact,
  BuildPayload,
  BuildPlatform,
  BuildResult,
  Dashboard,
  DatabaseConfig,
  DatabaseInfo,
  EmailVerificationStarted,
  GameProfile,
  GameStatus,
  LoginResponse,
  RuntimeInfo,
  Session,
  SetupChallenge,
  User,
} from "./types";

export const isPreviewMode =
  typeof window !== "undefined" && !("__TAURI_INTERNALS__" in window);

const params = new URLSearchParams(typeof window !== "undefined" ? window.location.search : "");
export const previewMode = params.get("mode") === "player" ? "player" : "studio";

const SESSION_KEY = `nutser.preview.session.${previewMode}`;
const USERS_KEY = "nutser.preview.users";

interface MockUser extends User {
  password: string;
  secret: string;
}

const demoUser: MockUser = {
  id: 1,
  username: "nutser",
  email: "demo@nutser.gg",
  displayName: "Nutser",
  createdAt: 1736899200,
  lastLoginAt: Math.floor(Date.now() / 1000) - 4200,
  totpEnabled: true,
  emailVerified: true,
  emailVerifiedAt: 1736985600,
  password: "Nutser2026!",
  secret: "JBSWY3DPEHPK3PXP",
};

const profile = {
  schemaVersion: 4,
  id: "preview01",
  launcherName: "Nutser",
  gameName: "Nutser Game's",
  gameExecutable: "C:\\Games\\Nutser Game's\\NutserGames.exe",
  gameArguments: "-dx12 -novid",
  gameWorkingDir: "C:\\Games\\Nutser Game's",
  studioVersion: "1.0.0",
  createdAt: 1736899200,
  database: { kind: "sqlite", sqlitePath: "", url: "" } as DatabaseConfig,
  email: {
    smtpHost: "smtp.example.com",
    smtpPort: 587,
    smtpUser: "",
    smtpPassword: "",
    fromEmail: "no-reply@example.com",
    fromName: "Nutser",
    security: "starttls",
  },
  auth: { mode: "local", serverUrl: "" },
  logoDataUrl: "",
  twoFactor: true,
  emailConfirmation: true,
  games: [
    {
      id: "neon",
      name: "Nutser Game's",
      executable: "C:\\Games\\Nutser Game's\\NutserGames.exe",
      arguments: "-dx12 -novid",
      workingDir: "C:\\Games\\Nutser Game's",
      server: "127.0.0.1:27010",
      serverName: "RU1",
      description:
        "### Welcome to Nutser Game's\n\nA tactical shooter in a neon city.\n\n- Modes: **assault** and `escort`\n- Ranking and seasonal rewards\n\n> Play as a team and listen to your squadmates.",
      downloadUrl: "",
      installed: true,
      screenshots: [
        "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 640 360'%3E%3Cdefs%3E%3ClinearGradient id='g' x1='0' y1='0' x2='1' y2='1'%3E%3Cstop stop-color='%2306142f'/%3E%3Cstop offset='1' stop-color='%23246b8f'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect width='640' height='360' fill='url(%23g)'/%3E%3Ccircle cx='520' cy='90' r='120' fill='%23ffffff' opacity='.08'/%3E%3Ctext x='40' y='200' fill='%23ffffff' font-family='Segoe UI' font-size='52' font-weight='300'%3ENutser Game's%3C/text%3E%3Ctext x='42' y='240' fill='%23ffffff' opacity='.6' font-family='Segoe UI' font-size='18'%3ETACTICAL URBAN COMBAT%3C/text%3E%3C/svg%3E",
      ],
      trailerUrl: "",
      role: "main",
      serverAccess: false,
      available: true,
    },
    {
      id: "triad",
      name: "Triad Ops",
      executable: "C:\\Games\\Triad Ops\\triad_ops.exe",
      arguments: "",
      workingDir: "C:\\Games\\Triad Ops",
      server: "127.0.0.1:27010",
      serverName: "RU1",
      description: "### Triad Ops\n\nAn additional game available in the launcher.",
      downloadUrl: "",
      installed: true,
      screenshots: [],
      trailerUrl: "",
      role: "extra",
      serverAccess: true,
      available: false,
    },
  ],
};

let gameRunning = false;
let gamePid: number | null = null;
let gameStartedAt: number | null = null;
let activeGameId: string | null = null;
let pendingUser: MockUser | null = null;
let pendingChallenge = "";
const pendingTotpChallenge = "preview-totp-setup";
let emailCodeRequested = false;

function now() {
  return Math.floor(Date.now() / 1000);
}

function loadUsers(): MockUser[] {
  try {
    const raw = localStorage.getItem(USERS_KEY);
    if (raw) {
      const users = JSON.parse(raw) as MockUser[];
      if (
        users.some(
          (user) => user.id === demoUser.id && "emailVerified" in user,
        )
      ) {
        return users;
      }
    }
  } catch {
    // preview storage can be reset at any time
  }
  return [demoUser];
}

function saveUsers(users: MockUser[]) {
  localStorage.setItem(USERS_KEY, JSON.stringify(users));
}

function publicUser(user: MockUser): User {
  const { password: _password, secret: _secret, ...rest } = user;
  return rest;
}

function loadSession(): Session | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const session = JSON.parse(raw) as Session;
    if (session.expiresAt < now()) {
      localStorage.removeItem(SESSION_KEY);
      return null;
    }
    return session;
  } catch {
    return null;
  }
}

function saveSession(session: Session) {
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

function makeSession(user: MockUser): Session {
  const session: Session = {
    token: `preview-${user.id}-${Date.now()}`,
    expiresAt: now() + 30 * 24 * 60 * 60,
    user: publicUser(user),
  };
  saveSession(session);
  return session;
}

function requireSession(): Session {
  const session = loadSession();
  if (!session) throw new NutserError("The session has expired. Sign in again.", "unauthorized");
  return session;
}

function pseudoQr(): string {
  const modules = 29;
  const cell = 10;
  const quiet = 4;
  const size = (modules + quiet * 2) * cell;
  let seed = 73013;
  const random = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  let rects = "";
  const finder = (x: number, y: number) => {
    for (let row = 0; row < 7; row += 1) {
      for (let col = 0; col < 7; col += 1) {
        const border = row === 0 || row === 6 || col === 0 || col === 6;
        const core = row >= 2 && row <= 4 && col >= 2 && col <= 4;
        if (border || core) {
          rects += `<rect x="${(x + col + quiet) * cell}" y="${(y + row + quiet) * cell}" width="${cell}" height="${cell}"/>`;
        }
      }
    }
  };
  finder(0, 0);
  finder(modules - 7, 0);
  finder(0, modules - 7);
  for (let y = 0; y < modules; y += 1) {
    for (let x = 0; x < modules; x += 1) {
      const inFinder =
        (x < 8 && y < 8) ||
        (x >= modules - 8 && y < 8) ||
        (x < 8 && y >= modules - 8);
      if (!inFinder && random() > 0.52) {
        rects += `<rect x="${(x + quiet) * cell}" y="${(y + quiet) * cell}" width="${cell}" height="${cell}"/>`;
      }
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><rect width="100%" height="100%" fill="#ffffff"/><g fill="#081120">${rects}</g></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function setupFor(account: string): SetupChallenge["setup"] {
  return {
    secret: "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP",
    otpauthUrl: `otpauth://totp/Neon%20Horizon:${encodeURIComponent(account)}?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=Neon%20Horizon`,
    qrDataUrl: pseudoQr(),
    issuer: "Nutser Game's",
    account,
  };
}

function activities(): Activity[] {
  const base = now();
  const list: Activity[] = [
    {
      id: 5,
      kind: "game",
      title: gameRunning ? "Game launched" : "Session ended",
      detail: gameRunning ? "Nutser Game's · PID 4820" : "Nutser Game's · 1 h 42 min",
      createdAt: base - 600,
    },
    {
      id: 4,
      kind: "security",
      title: "Sign-in confirmed",
      detail: "Google Authenticator · Windows",
      createdAt: base - 4200,
    },
    {
      id: 3,
      kind: "game_launch",
      title: "Game launch",
      detail: "Nutser Game's · 2 h 15 min",
      createdAt: base - 7800,
    },
    {
      id: 2,
      kind: "account",
      title: "Profile updated",
      detail: "Changes saved",
      createdAt: base - 86400,
    },
    {
      id: 1,
      kind: "security",
      title: "Two-factor authentication is active",
      detail: "Google Authenticator connected",
      createdAt: base - 172800,
    },
  ];
  return list;
}

function redactUrl(url: string): string {
  const schemeEnd = url.indexOf("://");
  if (schemeEnd === -1) return url;
  const scheme = url.slice(0, schemeEnd);
  const rest = url.slice(schemeEnd + 3);
  const at = rest.lastIndexOf("@");
  if (at === -1) return url;
  const credentials = rest.slice(0, at);
  const host = rest.slice(at + 1);
  const colon = credentials.indexOf(":");
  return colon === -1
    ? `${scheme}://${host}`
    : `${scheme}://${credentials.slice(0, colon)}:****@${host}`;
}

function testDatabaseInfo(config: DatabaseConfig): DatabaseInfo {
  const backend =
    config.kind === "postgres"
      ? "PostgreSQL"
      : config.kind === "mysql"
        ? "MySQL / MariaDB"
        : "SQLite";
  const path =
    config.kind === "sqlite"
      ? config.sqlitePath.trim() || "data/nutser.db (portable)"
      : redactUrl(config.url.trim());
  return {
    backend,
    path,
    sizeBytes: config.kind === "sqlite" ? 40960 : 0,
    users: 0,
    sessions: 0,
    engineVersion:
      config.kind === "sqlite"
        ? "3.50.4"
        : config.kind === "postgres"
          ? "16.6"
          : "8.4",
  };
}

function gameProfiles(): GameProfile[] {
  return profile.games.map((game) => ({
    ...game,
    configured: true,
  }));
}

function dashboard(session: Session): Dashboard {
  const users = loadUsers();
  const current = users.find((user) => user.id === session.user.id) ?? demoUser;
  const games = gameProfiles();
  return {
    user: publicUser(current),
    game: games[0],
    games,
    status: {
      running: gameRunning,
      pid: gameRunning ? gamePid : null,
      startedAt: gameRunning ? gameStartedAt : null,
      gameId: gameRunning ? activeGameId : null,
    },
    activity: activities(),
    launchCount: 12,
    memberSince: current.createdAt,
    serverTime: now(),
  };
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function requirePayload<T>(args: Record<string, unknown>): T {
  return args.payload as T;
}

export async function mockCommand(
  name: string,
  args: Record<string, unknown>,
): Promise<unknown> {
  if (previewMode === "studio") {
    switch (name) {
      case "get_runtime_info":
        return {
          mode: "studio",
          appVersion: "1.0.0",
          profile: null,
          devBuild: false,
        } satisfies RuntimeInfo;
      case "pick_game_executable":
        await delay(180);
        return "C:\\Games\\Nutser Game's\\NutserGames.exe";
      case "pick_logo_file":
        await delay(180);
        return "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='14' fill='%2306142f'/%3E%3Cpath d='M32 8l14 10v28L32 56 18 46V18z' fill='%23fff'/%3E%3Cpath d='M24 24h6l10 14V24h6v24h-6L30 34v14h-6z' fill='%2306142f'/%3E%3C/svg%3E";
      case "pick_screenshots":
        await delay(200);
        return [
          "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 640 360'%3E%3Crect width='640' height='360' fill='%2306142f'/%3E%3Ctext x='40' y='190' fill='%23fff' font-family='Segoe UI' font-size='46' font-weight='300'%3ENutser Game's%3C/text%3E%3C/svg%3E",
        ];
      case "pick_database_file":
        await delay(180);
        return "C:\\Games\\Nutser Game's\\accounts.db";
      case "test_database": {
        const config = args.config as DatabaseConfig;
        await delay(650);
        if (config.kind !== "sqlite" && !config.url.trim()) {
          throw new NutserError("Enter the database connection string.", "validation_error");
        }
        return testDatabaseInfo(config);
      }
      case "test_auth_api": {
        const url = String(args.url ?? "");
        await delay(600);
        if (!url.startsWith("http://") && !url.startsWith("https://")) {
          throw new NutserError("Enter the HTTPS address of the account server.", "validation_error");
        }
        return "Account server is reachable";
      }
      case "pick_output_directory":
      case "pick_directory":
        await delay(180);
        return "C:\\Games\\Launchers";
      case "get_build_platforms":
        await delay(160);
        return [
          { id: "win-x64", label: "Windows x64", os: "windows", arch: "x64", available: true, kind: "current", runtimePath: null },
          { id: "win-x86", label: "Windows x86", os: "windows", arch: "x86", available: true, kind: "bundled", runtimePath: null },
          { id: "win-arm64", label: "Windows ARM64", os: "windows", arch: "arm64", available: true, kind: "bundled", runtimePath: null },
          { id: "linux-x64", label: "Linux x64", os: "linux", arch: "x64", available: true, kind: "bundled", runtimePath: null },
          { id: "linux-arm64", label: "Linux ARM64", os: "linux", arch: "arm64", available: false, kind: "missing", runtimePath: null },
        ] satisfies BuildPlatform[];
      case "build_launcher": {
        const payload = requirePayload<BuildPayload>(args);
        const launcherName = payload.launcherName?.trim() || payload.gameName;
        const labels: Record<string, string> = {
          "win-x64": "Windows x64",
          "win-x86": "Windows x86",
          "win-arm64": "Windows ARM64",
          "linux-x64": "Linux x64",
          "linux-arm64": "Linux ARM64",
        };
        const targets = payload.targets?.length ? payload.targets : ["win-x64"];
        const artifacts: BuildArtifact[] = targets.map((target) => {
          const arch = target.split("-").pop() ?? "x64";
          const linux = target.startsWith("linux");
          const directory = `${payload.outputDir}\\${launcherName}\\${target}`;
          return {
            platform: target,
            label: labels[target] ?? target,
            directory,
            executable: `${directory}\\${launcherName}${linux ? "" : ".exe"}`,
            installer: linux
              ? `${payload.outputDir}\\${launcherName}_1.0.3_linux-${arch}.run`
              : `${payload.outputDir}\\${launcherName}_1.0.3_${arch}-setup.exe`,
          };
        });
        const first = artifacts[0];
        await delay(900);
        return {
          directory: first.directory,
          executable: first.executable,
          installer: first.installer,
          artifacts,
          profileId: "preview01",
          launcherName,
          gameName: payload.gameName,
          database:
            payload.auth?.mode === "server"
              ? "online server"
              : payload.database.kind === "sqlite"
                ? payload.database.sqlitePath.trim() || "data/nutser.db (portable)"
                : redactUrl(payload.database.url.trim()),
          auth:
            payload.auth?.mode === "server"
              ? `Server: ${payload.auth.serverUrl}`
              : "Local accounts",
          devBuild: false,
        } satisfies BuildResult;
      }
      case "open_path":
      case "run_launcher":
      case "save_installer":
      case "save_runtime":
      case "save_installers":
        return null;
      default:
        throw new NutserError("This action is only available in the built launcher.", "studio_mode");
    }
  }

  switch (name) {
    case "get_runtime_info":
      return {
        mode: "player",
        appVersion: "1.0.0",
        profile: {
          ...profile,
          database: { kind: "sqlite", sqlitePath: "", url: "" },
          email: {
            smtpHost: "",
            smtpPort: 0,
            smtpUser: "",
            smtpPassword: "",
            fromEmail: "",
            fromName: "",
            security: "",
          },
          auth: { mode: "", serverUrl: "" },
        },
        devBuild: false,
      } satisfies RuntimeInfo;

    case "preview_demo_login":
      return makeSession(demoUser);

    case "restore_session":
      return requireSession();

    case "logout":
      localStorage.removeItem(SESSION_KEY);
      return null;

    case "register": {
      const payload = requirePayload<{ username: string; email: string; password: string }>(args);
      const users = loadUsers();
      if (users.some((user) => user.username.toLowerCase() === payload.username.toLowerCase())) {
        throw new NutserError("This username is already taken.", "conflict");
      }
      if (users.some((user) => user.email.toLowerCase() === payload.email.toLowerCase())) {
        throw new NutserError("An account with this e-mail already exists.", "conflict");
      }
      const created: MockUser = {
        id: Math.max(...users.map((user) => user.id)) + 1,
        username: payload.username,
        email: payload.email.toLowerCase(),
        displayName: payload.username,
        createdAt: now(),
        lastLoginAt: now(),
        totpEnabled: false,
        emailVerified: false,
        emailVerifiedAt: null,
        password: payload.password,
        secret: "JBSWY3DPEHPK3PXP",
      };
      saveUsers([...users, created]);
      pendingUser = created;
      pendingChallenge = "";
      return makeSession(created);
    }

    case "login": {
      const payload = requirePayload<{ identifier: string; password: string }>(args);
      const users = loadUsers();
      const found = users.find(
        (user) =>
          (user.username.toLowerCase() === payload.identifier.toLowerCase() ||
            user.email.toLowerCase() === payload.identifier.toLowerCase()) &&
          user.password === payload.password,
      );
      if (!found) {
        throw new NutserError("Incorrect username or password.", "invalid_credentials");
      }
      if (!found.totpEnabled) {
        const users = loadUsers().map((user) =>
          user.id === found.id ? { ...user, lastLoginAt: now() } : user,
        );
        saveUsers(users);
        const updated = users.find((user) => user.id === found.id) ?? found;
        return {
          status: "authenticated",
          session: makeSession(updated),
        } satisfies LoginResponse;
      }
      pendingUser = found;
      pendingChallenge = `preview-login-${Date.now()}`;
      return {
        status: "totpRequired",
        challenge: pendingChallenge,
        expiresAt: now() + 600,
      } satisfies LoginResponse;
    }

    case "verify_totp": {
      const payload = requirePayload<{ challenge: string; code: string; remember: boolean }>(args);
      if (!pendingUser || payload.challenge !== pendingChallenge) {
        throw new NutserError("The code has expired. Start signing in again.", "challenge_expired");
      }
      if (!/^\d{6}$/.test(payload.code.replace(/\s/g, ""))) {
        throw new NutserError("Invalid code. Attempts remaining: 4.", "invalid_code");
      }
      const users = loadUsers().map((user) =>
        user.id === pendingUser?.id ? { ...user, totpEnabled: true, lastLoginAt: now() } : user,
      );
      saveUsers(users);
      const updated = users.find((user) => user.id === pendingUser?.id) ?? pendingUser;
      return makeSession(updated);
    }

    case "start_totp_setup": {
      const session = requireSession();
      return {
        challenge: pendingTotpChallenge,
        expiresAt: now() + 600,
        setup: setupFor(session.user.email),
      } satisfies SetupChallenge;
    }

    case "confirm_totp_setup": {
      const session = requireSession();
      const payload = requirePayload<{ challenge: string; code: string }>(args);
      if (payload.challenge !== pendingTotpChallenge) {
        throw new NutserError("The setup session has expired. Start again.", "challenge_expired");
      }
      if (!/^\d{6}$/.test(payload.code.replace(/\s/g, ""))) {
        throw new NutserError("Enter the 6-digit code from the app.", "invalid_code");
      }
      const users = loadUsers().map((user) =>
        user.id === session.user.id ? { ...user, totpEnabled: true } : user,
      );
      saveUsers(users);
      const updated = users.find((user) => user.id === session.user.id);
      if (!updated) throw new NutserError("Account not found.", "not_found");
      const next = { ...session, user: publicUser(updated) };
      saveSession(next);
      return next.user;
    }

    case "disable_totp": {
      const session = requireSession();
      const payload = requirePayload<{ password: string }>(args);
      const users = loadUsers();
      const current = users.find((user) => user.id === session.user.id);
      if (!current || current.password !== payload.password) {
        throw new NutserError("Incorrect password.", "invalid_password");
      }
      saveUsers(
        users.map((user) =>
          user.id === session.user.id ? { ...user, totpEnabled: false } : user,
        ),
      );
      const updated = loadUsers().find((user) => user.id === session.user.id);
      if (!updated) throw new NutserError("Account not found.", "not_found");
      const next = { ...session, user: publicUser(updated) };
      saveSession(next);
      return next.user;
    }

    case "start_email_verification": {
      const session = requireSession();
      if (session.user.emailVerified) {
        throw new NutserError("This e-mail is already confirmed.", "email_already_verified");
      }
      await delay(500);
      emailCodeRequested = true;
      return {
        email: session.user.email,
        expiresAt: now() + 600,
        resendAfter: 60,
      } satisfies EmailVerificationStarted;
    }

    case "confirm_email": {
      const session = requireSession();
      const payload = requirePayload<{ code: string }>(args);
      if (!emailCodeRequested) {
        throw new NutserError("No code has been requested. Click “Confirm e-mail”.", "email_code_missing");
      }
      if (!/^\d{6}$/.test(payload.code.replace(/\s/g, ""))) {
        throw new NutserError("Invalid code. Attempts remaining: 4.", "invalid_code");
      }
      const users = loadUsers().map((user) =>
        user.id === session.user.id
          ? { ...user, emailVerified: true, emailVerifiedAt: now() }
          : user,
      );
      saveUsers(users);
      emailCodeRequested = false;
      const updated = users.find((user) => user.id === session.user.id);
      if (!updated) throw new NutserError("Account not found.", "not_found");
      const next = { ...session, user: publicUser(updated) };
      saveSession(next);
      return next.user;
    }

    case "get_dashboard": {
      const session = requireSession();
      return dashboard(session);
    }

    case "download_game":
      requireSession();
      await delay(1500);
      return null;

    case "launch_game": {
      requireSession();
      const gameId = String(args.gameId ?? "");
      if (!gameId) throw new NutserError("No game selected.", "validation_error");
      const game = profile.games.find((entry) => entry.id === gameId);
      if (!game) throw new NutserError("Game not found.", "not_found");
      if (game.serverAccess && !game.available) {
        throw new NutserError(
          "No access to this game. Ask the administrator for access.",
          "game_access_denied",
        );
      }
      gameRunning = true;
      activeGameId = gameId;
      gamePid = 4820;
      gameStartedAt = now();
      await delay(650);
      return { pid: gamePid, startedAt: gameStartedAt };
    }

    case "stop_game":
      requireSession();
      gameRunning = false;
      activeGameId = null;
      gamePid = null;
      gameStartedAt = null;
      return {
        running: false,
        pid: null,
        startedAt: null,
        gameId: null,
      } satisfies GameStatus;

    case "get_game_status":
      requireSession();
      return {
        running: gameRunning,
        pid: gamePid,
        startedAt: gameStartedAt,
        gameId: gameRunning ? activeGameId : null,
      } satisfies GameStatus;

    case "open_path":
      return null;

    case "update_profile": {
      const session = requireSession();
      const payload = requirePayload<{ displayName: string; email: string }>(args);
      const users = loadUsers().map((user) =>
        user.id === session.user.id
          ? {
              ...user,
              displayName: payload.displayName,
              email: payload.email,
              ...(user.email.toLowerCase() === payload.email.toLowerCase()
                ? {}
                : { emailVerified: false, emailVerifiedAt: null }),
            }
          : user,
      );
      saveUsers(users);
      const updated = users.find((user) => user.id === session.user.id);
      if (!updated) throw new NutserError("Account not found.", "not_found");
      const next = { ...session, user: publicUser(updated) };
      saveSession(next);
      return next.user;
    }

    case "change_password": {
      const session = requireSession();
      const payload = requirePayload<{ currentPassword: string; newPassword: string }>(args);
      const users = loadUsers();
      const current = users.find((user) => user.id === session.user.id);
      if (!current || current.password !== payload.currentPassword) {
        throw new NutserError("The current password is incorrect.", "invalid_password");
      }
      if (payload.newPassword.length < 8) {
        throw new NutserError("The password must be at least 8 characters long.", "validation_error");
      }
      saveUsers(
        users.map((user) =>
          user.id === session.user.id ? { ...user, password: payload.newPassword } : user,
        ),
      );
      return null;
    }

    default:
      throw new NutserError("This command is not available in preview mode.", "preview");
  }
}
