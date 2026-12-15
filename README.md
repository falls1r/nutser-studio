# Nutser Studio

A game launcher builder with registration, sign-in, optional Google Authenticator
two-factor authentication, e-mail confirmation, and a shared account database for
your game. Written in Rust (Tauri 2) + React/TypeScript.

Nutser works in two modes:

1. **Nutser Studio (studio)** — the builder application. You choose a game, a
   database, and an output folder, then get a finished launcher.
2. **Game launcher (player)** — the generated client with its own name,
   registration, password sign-in, optional 2FA and e-mail confirmation, an
   account database, and game launching.

A single client can contain multiple games. Accounts are stored on the server
(PostgreSQL, MySQL/MariaDB, or server-side SQLite) and never reach the player's
computer. The game only receives a session through the launcher's local API.

The generated player launcher includes a language selector with 18 locales:
English, 简体中文, Español, Português (Brasil), Русский, 日本語, 한국어, Français,
Deutsch, العربية, हिन्दी, Bahasa Indonesia, Türkçe, Polski, ไทย, Tiếng Việt,
繁體中文, and Español (Latinoamérica). Studio itself is English-only.

> Ready-to-use files for this version are in GitHub Releases:
> https://github.com/falls1r/nutser-studio/releases/tag/v1.0.3-build2
>
> There you will find the Windows x64/x86/ARM64 setup files, Linux x64/ARM64
> `.deb`/`.AppImage` packages, the account server, and `build-assets.zip` for
> building from source.
>
> Studio is installed via setup; a portable version is not included in the release.

---

## Features

- Player registration and sign-in (username, e-mail, password).
- Passwords stored as Argon2id hashes.
- Optional two-factor authentication: players enable and disable Google
  Authenticator themselves in their profile. Registration and sign-in without
  2FA work immediately.
- E-mail confirmation via a code sent by e-mail: status and the confirmation
  button are in the profile. Requires SMTP configured in Nutser Studio.
- Sessions: the token is stored in the database as SHA-256, and "remember for
  30 days" works.
- Game launch with arguments and a working folder, process tracking, and stop.
- Activity log: sign-ins, game launches, profile and password changes.
- Password change with all other sessions closed.
- Multiple games in one launcher: main, extra games, library, and launch.
- Cover media: screenshots and a trailer for each game.
- Markdown game description: headings, lists, links, code.
- Game download by link directly from the launcher (ZIP or EXE).
- Server-side access grants for extra games via the Nutser Auth API.
- Feature toggles at build time: two-factor authentication and e-mail confirmation.
- Account data stays on the server only: the launcher never stores a database
  on the player's computer.
- Auth API connection test right in the builder.
- Online mode: the launcher works through the Nutser Auth API and never stores
  database credentials.
- Standalone `nutser-server` for registration, sign-in, 2FA, and e-mail.
- Launcher installer build (`..._x64-setup.exe`) — just like the Studio installer.
- Multi-platform build from a single Windows Studio: Windows x64/x86/ARM64 and
  Linux x64; components can be downloaded individually and installers can be
  downloaded all at once.
- Only a token and the local API are passed to the game — never the database
  connection string.
- Encrypted launcher profile and the database hidden from the player UI.
- Light and dark themes with a toggle in the window title bar.
- Player launcher localization: language selector in the title bar with 18
  languages, persisted selection, and English fallback.

---

## 2FA and e-mail confirmation

Both features are optional and are enabled by players themselves in their profile.

**2FA.** After registration, the account is ready to use immediately with password
sign-in. Under "Settings → Security", the player clicks "Enable 2FA", scans the QR
code with Google Authenticator (Authy, 1Password, etc.), and enters the 6-digit
code. Disabling it requires the password. While 2FA is disabled, sign-in works by
password only.

**E-mail.** The profile shows whether the address is confirmed. The "Confirm
e-mail" button sends a six-digit code to the player's address; it is valid for
10 minutes, allows 5 attempts, and can be resent at most once per minute. Changing
the e-mail resets confirmation.

For e-mails to actually be sent, SMTP must be enabled in Nutser Studio when
building the launcher, with the following settings:

| Setting | What to enter |
| --- | --- |
| SMTP host | for example `smtp.yandex.ru`, `smtp.gmail.com`, `smtp.mailgun.org` |
| Port | 587 for STARTTLS, 465 for TLS, 25 without encryption |
| Encryption | STARTTLS, TLS, or no TLS |
| Username and password | mailbox credentials; for Gmail, an "app password" |
| Sender address | the mailbox the e-mail is sent from |
| Sender name | display name, for example the game name or `Nutser` |

Without configured SMTP, sign-in, registration, and game launch still work, but the
e-mail confirmation button returns a clear error asking to configure mail. The
e-mail is sent directly from the player's computer, so the SMTP provider must
allow such connections. The SMTP password is stored in the encrypted launcher
profile; the key is inside the launcher itself, so use a dedicated mailbox only
for sending codes.

---

## Requirements

- Windows 10/11 with WebView2 (already installed in modern builds).
- Node.js 20+ and npm.
- Rust stable (`rustup`).
- Visual Studio Build Tools with C++ (MSVC) and the Windows SDK.
- Tauri CLI for building the installer (installed via npm).
- For PostgreSQL/MySQL: a reachable server and a database with permission to
  create tables.

---

## Running in development

```powershell
npm install
npm run tauri dev
```

**Nutser Studio** opens. This is where launchers are built.

> UI preview without Tauri: run `npm run dev`, then open
> `http://localhost:1420/?mode=studio` or `http://localhost:1420/?mode=player`.
> In the browser, a mock API is used (data is stored in localStorage); real game
> launch, database checks, and dialogs require Tauri.

---

## How to create a launcher

1. Install Nutser Studio via `Nutser Studio_1.0.3_x64-setup.exe` and launch it.
2. Enter the **launcher name** (for example, `Nutser`) — it becomes the name of
   the finished client, its folder, and its exe file.
3. Fill in the first game. The **"Add game"** button adds a second, third, and so
   on. The first game is treated as the main game and opens by default in the
   launcher.
4. For each game, choose the executable file (`.exe`). The working folder is
   filled in automatically; change it if needed.
5. Optionally add launch arguments, for example `-dx12 -novid`.
6. Choose the launcher features: **two-factor authentication** and **e-mail
   confirmation**. Disabled features will not appear for players. SMTP and the
   database are configured on the server, not in the client.
7. Enter the **Nutser Auth API** address and click **"Test API"**. Accounts are
   stored on the server only — never on the player's computer.
8. Choose the folder where the installer should be saved and click **"Create
   launcher"**.
9. The finished installer `Name_Version_x64-setup.exe` appears in the selected
   folder. It can be shared with players — installation works just like Nutser
   Studio.

### Launcher logo

In the **"Launcher logo"** section, you can choose a PNG, JPG, WebP, or SVG file
up to 1.5 MB. The logo is stored in the encrypted profile and replaces the default
icon in the built client: in the header and on the sign-in screen. If none is
selected, the default logo is used.
The logo also becomes the icon of the exe file, window, and taskbar for the
finished client. The Nutser Studio icon is the branded "N" from the menu.

### Description, screenshots, and trailer

Each game has:

- **Description** — Markdown. `### Headings`, lists, **bold**, `code`, links,
  and quotes are supported. The launcher shows the description on the game page.
- **Screenshots** — up to 8 PNG/JPG/WebP images. They open in a full-screen viewer.
- **Trailer** — a link to an MP4/WebM file (plays in the launcher) or to a video
  page (opens in the browser).

### Game download

In the game card, you can specify a **download link**:

- A ZIP archive — the launcher downloads it and extracts it into the game's
  working folder.
- A direct `.exe` — saved as the game executable.

If the game files are not present yet, the player sees a **"Download game"**
button and download progress. After installation, the button changes to "Start
game". The link must start with `https://` or `http://`.

Each game has a role:

- **Main** — available to all launcher players.
- **Extra** — can be restricted via server access. Enable **"Grant access through
  the server"**, and the game appears in the library but only launches after
  access is granted through the Auth API.

The list of games and their roles are stored in the encrypted profile. Players do
not see paths, arguments, or internal parameters — only the name, status, and
launch button.

Build output:

```
Name_1.0.3_x64-setup.exe     ← installer for players
Name/
├─ Name.exe                  ← standalone client (staging)
├─ launcher-profile.json     ← encrypted client settings
└─ README.txt
```

The installer, exe, and shortcut names come from the launcher name. Accounts are
stored on the server, so there is no `data` folder with a database next to the
launcher.

Give players the **installer** `..._x64-setup.exe`. It installs the client into
`%LOCALAPPDATA%\Programs`, creates shortcuts, and adds an entry in "Add or remove
programs" — the same way the Nutser Studio installer does. The game name and
settings come from the encrypted `launcher-profile.json`; players do not need to
know about the server. Account tables are created on the server on first
connection.

> **Important:** the launcher installer must be built from a **release** build
> (`npm run tauri build` or `cargo build --release`). In dev mode, the dev client
> is copied, which connects to the Vite dev server and will not start without it.

---

## Database

### Supported options

| Option | Connection string / path | When to use |
| --- | --- | --- |
| SQLite (portable) | empty | Everything in one folder, no server |
| SQLite (existing file) | `C:\Games\accounts.db` | You already have a SQLite database |
| PostgreSQL | `postgres://user:pass@host:5432/db` | Shared account database on a server |
| MySQL / MariaDB | `mysql://user:pass@host:3306/db` | Shared account database on a server |

Connection strings are stored in the encrypted `launcher-profile.json` and are not
shown to players. Encryption protects against casual file inspection, but the key
is inside the launcher — for real protection, use a dedicated database user with
minimal privileges and the server API.

Other DBMSs (SQL Server, Oracle, MongoDB, etc.) are not supported in this version.
To add one, implement the `Backend` trait in `src-tauri/src/db.rs` (connection,
`execute`, `query`, DDL dialect) and add a variant to `DatabaseKind`. MongoDB
would require a separate query model: the current code is SQL-oriented.

### Tables

The launcher creates and uses:

- `users` — accounts, Argon2id password hash, TOTP secret, e-mail status;
- `sessions` — SHA-256 of the session token, expiration time;
- `activity` — sign-in and launch log;
- `game_profiles` — pinned game (for player mode);
- `game_stats` — game progress as JSON (MMR, rating, coins, skins, friends), keyed
  by `user_id`; the table is created automatically for all three DBMSs;
- `email_verifications` — one-time e-mail confirmation codes (code hash,
  expiration time, attempt count);
- `app_meta` — schema version.

Time is stored as Unix seconds (`INTEGER`/`BIGINT`). This is the same for all three
databases, so game queries do not depend on the DBMS type.

### Where the database lives

- Game launcher: accounts are stored on the server; no database is created on the
  player's computer.
- Account server: PostgreSQL/MySQL or SQLite on the server machine
  (see `server.env.example`).
- SQLite builder: `%APPDATA%\app.nutser.studio\studio\nutser.db`.
- PostgreSQL/MySQL: on your server, in the specified database.

Backup:

- SQLite — copy the `data` folder (or the `nutser.db` file);
- PostgreSQL/MySQL — use `pg_dump` / `mysqldump` or built-in backup tools.

To reset local accounts, close the launcher and delete `data\nutser.db` — the
database will be recreated on the next launch.

---

## Online account server

If accounts should be shared by all players, build the launcher in **"Online
server"** mode. In this mode, the launcher does not store a database connection
string: it only knows the Auth API address. The database and its password stay on
the server.

### 1. Start the server

The release includes the `nutser-server` binary (the same Rust project):

```powershell
cd src-tauri
cargo build --release --bin nutser-server
```

Run:

```powershell
$env:NUTSER_SERVER_BIND = "127.0.0.1:8787"
$env:NUTSER_GAME_NAME = "Nutser Game's"
$env:NUTSER_DB_KIND = "postgres"
$env:NUTSER_DB_URL = "postgres://nutser_app:strong-password@127.0.0.1:5432/nutser"
.\target\release\nutser-server.exe
```

Or use `server.env.example`. Environment variables are the standard way to pass
secrets to Docker, systemd, or runit.

### 2. Set up HTTPS

The server listens on HTTP on localhost. Expose it to the internet through
Caddy/Nginx with TLS. Example Caddyfile:

```
auth.example.com {
    reverse_proxy 127.0.0.1:8787
}
```

The database port (`5432`/`3306`) must not be open to the internet. Allow access
only from the API server's IP address.

### 3. Build the launcher

In Nutser Studio, choose **"Online server"**, enter
`https://auth.example.com`, click "Test API", then click "Create launcher".
Only the API address is written to `launcher-profile.json`. Local SQLite is not
created in this mode.

### API

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/health` | availability check |
| `POST` | `/v1/register` | registration |
| `POST` | `/v1/login` | sign-in; returns a challenge when 2FA is enabled |
| `POST` | `/v1/verify-totp` | complete 2FA sign-in |
| `GET` | `/v1/session` | token validation and player data |
| `GET` | `/v1/dashboard` | profile and activity log |
| `PATCH` | `/v1/profile` | change display name/e-mail |
| `GET` | `/v1/game/profile` | game progress (`game_stats`), 404 if not set yet |
| `PUT` | `/v1/game/profile` | save game progress (JSON object) |
| `POST` | `/v1/password` | change password |
| `POST` | `/v1/totp/setup` | start 2FA setup |
| `POST` | `/v1/totp/confirm` | confirm 2FA |
| `POST` | `/v1/totp/disable` | disable 2FA |
| `POST` | `/v1/email/start` | send an e-mail code |
| `POST` | `/v1/email/confirm` | confirm e-mail |
| `POST` | `/v1/logout` | close the session |
| `POST` | `/v1/activity` | record an event |
| `GET` | `/v1/access` | games available to the player |
| `POST` | `/v1/access/grant` | grant/revoke access (admin) |

Protected methods accept `Authorization: Bearer <token>`. Granting access requires
the `X-Nutser-Admin` header with the `NUTSER_ADMIN_TOKEN` value:

```bash
curl -X POST https://auth.example.com/v1/access/grant \
  -H "X-Nutser-Admin: change-me-admin-token" \
  -H "Content-Type: application/json" \
  -d '{"username":"nutser","gameId":"triad","allow":true}'
```

`allow: false` revokes access. In Studio, an extra game is marked "Grant access
through the server", and the launcher will not start it without a record in
`game_access`.

### Production notes

- HTTPS is required except for local development.
- Rate-limit `/v1/login` and `/v1/register` in Caddy/Nginx or with a separate
  rate limiter.
- Use a dedicated database user for the Auth API only, without superuser rights.
- Keep regular backups of PostgreSQL/MySQL and rotate passwords.
- Store secrets in systemd credentials, Docker secrets, or Vault — never in git.
- Keep the server API and the database on the same host or in a private network.

---

The game does not get database access. On launch, Nutser starts a local HTTP API
on `127.0.0.1` and passes the following to the game session:

| Variable | Value |
| --- | --- |
| `NUTSER_API_URL` | local API address, for example `http://127.0.0.1:50123` |
| `NUTSER_API_KEY` | one-time API access key valid for the launch |
| `NUTSER_SESSION` | raw token of the current session |
| `NUTSER_USER` | player username |
| `NUTSER_USER_ID` | player id |
| `NUTSER_GAME_SERVER` | game server address from the game card |
| `NUTSER_GAME_SERVER_NAME` | short server name, for example `RU1` |
| `NUTSER_AUTH_URL` | public HTTPS address of the Nutser Auth API (online mode) |

In Nutser Studio, each game has two fields:

- **Server name** — visible to players, for example `RU1`.
- **Server address** — hidden from players and passed to the game as
  `NUTSER_GAME_SERVER`.

For Triad Ops, the address is also passed as `TRIAD_MASTER_ADDR`, and the name as
`NUTSER_GAME_SERVER_NAME`.

If a game has its own server, it can verify the player's session centrally: the
client sends `NUTSER_SESSION` to the game server, and the server requests
`GET {NUTSER_AUTH_URL}/v1/session` with the `Authorization: Bearer <token>` header.
That way, a patched client cannot join the server even if it bypassed the local
check.

The game **must not** trust the username or id from the environment. It must
request the session from the launcher:

```http
GET /v1/session
X-Nutser-Key: <NUTSER_API_KEY>
Authorization: Bearer <NUTSER_SESSION>
```

Response:

```json
{
  "id": 42,
  "username": "nutser",
  "displayName": "Nutser",
  "emailVerified": true,
  "expiresAt": 1765500000,
  "game": "Nutser Game's"
}
```

The API listens only on the loopback address, lives while the game is running, and
requires the one-time key. The database connection string, database password, and
SMTP password are never passed to the game. A simple health check is available at
`GET /health` without a key.

Store game data (character, inventory, progress) in your own database or service
and link it to the account `id`. The game does not need direct access to the Nutser
account database.

### C# / Unity example

```csharp
using System.Net.Http;
using System.Text.Json;

string api = Environment.GetEnvironmentVariable("NUTSER_API_URL") ?? "";
string key = Environment.GetEnvironmentVariable("NUTSER_API_KEY") ?? "";
string token = Environment.GetEnvironmentVariable("NUTSER_SESSION") ?? "";
if (api.Length == 0 || key.Length == 0 || token.Length == 0) return;

using var client = new HttpClient { BaseAddress = new Uri(api) };
client.DefaultRequestHeaders.Add("X-Nutser-Key", key);
client.DefaultRequestHeaders.Authorization = new("Bearer", token);

using var response = await client.GetAsync("/v1/session");
if (!response.IsSuccessStatusCode) return; // session is invalid

using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
var user = doc.RootElement;
long userId = user.GetProperty("id").GetInt64();
string username = user.GetProperty("username").GetString() ?? "";
// Load the character/inventory by userId.
```

### Node.js example

```js
const api = process.env.NUTSER_API_URL;
const key = process.env.NUTSER_API_KEY;
const token = process.env.NUTSER_SESSION;
if (!api || !key || !token) throw new Error("Start the game through Nutser");

const response = await fetch(`${api}/v1/session`, {
  headers: {
    "X-Nutser-Key": key,
    Authorization: `Bearer ${token}`,
  },
});

if (!response.ok) throw new Error("Session is invalid");
const user = await response.json();
// { id, username, displayName, emailVerified, expiresAt, game }
```

### Blocking direct game launch

To prevent regular players from opening the game directly, the game should verify
the session at startup and exit if the launcher's local API is unavailable.
Example for Rust/Bevy (`triad_ops` already includes this check):

```rust
fn main() {
    if let Err(message) = require_launcher_session() {
        show_error(&message);
        std::process::exit(1);
    }
    app::run();
}

fn require_launcher_session() -> Result<(), String> {
    let api = std::env::var("NUTSER_API_URL").map_err(|_| "Nutser launcher only")?;
    let key = std::env::var("NUTSER_API_KEY").map_err(|_| "Nutser launcher only")?;
    let token = std::env::var("NUTSER_SESSION").map_err(|_| "Nutser launcher only")?;
    // GET {api}/v1/session with the X-Nutser-Key and Authorization headers.
    // On non-200 or invalid JSON — exit the process.
    Ok(())
}
```

When started directly, `triad_ops` shows a window saying "This game can only be
launched through the Nutser launcher" and never reaches the menu. Launched from
Nutser, it receives the one-time key and token, so the check passes.

Important: this is client-side protection. It blocks a normal launch of
`triad_ops.exe` but will not stop an attacker with a modified binary. For a server
game, additionally verify the session/signature on the game server.

For backups, moderation, and debugging, use a dedicated database user with minimal
privileges. Example for PostgreSQL:

```sql
CREATE USER nutser_admin WITH PASSWORD 'strong-password';
GRANT CONNECT ON DATABASE game TO nutser_admin;
GRANT USAGE ON SCHEMA public TO nutser_admin;
GRANT SELECT, INSERT, UPDATE ON users, sessions, activity, game_profiles,
      email_verifications TO nutser_admin;
```

For MySQL/MariaDB:

```sql
CREATE USER 'nutser_admin'@'%' IDENTIFIED BY 'strong-password';
GRANT SELECT, INSERT, UPDATE ON game.users TO 'nutser_admin'@'%';
GRANT SELECT, INSERT, UPDATE ON game.sessions TO 'nutser_admin'@'%';
GRANT SELECT, INSERT, UPDATE ON game.activity TO 'nutser_admin'@'%';
GRANT SELECT, INSERT, UPDATE ON game.game_profiles TO 'nutser_admin'@'%';
GRANT SELECT, INSERT, UPDATE ON game.email_verifications TO 'nutser_admin'@'%';
```

The game does not need this access: it only talks to the launcher's local API.

---

## Building the release

From a clean clone, first fetch the binary build assets (NSIS and platform
runtimes) — they are not stored in git and are provided in the release's
`build-assets.zip`:

```powershell
.\scripts\fetch-assets.ps1
```

Or on Linux/WSL: `bash scripts/fetch-assets.sh`.

```powershell
npm run tauri build
```

The artifacts to distribute are the installers:

- Windows x64:
  `src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis/Nutser Studio_1.0.3_x64-setup.exe`;
- Windows x86:
  `src-tauri/target/i686-pc-windows-msvc/release/bundle/nsis/Nutser Studio_1.0.3_x86-setup.exe`;
- Windows ARM64:
  `src-tauri/target/aarch64-pc-windows-msvc/release/bundle/nsis/Nutser Studio_1.0.3_arm64-setup.exe`;
- Linux x64: `.deb` and `.AppImage` in `src-tauri/target/release/bundle/`;
- Linux ARM64: `Nutser Studio_1.0.3_arm64.deb` and
  `Nutser Studio_1.0.3_aarch64.AppImage` (built on the ARM64 runner, workflow
  `build.yml`);
- `src-tauri/target/release/nutser-server.exe` — the account server (built
  separately: `cargo build --release --bin nutser-server`).

The portable file `target/release/nutser.exe` is used by the installer and for
local testing; do not upload it to the release.

Finished game launchers are built from the **installed** Studio (setup). Windows
Studio can build several platforms at once; Linux Studio builds Linux x64; each
launcher copies the corresponding runtime and works standalone.

### Platforms

#### Multi-platform launcher builds

Windows Studio includes a **"Launcher platforms"** section. It shows the available
targets: Windows x64, Windows x86, Windows ARM64, Linux x64, and Linux ARM64.
Components are bundled into Studio: the **"Download"** button saves the selected
platform runtime, and checkboxes select which platforms to build the launcher for.

After the build, the **"Installers are ready"** screen lists each file
individually: you can download one installer or click **"Download all"** and save
the whole batch to the chosen folder. The profile, games, and account settings are
the same for all selected platforms.

The Linux ARM64 runtime is built in CI on `ubuntu-24.04-arm` (workflow
`linux-arm64-runtime`) and is included in the release's `build-assets.zip`.
Windows Studio packages it as `..._linux-arm64.run`.

**Windows x64, x86, and ARM64** are built locally:

```powershell
.\scripts\fetch-assets.ps1
.\scripts\build-windows.ps1 -Arch x64,x86,arm64
```

The script adds the required rustup targets, builds Studio, and copies the
installers into the local `build/` folder (not committed):

- `Nutser Studio_1.0.3_x64-setup.exe`
- `Nutser Studio_1.0.3_x86-setup.exe`
- `Nutser Studio_1.0.3_arm64-setup.exe`

For ARM64, the Visual Studio **MSVC ARM64 build tools** component is required.
Install via Visual Studio Installer → Build Tools → "C++ ARM64 build tools".

**Linux x64 and ARM64** are built on Linux (Tauri does not support cross-building
from Windows). Use GitHub Actions (`.github/workflows/build.yml`), a Linux machine,
or WSL:

```bash
# inside Ubuntu/WSL
./scripts/wsl-build-linux.sh
```

Or manually:

```bash
sudo apt-get install -y libwebkit2gtk-4.1-dev libayatana-appindicator3-dev \
  librsvg2-dev patchelf libssl-dev libgtk-3-dev unzip
./scripts/build-linux.sh x86_64-unknown-linux-gnu   # or aarch64-unknown-linux-gnu
```

The result is `Nutser Studio_1.0.3_amd64.deb` and `Nutser Studio_1.0.3_amd64.AppImage`
for x64; for ARM64 — `Nutser Studio_1.0.3_arm64.deb` and
`Nutser Studio_1.0.3_aarch64.AppImage` (workflow `linux-arm64-runtime`).

A built launcher on Windows is delivered as `..._x64-setup.exe` / `..._x86-setup.exe`
/ `..._arm64-setup.exe`. On Linux, Studio builds a self-extracting
`..._linux-x64.run` / `..._linux-arm64.run`, which installs the launcher into
`~/.local/share` and creates an application menu shortcut. If several platforms are
selected in Windows Studio, all installers are built in a single run. Accounts are
stored on the server in both cases, never on the player's computer.

---

## Tests

```powershell
cd src-tauri
cargo test --lib
```

The tests cover password hashing and verification, TOTP code generation and
verification, e-mail confirmation codes, session creation/revocation in SQLite,
validators, connection string configuration and masking, SMTP settings validation,
profile encryption, the local session API, account server routes, PostgreSQL
placeholder conversion, and building a portable launcher with one or multiple games
(exe copy, profile, README, `data` folder) as well as reading a profile with a BOM.

---

## Player mode in development

Player mode is enabled automatically when `launcher-profile.json` is placed next
to the exe. For debugging without building a launcher:

1. Create a `launcher-profile.json` file next to the exe:

```json
{
  "schemaVersion": 4,
  "id": "dev01",
  "gameName": "Notepad",
  "gameExecutable": "C:\\Windows\\System32\\notepad.exe",
  "gameArguments": "",
  "gameWorkingDir": "C:\\Windows\\System32",
  "studioVersion": "1.0.0",
  "createdAt": 1765411200,
  "database": {
    "kind": "sqlite",
    "sqlitePath": "",
    "url": ""
  },
  "email": {
    "smtpHost": "",
    "smtpPort": 587,
    "smtpUser": "",
    "smtpPassword": "",
    "fromEmail": "",
    "fromName": "Nutser",
    "security": "starttls"
  },
  "auth": {
    "mode": "local",
    "serverUrl": ""
  }
}
```

For online mode, use the following instead of `local`:

```json
"auth": { "mode": "server", "serverUrl": "https://auth.example.com" }
```

In this case, `database` can be left empty — the launcher will not open a local
database.

2. Or specify the profile path with an environment variable:

```powershell
$env:NUTSER_PROFILE = "C:\path\launcher-profile.json"
npm run tauri dev
```

Useful variables:

| Variable | Purpose |
| --- | --- |
| `NUTSER_PROFILE` | path to the launcher profile (enables player mode) |
| `NUTSER_DB_PATH` | override the SQLite path for player mode |

---

## Security

- **Password:** Argon2id with a unique salt.
- **2FA (optional):** TOTP, 6 digits, 30-second step, compatible with Google
  Authenticator, Authy, 1Password, and other TOTP apps. Players enable and disable
  it in their profile; without 2FA, sign-in works by password.
- **E-mail:** one-time 6-digit code; only its hash is stored in the database;
  10-minute lifetime, 5 attempts, 60-second cooldown between sends.
- **Sessions:** random token; only its SHA-256 is stored in the database; lifetime
  is 12 hours or 30 days with "remember this device".
- **TOTP attempts:** 5 incorrect codes end the sign-in attempt.
- **Password change:** closes all other user sessions.

Limitations to be aware of:

- In online mode, the launcher does not store database access: only the Auth API
  address. The database password and SMTP secrets live in the server environment.
- In local mode, the PostgreSQL/MySQL connection string and SMTP password are stored
  in the encrypted `launcher-profile.json`. The encryption key is inside the
  launcher itself, so the file is protected from casual inspection but not from
  targeted reverse engineering. Use a dedicated database user with minimal
  privileges.
- In local mode, when connecting to an external PostgreSQL/MySQL, use TLS/SSL on
  the server side: the client in this version connects without TLS (`NoTls` for
  PostgreSQL). In online mode, the launcher talks to the API over HTTPS.
- TOTP secrets are not encrypted in the database. Protect the server and backups.
- The connection string and database password are never passed to the game: only
  the session token, one-time key, and local API address. Do not embed database
  access in the game client.
- In local SQLite mode, the `data/nutser.db` file physically remains on disk. The
  player UI does not show it, but the file can technically be found. For strict
  data isolation, use PostgreSQL/MySQL on a server.
- Absolute protection of a client application is impossible: any code and key on
  the player's computer can be extracted. For maximum security, use the server API
  and keep the database outside the client.

### What is done to protect the built launcher

- The player UI contains no database sections, paths, or DBMS types.
- `launcher-profile.json` is written encrypted; the connection string and SMTP
  password cannot be read by simply opening the file.
- The game receives only `NUTSER_API_URL`, the one-time `NUTSER_API_KEY`, and the
  session token. The local API listens only on `127.0.0.1` and lives while the game
  is running.
- The context menu, drag-and-drop, and DevTools hotkeys are disabled in release
  builds; a strict CSP is configured.
- The `README.txt` next to the launcher no longer reveals database settings.

The encryption key and logic are inside the exe, so a determined attacker could
theoretically extract them. The only reliable boundary is the server: a limited
database user, network rules, and a dedicated API.

---

## Project structure

```
nutser/
├─ src/                     React UI
│  ├─ pages/                screens: Studio, Auth, Dashboard, Game, Activity, Settings
│  ├─ components/           titlebar, ambient, OTP, toasts, logo, integration guide
│  ├─ locales/              player launcher translations (18 locales)
│  ├─ lib/i18n.tsx          language provider, t(), persisted selection
│  ├─ lib/api.ts            wrapper over Tauri commands + preview mock
│  └─ styles.css            design system and responsive layout
├─ src-tauri/
│  ├─ src/lib.rs            application startup, mode selection
│  ├─ src/commands.rs       Tauri commands (auth, game, profile, API test)
│  ├─ src/accounts.rs       local accounts and Auth API HTTP client
│  ├─ src/server.rs         standalone Nutser Auth account server
│  ├─ src/bin/nutser-server.rs  server entry point
│  ├─ src/auth.rs           Argon2, TOTP, sessions, challenge store
│  ├─ src/email.rs          sending confirmation codes via SMTP
│  ├─ src/api_server.rs     local session HTTP API for the game
│  ├─ src/db.rs             SQLite/PostgreSQL/MySQL, migrations, activity log
│  ├─ src/game.rs           game launch/status/stop + session API
│  ├─ src/profile.rs        launcher build, profile encryption
│  └─ tauri.conf.json       window, build, installer
└─ README.md
```

---

## Troubleshooting

**The created launcher opens an empty window / does not start.**
Most likely it was built from a dev build. Build a release (`npm run tauri build`)
and create the launcher again.

**Cannot connect to PostgreSQL/MySQL.**
Check the connection string, server availability, database name, and user
permissions. The builder shows the error text when you click "Test connection".
PostgreSQL uses a connection without TLS.

**The game does not start.**
Check the `.exe` path, working folder, and arguments. The launcher starts the game
as your Windows user.

**The game does not see the account.**
Make sure the launcher passed `NUTSER_API_URL`, `NUTSER_API_KEY`, and
`NUTSER_SESSION`, and that the game requests `GET /v1/session` with the
`X-Nutser-Key` and `Authorization: Bearer …` headers. The username and id from
`NUTSER_USER` / `NUTSER_USER_ID` must not be used without verifying the token.

**Port already in use (`1420`).**
Close the previous `npm run dev`/`tauri dev`.

**Rust fails to build because of the linker.**
Install Visual Studio Build Tools with the "Desktop development with C++"
workload.

---

## License

This project is distributed under the **PolyForm Noncommercial License 1.0.0**.
Use is permitted for noncommercial purposes only: commercial use, sale, and paid
distribution are prohibited.

Copyright © 2027 falls1r.

The full license text is in the [LICENSE](LICENSE) file.
