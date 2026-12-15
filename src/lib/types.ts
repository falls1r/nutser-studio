export type Mode = "studio" | "player";
export type DatabaseKind = "sqlite" | "postgres" | "mysql";

export interface DatabaseConfig {
  kind: DatabaseKind;
  /** Path to the SQLite file. Empty = portable data/nutser.db. */
  sqlitePath: string;
  /** PostgreSQL or MySQL/MariaDB connection string. */
  url: string;
}

export interface EmailConfig {
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  smtpPassword: string;
  fromEmail: string;
  fromName: string;
  /** starttls | tls | none */
  security: string;
}

export interface AuthConfig {
  /** local | server */
  mode: string;
  serverUrl: string;
}

export interface GameEntry {
  id: string;
  name: string;
  executable: string;
  arguments: string;
  workingDir: string;
  server: string;
  serverName: string;
  description: string;
  downloadUrl: string;
  screenshots: string[];
  trailerUrl: string;
  /** main | extra */
  role: string;
  serverAccess: boolean;
}

export interface LauncherProfile {
  schemaVersion: number;
  id: string;
  launcherName: string;
  gameName: string;
  gameExecutable: string;
  gameArguments: string;
  gameWorkingDir: string;
  studioVersion: string;
  createdAt: number;
  database: DatabaseConfig;
  email: EmailConfig;
  auth: AuthConfig;
  games: GameEntry[];
  logoDataUrl: string;
  /** Whether two-factor authentication is available to players. */
  twoFactor: boolean;
  /** Whether e-mail confirmation is available to players. */
  emailConfirmation: boolean;
}

export interface RuntimeInfo {
  mode: Mode;
  appVersion: string;
  profile: LauncherProfile | null;
  devBuild: boolean;
}

export interface User {
  id: number;
  username: string;
  email: string;
  displayName: string;
  createdAt: number;
  lastLoginAt: number | null;
  totpEnabled: boolean;
  emailVerified: boolean;
  emailVerifiedAt: number | null;
}

export interface Session {
  token: string;
  expiresAt: number;
  user: User;
}

export interface TotpSetup {
  secret: string;
  otpauthUrl: string;
  qrDataUrl: string;
  issuer: string;
  account: string;
}

export interface SetupChallenge {
  challenge: string;
  expiresAt: number;
  setup: TotpSetup;
}

export type LoginResponse =
  | { status: "authenticated"; session: Session }
  | { status: "totpRequired"; challenge: string; expiresAt: number };

export interface EmailVerificationStarted {
  email: string;
  expiresAt: number;
  resendAfter: number;
}

export interface GameProfile {
  id: string;
  name: string;
  executable: string;
  arguments: string;
  workingDir: string;
  server: string;
  serverName: string;
  description: string;
  downloadUrl: string;
  screenshots: string[];
  trailerUrl: string;
  role: string;
  serverAccess: boolean;
  available: boolean;
  installed: boolean;
  configured: boolean;
}

export interface GameStatus {
  running: boolean;
  pid: number | null;
  startedAt: number | null;
  gameId: string | null;
}

export interface LaunchResult {
  pid: number;
  startedAt: number;
}

export interface Activity {
  id: number;
  kind: string;
  title: string;
  detail: string;
  createdAt: number;
}

export interface DatabaseInfo {
  backend: string;
  path: string;
  sizeBytes: number;
  users: number;
  sessions: number;
  engineVersion: string;
}

export interface Dashboard {
  user: User;
  game: GameProfile;
  games: GameProfile[];
  status: GameStatus;
  activity: Activity[];
  launchCount: number;
  memberSince: number;
  serverTime: number;
}

export interface BuildArtifact {
  platform: string;
  label: string;
  installer: string;
  executable: string;
  directory: string;
}

export interface BuildPlatform {
  id: string;
  label: string;
  os: string;
  arch: string;
  available: boolean;
  /** current | bundled | missing */
  kind: string;
  runtimePath: string | null;
}

export interface BuildPayload {
  launcherName: string;
  gameName: string;
  executable: string;
  arguments: string;
  workingDir: string;
  outputDir: string;
  database: DatabaseConfig;
  email: EmailConfig;
  auth: AuthConfig;
  games: GameEntry[];
  logoDataUrl: string;
  twoFactor: boolean;
  emailConfirmation: boolean;
  targets: string[];
}

export interface BuildResult {
  directory: string;
  executable: string;
  installer: string;
  artifacts: BuildArtifact[];
  profileId: string;
  launcherName: string;
  gameName: string;
  database: string;
  auth: string;
  devBuild: boolean;
}
