use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserDto {
    pub id: i64,
    pub username: String,
    pub email: String,
    pub display_name: String,
    pub created_at: i64,
    pub last_login_at: Option<i64>,
    pub totp_enabled: bool,
    pub email_verified: bool,
    pub email_verified_at: Option<i64>,
}

#[derive(Debug, Clone)]
pub struct UserRow {
    pub id: i64,
    pub username: String,
    pub email: String,
    pub display_name: String,
    pub password_hash: String,
    pub totp_secret: Option<String>,
    pub totp_enabled: bool,
    pub created_at: i64,
    pub last_login_at: Option<i64>,
    pub email_verified: bool,
    pub email_verified_at: Option<i64>,
}

impl UserRow {
    pub fn dto(&self) -> UserDto {
        UserDto {
            id: self.id,
            username: self.username.clone(),
            email: self.email.clone(),
            display_name: self.display_name.clone(),
            created_at: self.created_at,
            last_login_at: self.last_login_at,
            totp_enabled: self.totp_enabled,
            email_verified: self.email_verified,
            email_verified_at: self.email_verified_at,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionDto {
    pub token: String,
    pub expires_at: i64,
    pub user: UserDto,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TotpSetupDto {
    pub secret: String,
    pub otpauth_url: String,
    pub qr_data_url: String,
    pub issuer: String,
    pub account: String,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetupChallengeDto {
    pub challenge: String,
    pub expires_at: i64,
    pub setup: TotpSetupDto,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RegisterPayload {
    pub username: String,
    pub email: String,
    pub password: String,
    #[serde(default)]
    pub remember: bool,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LoginPayload {
    pub identifier: String,
    pub password: String,
    #[serde(default)]
    pub remember: bool,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VerifyTotpPayload {
    pub challenge: String,
    pub code: String,
    pub remember: bool,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfirmTotpPayload {
    pub challenge: String,
    pub code: String,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DisableTotpPayload {
    pub password: String,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfirmEmailPayload {
    pub code: String,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EmailVerificationStartedDto {
    pub email: String,
    pub expires_at: i64,
    pub resend_after: i64,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(tag = "status", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum LoginResponse {
    Authenticated {
        session: SessionDto,
    },
    TotpRequired {
        challenge: String,
        expires_at: i64,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GameProfileDto {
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
    pub available: bool,
    pub installed: bool,
    pub configured: bool,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GameStatusDto {
    pub running: bool,
    pub pid: Option<u32>,
    pub started_at: Option<i64>,
    pub game_id: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchResultDto {
    pub pid: u32,
    pub started_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActivityDto {
    pub id: i64,
    pub kind: String,
    pub title: String,
    pub detail: String,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountSnapshotDto {
    pub user: UserDto,
    pub activity: Vec<ActivityDto>,
    pub launch_count: i64,
    pub member_since: i64,
    #[serde(default)]
    pub entitlements: Vec<String>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActivityPayload {
    pub kind: String,
    pub title: String,
    pub detail: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccessListDto {
    pub games: Vec<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GrantAccessPayload {
    pub username: String,
    pub game_id: String,
    #[serde(default = "default_true")]
    pub allow: bool,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DatabaseInfoDto {
    pub backend: String,
    pub path: String,
    pub size_bytes: u64,
    pub users: i64,
    pub sessions: i64,
    pub engine_version: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DashboardDto {
    pub user: UserDto,
    pub game: GameProfileDto,
    pub games: Vec<GameProfileDto>,
    pub status: GameStatusDto,
    pub activity: Vec<ActivityDto>,
    pub launch_count: i64,
    pub member_since: i64,
    pub server_time: i64,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProfilePayload {
    pub display_name: String,
    pub email: String,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChangePasswordPayload {
    pub current_password: String,
    pub new_password: String,
}
