use crate::auth;
use crate::error::{ApiError, ApiResult};
use crate::models::{ActivityDto, DatabaseInfoDto, UserRow};
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};
use std::time::Duration;

pub const ENGINE_SQLITE: &str = "SQLite";
pub const ENGINE_POSTGRES: &str = "PostgreSQL";
pub const ENGINE_MYSQL: &str = "MySQL / MariaDB";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DatabaseKind {
    Sqlite,
    Postgres,
    Mysql,
}

impl DatabaseKind {
    pub fn label(self) -> &'static str {
        match self {
            DatabaseKind::Sqlite => ENGINE_SQLITE,
            DatabaseKind::Postgres => ENGINE_POSTGRES,
            DatabaseKind::Mysql => ENGINE_MYSQL,
        }
    }
}

impl Default for DatabaseKind {
    fn default() -> Self {
        DatabaseKind::Sqlite
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct DatabaseConfig {
    pub kind: DatabaseKind,
    /// Empty value = portable database `<launcher folder>/data/nutser.db`.
    pub sqlite_path: String,
    /// Connection string for PostgreSQL or MySQL/MariaDB.
    pub url: String,
}

impl Default for DatabaseConfig {
    fn default() -> Self {
        Self {
            kind: DatabaseKind::Sqlite,
            sqlite_path: String::new(),
            url: String::new(),
        }
    }
}

impl DatabaseConfig {
    pub fn is_portable(&self) -> bool {
        self.kind == DatabaseKind::Sqlite && self.sqlite_path.trim().is_empty()
    }

    pub fn validate(&self) -> ApiResult<()> {
        match self.kind {
            DatabaseKind::Sqlite => {
                if !self.sqlite_path.trim().is_empty() {
                    let path = Path::new(self.sqlite_path.trim());
                    if path.is_dir() {
                        return Err(ApiError::validation(
                            "The SQLite database path points to a folder. Choose a database file.",
                        ));
                    }
                    if let Some(parent) = path.parent() {
                        if !parent.as_os_str().is_empty() && !parent.exists() {
                            return Err(ApiError::validation(
                                "The folder for the SQLite file was not found.",
                            ));
                        }
                    }
                }
            }
            DatabaseKind::Postgres => {
                let url = self.url.trim();
                if !url.starts_with("postgres://") && !url.starts_with("postgresql://") {
                    return Err(ApiError::validation(
                        "The PostgreSQL connection string must start with postgres:// or postgresql://",
                    ));
                }
            }
            DatabaseKind::Mysql => {
                let url = self.url.trim();
                if !url.starts_with("mysql://") && !url.starts_with("mariadb://") {
                    return Err(ApiError::validation(
                        "The MySQL connection string must start with mysql:// or mariadb://",
                    ));
                }
            }
        }
        Ok(())
    }

    pub fn normalized_url(&self) -> String {
        let url = self.url.trim().to_string();
        if self.kind == DatabaseKind::Mysql {
            url.replacen("mariadb://", "mysql://", 1)
        } else {
            url
        }
    }

    /// Safe description for the UI: the password in the URL is hidden.
    pub fn describe(&self) -> String {
        match self.kind {
            DatabaseKind::Sqlite => {
                if self.is_portable() {
                    "data/nutser.db (portable)".to_string()
                } else {
                    self.sqlite_path.trim().to_string()
                }
            }
            DatabaseKind::Postgres | DatabaseKind::Mysql => redact_url(&self.normalized_url()),
        }
    }
}

fn redact_url(url: &str) -> String {
    if let Some(scheme_end) = url.find("://") {
        let scheme = &url[..scheme_end];
        let rest = &url[scheme_end + 3..];
        if let Some(at) = rest.rfind('@') {
            let credentials = &rest[..at];
            let host = &rest[at + 1..];
            if let Some(colon) = credentials.find(':') {
                return format!("{scheme}://{}:****@{host}", &credentials[..colon]);
            }
            return format!("{scheme}://{host}");
        }
    }
    url.to_string()
}

#[derive(Debug, Clone)]
enum DbValue {
    Null,
    Int(i64),
    Text(String),
    Real(f64),
    Blob(Vec<u8>),
}

impl DbValue {
    fn text(value: impl Into<String>) -> Self {
        DbValue::Text(value.into())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Dialect {
    Sqlite,
    Postgres,
    Mysql,
}

trait Backend: Send {
    fn dialect(&self) -> Dialect;
    fn execute(&mut self, sql: &str, params: &[DbValue]) -> ApiResult<u64>;
    fn query(&mut self, sql: &str, params: &[DbValue]) -> ApiResult<Vec<Vec<DbValue>>>;
    fn last_insert_id(&mut self) -> ApiResult<i64>;
    fn target(&self) -> String;
    fn file_size(&self) -> u64 {
        0
    }
    fn engine_version(&mut self) -> ApiResult<String>;
}

struct SqliteBackend {
    conn: Connection,
    path: PathBuf,
}

impl SqliteBackend {
    fn open(path: &Path) -> ApiResult<Self> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let conn = Connection::open(path)?;
        conn.busy_timeout(Duration::from_secs(5))?;
        conn.pragma_update(None, "foreign_keys", "ON")?;
        conn.pragma_update(None, "journal_mode", "WAL")?;
        conn.pragma_update(None, "synchronous", "NORMAL")?;
        Ok(Self {
            conn,
            path: path.to_path_buf(),
        })
    }
}

fn sqlite_value(value: &DbValue) -> rusqlite::types::Value {
    match value {
        DbValue::Null => rusqlite::types::Value::Null,
        DbValue::Int(v) => rusqlite::types::Value::Integer(*v),
        DbValue::Text(v) => rusqlite::types::Value::Text(v.clone()),
        DbValue::Real(v) => rusqlite::types::Value::Real(*v),
        DbValue::Blob(v) => rusqlite::types::Value::Blob(v.clone()),
    }
}

impl Backend for SqliteBackend {
    fn dialect(&self) -> Dialect {
        Dialect::Sqlite
    }

    fn execute(&mut self, sql: &str, params: &[DbValue]) -> ApiResult<u64> {
        let values = params.iter().map(sqlite_value).collect::<Vec<_>>();
        Ok(self
            .conn
            .execute(sql, rusqlite::params_from_iter(values))? as u64)
    }

    fn query(&mut self, sql: &str, params: &[DbValue]) -> ApiResult<Vec<Vec<DbValue>>> {
        let values = params.iter().map(sqlite_value).collect::<Vec<_>>();
        let mut statement = self.conn.prepare(sql)?;
        let column_count = statement.column_count();
        let mut rows = statement.query(rusqlite::params_from_iter(values))?;
        let mut result = Vec::new();
        while let Some(row) = rows.next()? {
            let mut mapped = Vec::with_capacity(column_count);
            for index in 0..column_count {
                let value = match row.get_ref(index)? {
                    rusqlite::types::ValueRef::Null => DbValue::Null,
                    rusqlite::types::ValueRef::Integer(value) => DbValue::Int(value),
                    rusqlite::types::ValueRef::Real(value) => DbValue::Real(value),
                    rusqlite::types::ValueRef::Text(value) => {
                        DbValue::Text(String::from_utf8_lossy(value).to_string())
                    }
                    rusqlite::types::ValueRef::Blob(value) => DbValue::Blob(value.to_vec()),
                };
                mapped.push(value);
            }
            result.push(mapped);
        }
        Ok(result)
    }

    fn last_insert_id(&mut self) -> ApiResult<i64> {
        Ok(self.conn.last_insert_rowid())
    }

    fn target(&self) -> String {
        self.path.to_string_lossy().to_string()
    }

    fn file_size(&self) -> u64 {
        std::fs::metadata(&self.path).map(|meta| meta.len()).unwrap_or(0)
    }

    fn engine_version(&mut self) -> ApiResult<String> {
        Ok(rusqlite::version().to_string())
    }
}

struct PgBackend {
    client: postgres::Client,
    url: String,
}

#[derive(Debug)]
struct PgParam<'a>(&'a DbValue);

impl postgres::types::ToSql for PgParam<'_> {
    fn to_sql(
        &self,
        ty: &postgres::types::Type,
        out: &mut postgres::types::private::BytesMut,
    ) -> Result<postgres::types::IsNull, Box<dyn std::error::Error + Sync + Send>> {
        match self.0 {
            DbValue::Null => Ok(postgres::types::IsNull::Yes),
            DbValue::Int(value) => value.to_sql(ty, out),
            DbValue::Text(value) => value.to_sql(ty, out),
            DbValue::Real(value) => value.to_sql(ty, out),
            DbValue::Blob(value) => value.to_sql(ty, out),
        }
    }

    fn accepts(_ty: &postgres::types::Type) -> bool {
        true
    }

    postgres::types::to_sql_checked!();
}

fn pg_placeholders(sql: &str) -> String {
    let mut result = String::with_capacity(sql.len() + 8);
    let mut index = 0u32;
    let mut in_string = false;
    for character in sql.chars() {
        match character {
            '\'' => {
                in_string = !in_string;
                result.push(character);
            }
            '?' if !in_string => {
                index += 1;
                result.push('$');
                result.push_str(&index.to_string());
            }
            _ => result.push(character),
        }
    }
    result
}

fn pg_get<'a, T>(row: &'a postgres::Row, index: usize) -> ApiResult<Option<T>>
where
    T: postgres::types::FromSql<'a>,
{
    Ok(row.try_get::<_, Option<T>>(index)?)
}

fn pg_value(row: &postgres::Row, index: usize) -> ApiResult<DbValue> {
    let type_name = row.columns()[index].type_().name().to_string();
    let value = match type_name.as_str() {
        "int2" => pg_get::<i16>(row, index)?.map(|value| DbValue::Int(value as i64)),
        "int4" => pg_get::<i32>(row, index)?.map(|value| DbValue::Int(value as i64)),
        "int8" => pg_get::<i64>(row, index)?.map(DbValue::Int),
        "bool" => pg_get::<bool>(row, index)?.map(|value| DbValue::Int(if value { 1 } else { 0 })),
        "float4" => pg_get::<f32>(row, index)?.map(|value| DbValue::Real(value as f64)),
        "float8" => pg_get::<f64>(row, index)?.map(DbValue::Real),
        "bytea" => pg_get::<Vec<u8>>(row, index)?.map(DbValue::Blob),
        _ => pg_get::<String>(row, index)?.map(DbValue::Text),
    };
    Ok(value.unwrap_or(DbValue::Null))
}

impl PgBackend {
    fn open(url: &str) -> ApiResult<Self> {
        let client = postgres::Client::connect(url, postgres::NoTls).map_err(|error| {
            ApiError::new(
                "database_connection",
                format!("Could not connect to PostgreSQL: {error}"),
            )
        })?;
        Ok(Self {
            client,
            url: url.to_string(),
        })
    }
}

impl Backend for PgBackend {
    fn dialect(&self) -> Dialect {
        Dialect::Postgres
    }

    fn execute(&mut self, sql: &str, params: &[DbValue]) -> ApiResult<u64> {
        let params = params.iter().map(PgParam).collect::<Vec<_>>();
        let references = params
            .iter()
            .map(|value| value as &(dyn postgres::types::ToSql + Sync))
            .collect::<Vec<_>>();
        let affected = self
            .client
            .execute(&pg_placeholders(sql), &references)?;
        Ok(affected)
    }

    fn query(&mut self, sql: &str, params: &[DbValue]) -> ApiResult<Vec<Vec<DbValue>>> {
        let params = params.iter().map(PgParam).collect::<Vec<_>>();
        let references = params
            .iter()
            .map(|value| value as &(dyn postgres::types::ToSql + Sync))
            .collect::<Vec<_>>();
        let rows = self
            .client
            .query(&pg_placeholders(sql), &references)?;
        rows.iter()
            .map(|row| {
                (0..row.len())
                    .map(|index| pg_value(row, index))
                    .collect::<ApiResult<Vec<_>>>()
            })
            .collect()
    }

    fn last_insert_id(&mut self) -> ApiResult<i64> {
        Err(ApiError::internal(
            "database",
            "last_insert_id is not supported for PostgreSQL",
        ))
    }

    fn target(&self) -> String {
        redact_url(&self.url)
    }

    fn engine_version(&mut self) -> ApiResult<String> {
        let rows = self.query("SHOW server_version", &[])?;
        Ok(rows
            .first()
            .and_then(|row| row.first())
            .map(value_string)
            .unwrap_or_else(|| "PostgreSQL".to_string()))
    }
}

struct MySqlBackend {
    conn: mysql::Conn,
    url: String,
}

fn mysql_value(value: &DbValue) -> mysql::Value {
    match value {
        DbValue::Null => mysql::Value::NULL,
        DbValue::Int(v) => mysql::Value::Int(*v),
        DbValue::Text(v) => mysql::Value::Bytes(v.as_bytes().to_vec()),
        DbValue::Real(v) => mysql::Value::Double(*v),
        DbValue::Blob(v) => mysql::Value::Bytes(v.clone()),
    }
}

fn mysql_params(params: &[DbValue]) -> mysql::Params {
    mysql::Params::Positional(params.iter().map(mysql_value).collect())
}

impl MySqlBackend {
    fn open(url: &str) -> ApiResult<Self> {
        let options = mysql::Opts::from_url(url).map_err(|error| {
            ApiError::new(
                "database_connection",
                format!("Invalid MySQL connection string: {error}"),
            )
        })?;
        let conn = mysql::Conn::new(options).map_err(|error| {
            ApiError::new(
                "database_connection",
                format!("Could not connect to MySQL: {error}"),
            )
        })?;
        Ok(Self {
            conn,
            url: url.to_string(),
        })
    }
}

impl Backend for MySqlBackend {
    fn dialect(&self) -> Dialect {
        Dialect::Mysql
    }

    fn execute(&mut self, sql: &str, params: &[DbValue]) -> ApiResult<u64> {
        use mysql::prelude::Queryable;
        self.conn.exec_drop(sql, mysql_params(params))?;
        Ok(self.conn.affected_rows())
    }

    fn query(&mut self, sql: &str, params: &[DbValue]) -> ApiResult<Vec<Vec<DbValue>>> {
        use mysql::prelude::Queryable;
        let rows = self
            .conn
            .exec::<mysql::Row, _, _>(sql, mysql_params(params))?;
        Ok(rows
            .into_iter()
            .map(|row| {
                row.unwrap()
                    .into_iter()
                    .map(|value| match value {
                        mysql::Value::NULL => DbValue::Null,
                        mysql::Value::Int(value) => DbValue::Int(value),
                        mysql::Value::UInt(value) => DbValue::Int(value as i64),
                        mysql::Value::Float(value) => DbValue::Real(value as f64),
                        mysql::Value::Double(value) => DbValue::Real(value),
                        mysql::Value::Bytes(value) => {
                            DbValue::Text(String::from_utf8_lossy(&value).to_string())
                        }
                        mysql::Value::Date(year, month, day, hour, minute, second, micros) => {
                            DbValue::Text(format!(
                                "{year:04}-{month:02}-{day:02} {hour:02}:{minute:02}:{second:02}.{micros:06}"
                            ))
                        }
                        mysql::Value::Time(negative, days, hours, minutes, seconds, micros) => {
                            DbValue::Text(format!(
                                "{}{days} {hours:02}:{minutes:02}:{seconds:02}.{micros:06}",
                                if negative { "-" } else { "" }
                            ))
                        }
                    })
                    .collect()
            })
            .collect())
    }

    fn last_insert_id(&mut self) -> ApiResult<i64> {
        Ok(self.conn.last_insert_id() as i64)
    }

    fn target(&self) -> String {
        redact_url(&self.url)
    }

    fn engine_version(&mut self) -> ApiResult<String> {
        let rows = self.query("SELECT VERSION()", &[])?;
        Ok(rows
            .first()
            .and_then(|row| row.first())
            .map(value_string)
            .unwrap_or_else(|| "MySQL".to_string()))
    }
}

fn value_string(value: &DbValue) -> String {
    match value {
        DbValue::Null => String::new(),
        DbValue::Int(value) => value.to_string(),
        DbValue::Text(value) => value.clone(),
        DbValue::Real(value) => value.to_string(),
        DbValue::Blob(_) => String::new(),
    }
}

fn value_i64(value: &DbValue) -> ApiResult<i64> {
    match value {
        DbValue::Int(value) => Ok(*value),
        DbValue::Text(value) => value
            .parse::<i64>()
            .map_err(|_| ApiError::internal("database", "expected a number")),
        _ => Err(ApiError::internal("database", "expected a number")),
    }
}

fn value_opt_i64(value: &DbValue) -> ApiResult<Option<i64>> {
    match value {
        DbValue::Null => Ok(None),
        other => value_i64(other).map(Some),
    }
}

fn value_opt_string(value: &DbValue) -> Option<String> {
    match value {
        DbValue::Null => None,
        other => Some(value_string(other)),
    }
}

fn row_user(row: &[DbValue]) -> ApiResult<UserRow> {
    if row.len() < 11 {
        return Err(ApiError::internal("database", "unexpected users row structure"));
    }
    Ok(UserRow {
        id: value_i64(&row[0])?,
        username: value_string(&row[1]),
        email: value_string(&row[2]),
        display_name: value_string(&row[3]),
        password_hash: value_string(&row[4]),
        totp_secret: value_opt_string(&row[5]),
        totp_enabled: value_i64(&row[6])? != 0,
        created_at: value_i64(&row[7])?,
        last_login_at: value_opt_i64(&row[8])?,
        email_verified: value_i64(&row[9])? != 0,
        email_verified_at: value_opt_i64(&row[10])?,
    })
}

#[derive(Debug, Clone)]
pub struct EmailCodeRow {
    pub user_id: i64,
    pub email: String,
    pub code_hash: String,
    pub expires_at: i64,
    pub attempts: i64,
    pub sent_at: i64,
}

pub struct Database {
    inner: Mutex<Box<dyn Backend + Send>>,
    kind: DatabaseKind,
}

impl Database {
    pub fn sqlite(path: &Path) -> ApiResult<Self> {
        let backend = SqliteBackend::open(path)?;
        let database = Self {
            inner: Mutex::new(Box::new(backend)),
            kind: DatabaseKind::Sqlite,
        };
        database.migrate()?;
        Ok(database)
    }

    pub fn connect(config: &DatabaseConfig, default_sqlite: Option<&Path>) -> ApiResult<Self> {
        config.validate()?;
        match config.kind {
            DatabaseKind::Sqlite => {
                let path = if config.sqlite_path.trim().is_empty() {
                    default_sqlite
                        .map(Path::to_path_buf)
                        .ok_or_else(|| ApiError::validation("Specify the SQLite database file."))?
                } else {
                    PathBuf::from(config.sqlite_path.trim())
                };
                let backend = SqliteBackend::open(&path)?;
                let database = Self {
                    inner: Mutex::new(Box::new(backend)),
                    kind: DatabaseKind::Sqlite,
                };
                database.migrate()?;
                Ok(database)
            }
            DatabaseKind::Postgres => {
                let backend = PgBackend::open(&config.normalized_url())?;
                let database = Self {
                    inner: Mutex::new(Box::new(backend)),
                    kind: DatabaseKind::Postgres,
                };
                database.migrate()?;
                Ok(database)
            }
            DatabaseKind::Mysql => {
                let backend = MySqlBackend::open(&config.normalized_url())?;
                let database = Self {
                    inner: Mutex::new(Box::new(backend)),
                    kind: DatabaseKind::Mysql,
                };
                database.migrate()?;
                Ok(database)
            }
        }
    }

    fn lock(&self) -> ApiResult<MutexGuard<'_, Box<dyn Backend + Send>>> {
        self.inner
            .lock()
            .map_err(|_| ApiError::internal("database lock", "poisoned"))
    }

    fn migrate(&self) -> ApiResult<()> {
        let mut backend = self.lock()?;
        let dialect = backend.dialect();
        for statement in migration_statements(dialect) {
            backend.execute(statement, &[])?;
        }

        // Older databases were created before e-mail confirmation was introduced.
        let (columns_sql, name_index) = match dialect {
            Dialect::Sqlite => ("PRAGMA table_info(users)", 1usize),
            Dialect::Postgres => (
                "SELECT column_name FROM information_schema.columns \
                 WHERE table_schema = current_schema() AND table_name = 'users'",
                0usize,
            ),
            Dialect::Mysql => (
                "SELECT column_name FROM information_schema.columns \
                 WHERE table_schema = DATABASE() AND table_name = 'users'",
                0usize,
            ),
        };
        let mut existing = HashSet::new();
        for row in backend.query(columns_sql, &[])? {
            if let Some(value) = row.get(name_index) {
                existing.insert(value_string(value).to_lowercase());
            }
        }
        let integer = if dialect == Dialect::Sqlite {
            "INTEGER"
        } else {
            "BIGINT"
        };
        if !existing.contains("email_verified") {
            backend.execute(
                &format!("ALTER TABLE users ADD COLUMN email_verified {integer} NOT NULL DEFAULT 0"),
                &[],
            )?;
        }
        if !existing.contains("email_verified_at") {
            backend.execute(
                &format!("ALTER TABLE users ADD COLUMN email_verified_at {integer}"),
                &[],
            )?;
        }
        Ok(())
    }

    pub fn info(&self) -> ApiResult<DatabaseInfoDto> {
        let users = self.count_users()?;
        let sessions = self.count_sessions()?;
        let mut backend = self.lock()?;
        let engine_version = backend.engine_version()?;
        Ok(DatabaseInfoDto {
            backend: self.kind.label().to_string(),
            path: backend.target(),
            size_bytes: backend.file_size(),
            users,
            sessions,
            engine_version,
        })
    }

    pub fn count_users(&self) -> ApiResult<i64> {
        let rows = self.query("SELECT COUNT(*) FROM users", &[])?;
        scalar_i64(&rows)
    }

    pub fn count_sessions(&self) -> ApiResult<i64> {
        let rows = self.query(
            "SELECT COUNT(*) FROM sessions WHERE expires_at > ?",
            &[DbValue::Int(crate::db::now())],
        )?;
        scalar_i64(&rows)
    }

    pub fn game_access(&self, user_id: i64) -> ApiResult<Vec<String>> {
        let rows = self.query(
            "SELECT game_id FROM game_access WHERE user_id = ?",
            &[DbValue::Int(user_id)],
        )?;
        Ok(rows
            .iter()
            .filter_map(|row| row.first())
            .map(value_string)
            .filter(|value| !value.is_empty())
            .collect())
    }

    pub fn grant_game(&self, user_id: i64, game_id: &str) -> ApiResult<()> {
        let sql = match self.kind {
            DatabaseKind::Mysql => {
                "INSERT IGNORE INTO game_access(user_id, game_id, granted_at) VALUES (?, ?, ?)"
            }
            _ => "INSERT INTO game_access(user_id, game_id, granted_at) VALUES (?, ?, ?) \
                  ON CONFLICT (user_id, game_id) DO NOTHING",
        };
        self.execute(
            sql,
            &[
                DbValue::Int(user_id),
                DbValue::text(game_id),
                DbValue::Int(now()),
            ],
        )?;
        Ok(())
    }

    pub fn revoke_game(&self, user_id: i64, game_id: &str) -> ApiResult<()> {
        self.execute(
            "DELETE FROM game_access WHERE user_id = ? AND game_id = ?",
            &[DbValue::Int(user_id), DbValue::text(game_id)],
        )?;
        Ok(())
    }

    /// Game progress (MMR, career stats, coins, skins, friends) serialized as
    /// JSON and stored next to the account. The launcher never interprets the
    /// payload: each game owns its schema.
    pub fn load_game_stats(&self, user_id: i64) -> ApiResult<Option<String>> {
        let rows = self.query(
            "SELECT payload FROM game_stats WHERE user_id = ?",
            &[DbValue::Int(user_id)],
        )?;
        Ok(rows
            .first()
            .and_then(|row| row.first())
            .and_then(value_opt_string))
    }

    pub fn save_game_stats(&self, user_id: i64, payload: &str) -> ApiResult<()> {
        let sql = match self.kind {
            DatabaseKind::Mysql => {
                "INSERT INTO game_stats(user_id, payload, updated_at) VALUES (?, ?, ?) \
                 ON DUPLICATE KEY UPDATE payload = VALUES(payload), updated_at = VALUES(updated_at)"
            }
            _ => {
                "INSERT INTO game_stats(user_id, payload, updated_at) VALUES (?, ?, ?) \
                 ON CONFLICT (user_id) DO UPDATE SET payload = EXCLUDED.payload, \
                 updated_at = EXCLUDED.updated_at"
            }
        };
        self.execute(
            sql,
            &[
                DbValue::Int(user_id),
                DbValue::text(payload),
                DbValue::Int(now()),
            ],
        )?;
        Ok(())
    }

    pub fn find_user(&self, identifier: &str) -> ApiResult<Option<UserRow>> {
        let rows = self.query(
            "SELECT id, username, email, display_name, password_hash, totp_secret, \
             totp_enabled, created_at, last_login_at, email_verified, email_verified_at \
             FROM users \
             WHERE LOWER(username) = LOWER(?) OR LOWER(email) = LOWER(?) LIMIT 1",
            &[DbValue::text(identifier), DbValue::text(identifier)],
        )?;
        rows.first().map(|row| row_user(row)).transpose()
    }

    pub fn find_user_by_id(&self, user_id: i64) -> ApiResult<UserRow> {
        let rows = self.query(
            "SELECT id, username, email, display_name, password_hash, totp_secret, \
             totp_enabled, created_at, last_login_at, email_verified, email_verified_at \
             FROM users WHERE id = ?",
            &[DbValue::Int(user_id)],
        )?;
        rows.first()
            .map(|row| row_user(row))
            .transpose()?
            .ok_or_else(|| ApiError::not_found("Account not found."))
    }

    pub fn username_taken(&self, username: &str) -> ApiResult<bool> {
        let rows = self.query(
            "SELECT id FROM users WHERE LOWER(username) = LOWER(?) LIMIT 1",
            &[DbValue::text(username)],
        )?;
        Ok(!rows.is_empty())
    }

    pub fn email_taken(&self, email: &str, except_id: Option<i64>) -> ApiResult<bool> {
        let rows = match except_id {
            Some(user_id) => self.query(
                "SELECT id FROM users WHERE LOWER(email) = LOWER(?) AND id <> ? LIMIT 1",
                &[DbValue::text(email), DbValue::Int(user_id)],
            )?,
            None => self.query(
                "SELECT id FROM users WHERE LOWER(email) = LOWER(?) LIMIT 1",
                &[DbValue::text(email)],
            )?,
        };
        Ok(!rows.is_empty())
    }

    pub fn insert_user(
        &self,
        username: &str,
        email: &str,
        password_hash: &str,
        totp_secret: &str,
    ) -> ApiResult<i64> {
        let sql = "INSERT INTO users(username, email, display_name, password_hash, \
                   totp_secret, totp_enabled, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)";
        let params = [
            DbValue::text(username),
            DbValue::text(email),
            DbValue::text(username),
            DbValue::text(password_hash),
            DbValue::text(totp_secret),
            DbValue::Int(now()),
        ];
        let mut backend = self.lock()?;
        if backend.dialect() == Dialect::Postgres {
            let rows = backend.query(&format!("{sql} RETURNING id"), &params)?;
            return scalar_i64(&rows);
        }
        backend.execute(sql, &params)?;
        backend.last_insert_id()
    }

    pub fn update_totp_secret(&self, user_id: i64, secret: &str) -> ApiResult<()> {
        self.execute(
            "UPDATE users SET totp_secret = ?, totp_enabled = 0 WHERE id = ?",
            &[DbValue::text(secret), DbValue::Int(user_id)],
        )?;
        Ok(())
    }

    pub fn enable_totp(&self, user_id: i64) -> ApiResult<()> {
        self.execute(
            "UPDATE users SET totp_enabled = 1 WHERE id = ?",
            &[DbValue::Int(user_id)],
        )?;
        Ok(())
    }

    pub fn disable_totp(&self, user_id: i64) -> ApiResult<()> {
        self.execute(
            "UPDATE users SET totp_enabled = 0 WHERE id = ?",
            &[DbValue::Int(user_id)],
        )?;
        Ok(())
    }

    pub fn set_email_verified(&self, user_id: i64) -> ApiResult<()> {
        self.execute(
            "UPDATE users SET email_verified = 1, email_verified_at = ? WHERE id = ?",
            &[DbValue::Int(now()), DbValue::Int(user_id)],
        )?;
        Ok(())
    }

    pub fn reset_email_verification(&self, user_id: i64) -> ApiResult<()> {
        self.execute(
            "UPDATE users SET email_verified = 0, email_verified_at = NULL WHERE id = ?",
            &[DbValue::Int(user_id)],
        )?;
        Ok(())
    }

    pub fn store_email_code(
        &self,
        user_id: i64,
        email: &str,
        code_hash: &str,
        expires_at: i64,
    ) -> ApiResult<()> {
        let timestamp = now();
        self.execute(
            "DELETE FROM email_verifications WHERE user_id = ?",
            &[DbValue::Int(user_id)],
        )?;
        self.execute(
            "INSERT INTO email_verifications(user_id, email, code_hash, expires_at, attempts, sent_at) \
             VALUES (?, ?, ?, ?, 0, ?)",
            &[
                DbValue::Int(user_id),
                DbValue::text(email),
                DbValue::text(code_hash),
                DbValue::Int(expires_at),
                DbValue::Int(timestamp),
            ],
        )?;
        Ok(())
    }

    pub fn email_code(&self, user_id: i64) -> ApiResult<Option<EmailCodeRow>> {
        let rows = self.query(
            "SELECT user_id, email, code_hash, expires_at, attempts, sent_at \
             FROM email_verifications WHERE user_id = ?",
            &[DbValue::Int(user_id)],
        )?;
        rows.first()
            .map(|row| {
                Ok(EmailCodeRow {
                    user_id: value_i64(&row[0])?,
                    email: value_string(&row[1]),
                    code_hash: value_string(&row[2]),
                    expires_at: value_i64(&row[3])?,
                    attempts: value_i64(&row[4])?,
                    sent_at: value_i64(&row[5])?,
                })
            })
            .transpose()
    }

    pub fn fail_email_code(&self, user_id: i64) -> ApiResult<i64> {
        self.execute(
            "UPDATE email_verifications SET attempts = attempts + 1 WHERE user_id = ?",
            &[DbValue::Int(user_id)],
        )?;
        let rows = self.query(
            "SELECT attempts FROM email_verifications WHERE user_id = ?",
            &[DbValue::Int(user_id)],
        )?;
        rows.first()
            .map(|row| value_i64(&row[0]))
            .transpose()
            .map(|value| value.unwrap_or(0))
    }

    pub fn delete_email_code(&self, user_id: i64) -> ApiResult<()> {
        self.execute(
            "DELETE FROM email_verifications WHERE user_id = ?",
            &[DbValue::Int(user_id)],
        )?;
        Ok(())
    }

    pub fn update_profile(&self, user_id: i64, display_name: &str, email: &str) -> ApiResult<()> {
        self.execute(
            "UPDATE users SET display_name = ?, email = ? WHERE id = ?",
            &[
                DbValue::text(display_name),
                DbValue::text(email),
                DbValue::Int(user_id),
            ],
        )?;
        Ok(())
    }

    pub fn update_password(&self, user_id: i64, password_hash: &str) -> ApiResult<()> {
        self.execute(
            "UPDATE users SET password_hash = ? WHERE id = ?",
            &[DbValue::text(password_hash), DbValue::Int(user_id)],
        )?;
        Ok(())
    }

    pub fn create_session(&self, user_id: i64, remember: bool) -> ApiResult<(String, i64)> {
        let token = auth::random_token(32);
        let token_hash = auth::hash_token(&token);
        let timestamp = now();
        let expires_at =
            timestamp + if remember { auth::SESSION_LONG_TTL } else { auth::SESSION_SHORT_TTL };
        self.execute("DELETE FROM sessions WHERE expires_at <= ?", &[DbValue::Int(timestamp)])?;
        self.execute(
            "INSERT INTO sessions(token_hash, user_id, created_at, expires_at, last_seen_at) \
             VALUES (?, ?, ?, ?, ?)",
            &[
                DbValue::text(token_hash),
                DbValue::Int(user_id),
                DbValue::Int(timestamp),
                DbValue::Int(expires_at),
                DbValue::Int(timestamp),
            ],
        )?;
        self.execute(
            "UPDATE users SET last_login_at = ? WHERE id = ?",
            &[DbValue::Int(timestamp), DbValue::Int(user_id)],
        )?;
        Ok((token, expires_at))
    }

    pub fn delete_session(&self, token: &str) -> ApiResult<()> {
        self.execute(
            "DELETE FROM sessions WHERE token_hash = ?",
            &[DbValue::text(auth::hash_token(token))],
        )?;
        Ok(())
    }

    pub fn delete_other_sessions(&self, user_id: i64, keep_token: &str) -> ApiResult<()> {
        self.execute(
            "DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?",
            &[
                DbValue::Int(user_id),
                DbValue::text(auth::hash_token(keep_token)),
            ],
        )?;
        Ok(())
    }

    pub fn require_user(&self, token: &str) -> ApiResult<(UserRow, i64)> {
        if token.trim().is_empty() {
            return Err(ApiError::unauthorized("Session not found. Sign in again."));
        }
        let token_hash = auth::hash_token(token);
        let timestamp = now();
        let rows = self.query(
            "SELECT u.id, u.username, u.email, u.display_name, u.password_hash, \
             u.totp_secret, u.totp_enabled, u.created_at, u.last_login_at, \
             u.email_verified, u.email_verified_at, s.expires_at \
             FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?",
            &[DbValue::text(&token_hash)],
        )?;
        let Some(row) = rows.first() else {
            return Err(ApiError::unauthorized("Session expired. Sign in again."));
        };
        let expires_at = value_i64(&row[11])?;
        if expires_at <= timestamp {
            self.execute(
                "DELETE FROM sessions WHERE token_hash = ?",
                &[DbValue::text(&token_hash)],
            )?;
            return Err(ApiError::unauthorized("Session expired. Sign in again."));
        }
        self.execute(
            "UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?",
            &[DbValue::Int(timestamp), DbValue::text(&token_hash)],
        )?;
        Ok((row_user(row)?, expires_at))
    }

    pub fn activity(
        &self,
        user_id: i64,
        kind: &str,
        title: &str,
        detail: &str,
    ) -> ApiResult<()> {
        self.execute(
            "INSERT INTO activity(user_id, kind, title, detail, created_at) \
             VALUES (?, ?, ?, ?, ?)",
            &[
                DbValue::Int(user_id),
                DbValue::text(kind),
                DbValue::text(title),
                DbValue::text(detail),
                DbValue::Int(now()),
            ],
        )?;
        Ok(())
    }

    pub fn activities(&self, user_id: i64, limit: i64) -> ApiResult<Vec<ActivityDto>> {
        let rows = self.query(
            "SELECT id, kind, title, detail, created_at FROM activity \
             WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT ?",
            &[DbValue::Int(user_id), DbValue::Int(limit)],
        )?;
        rows.iter()
            .map(|row| {
                Ok(ActivityDto {
                    id: value_i64(&row[0])?,
                    kind: value_string(&row[1]),
                    title: value_string(&row[2]),
                    detail: value_string(&row[3]),
                    created_at: value_i64(&row[4])?,
                })
            })
            .collect()
    }

    pub fn activity_count(&self, user_id: i64, kind: &str) -> ApiResult<i64> {
        let rows = self.query(
            "SELECT COUNT(*) FROM activity WHERE user_id = ? AND kind = ?",
            &[DbValue::Int(user_id), DbValue::text(kind)],
        )?;
        scalar_i64(&rows)
    }

    fn execute(&self, sql: &str, params: &[DbValue]) -> ApiResult<u64> {
        self.lock()?.execute(sql, params)
    }

    fn query(&self, sql: &str, params: &[DbValue]) -> ApiResult<Vec<Vec<DbValue>>> {
        self.lock()?.query(sql, params)
    }
}

fn scalar_i64(rows: &[Vec<DbValue>]) -> ApiResult<i64> {
    rows.first()
        .and_then(|row| row.first())
        .ok_or_else(|| ApiError::internal("database", "empty query result"))
        .and_then(value_i64)
}

pub fn now() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64
}

pub fn test_connection(config: &DatabaseConfig) -> ApiResult<DatabaseInfoDto> {
    let database = Database::connect(config, None)?;
    database.info()
}

fn migration_statements(dialect: Dialect) -> Vec<&'static str> {
    match dialect {
        Dialect::Sqlite => vec![
            "CREATE TABLE IF NOT EXISTS users (
                id              INTEGER PRIMARY KEY AUTOINCREMENT,
                username        TEXT NOT NULL UNIQUE,
                email           TEXT NOT NULL UNIQUE,
                display_name    TEXT NOT NULL,
                password_hash   TEXT NOT NULL,
                totp_secret     TEXT,
                totp_enabled    INTEGER NOT NULL DEFAULT 0,
                created_at      INTEGER NOT NULL,
                last_login_at   INTEGER,
                email_verified  INTEGER NOT NULL DEFAULT 0,
                email_verified_at INTEGER
            )",
            "CREATE TABLE IF NOT EXISTS sessions (
                token_hash      TEXT PRIMARY KEY,
                user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                created_at      INTEGER NOT NULL,
                expires_at      INTEGER NOT NULL,
                last_seen_at    INTEGER NOT NULL
            )",
            "CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id)",
            "CREATE INDEX IF NOT EXISTS idx_sessions_expiry ON sessions(expires_at)",
            "CREATE TABLE IF NOT EXISTS activity (
                id              INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                kind            TEXT NOT NULL,
                title           TEXT NOT NULL,
                detail          TEXT NOT NULL DEFAULT '',
                created_at      INTEGER NOT NULL
            )",
            "CREATE INDEX IF NOT EXISTS idx_activity_user ON activity(user_id, created_at DESC)",
            "CREATE TABLE IF NOT EXISTS game_profiles (
                user_id         INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
                name            TEXT NOT NULL,
                executable      TEXT NOT NULL,
                arguments       TEXT NOT NULL DEFAULT '',
                working_dir     TEXT NOT NULL DEFAULT '',
                created_at      INTEGER NOT NULL,
                updated_at      INTEGER NOT NULL
            )",
            "CREATE TABLE IF NOT EXISTS app_meta (
                meta_key        TEXT PRIMARY KEY,
                meta_value      TEXT NOT NULL
            )",
            "INSERT INTO app_meta(meta_key, meta_value) VALUES ('schema_version', '5') \
             ON CONFLICT (meta_key) DO UPDATE SET meta_value = EXCLUDED.meta_value",
            "CREATE TABLE IF NOT EXISTS email_verifications (
                user_id         INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
                email           TEXT NOT NULL,
                code_hash       TEXT NOT NULL,
                expires_at      INTEGER NOT NULL,
                attempts        INTEGER NOT NULL DEFAULT 0,
                sent_at         INTEGER NOT NULL
            )",
            "CREATE TABLE IF NOT EXISTS game_access (
                user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                game_id         TEXT NOT NULL,
                granted_at      INTEGER NOT NULL,
                PRIMARY KEY (user_id, game_id)
            )",
            "CREATE TABLE IF NOT EXISTS game_stats (
                user_id         INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
                payload         TEXT NOT NULL,
                updated_at      INTEGER NOT NULL
            )",
        ],
        Dialect::Postgres => vec![
            "CREATE TABLE IF NOT EXISTS users (
                id              BIGSERIAL PRIMARY KEY,
                username        TEXT NOT NULL UNIQUE,
                email           TEXT NOT NULL UNIQUE,
                display_name    TEXT NOT NULL,
                password_hash   TEXT NOT NULL,
                totp_secret     TEXT,
                totp_enabled    BIGINT NOT NULL DEFAULT 0,
                created_at      BIGINT NOT NULL,
                last_login_at   BIGINT,
                email_verified  BIGINT NOT NULL DEFAULT 0,
                email_verified_at BIGINT
            )",
            "CREATE TABLE IF NOT EXISTS sessions (
                token_hash      TEXT PRIMARY KEY,
                user_id         BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                created_at      BIGINT NOT NULL,
                expires_at      BIGINT NOT NULL,
                last_seen_at    BIGINT NOT NULL
            )",
            "CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id)",
            "CREATE INDEX IF NOT EXISTS idx_sessions_expiry ON sessions(expires_at)",
            "CREATE TABLE IF NOT EXISTS activity (
                id              BIGSERIAL PRIMARY KEY,
                user_id         BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                kind            TEXT NOT NULL,
                title           TEXT NOT NULL,
                detail          TEXT NOT NULL DEFAULT '',
                created_at      BIGINT NOT NULL
            )",
            "CREATE INDEX IF NOT EXISTS idx_activity_user ON activity(user_id, created_at DESC)",
            "CREATE TABLE IF NOT EXISTS game_profiles (
                user_id         BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
                name            TEXT NOT NULL,
                executable      TEXT NOT NULL,
                arguments       TEXT NOT NULL DEFAULT '',
                working_dir     TEXT NOT NULL DEFAULT '',
                created_at      BIGINT NOT NULL,
                updated_at      BIGINT NOT NULL
            )",
            "CREATE TABLE IF NOT EXISTS app_meta (
                meta_key        TEXT PRIMARY KEY,
                meta_value      TEXT NOT NULL
            )",
            "INSERT INTO app_meta(meta_key, meta_value) VALUES ('schema_version', '5') \
             ON CONFLICT (meta_key) DO UPDATE SET meta_value = EXCLUDED.meta_value",
            "CREATE TABLE IF NOT EXISTS email_verifications (
                user_id         BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
                email           TEXT NOT NULL,
                code_hash       TEXT NOT NULL,
                expires_at      BIGINT NOT NULL,
                attempts        BIGINT NOT NULL DEFAULT 0,
                sent_at         BIGINT NOT NULL
            )",
            "CREATE TABLE IF NOT EXISTS game_access (
                user_id         BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                game_id         TEXT NOT NULL,
                granted_at      BIGINT NOT NULL,
                PRIMARY KEY (user_id, game_id)
            )",
            "CREATE TABLE IF NOT EXISTS game_stats (
                user_id         BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
                payload         TEXT NOT NULL,
                updated_at      BIGINT NOT NULL
            )",
        ],
        Dialect::Mysql => vec![
            "CREATE TABLE IF NOT EXISTS users (
                id              BIGINT AUTO_INCREMENT PRIMARY KEY,
                username        VARCHAR(64) NOT NULL,
                email           VARCHAR(160) NOT NULL,
                display_name    VARCHAR(80) NOT NULL,
                password_hash   TEXT NOT NULL,
                totp_secret     VARCHAR(128),
                totp_enabled    BIGINT NOT NULL DEFAULT 0,
                created_at      BIGINT NOT NULL,
                last_login_at   BIGINT,
                email_verified  BIGINT NOT NULL DEFAULT 0,
                email_verified_at BIGINT,
                UNIQUE KEY uq_users_username (username),
                UNIQUE KEY uq_users_email (email)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
            "CREATE TABLE IF NOT EXISTS sessions (
                token_hash      VARCHAR(64) PRIMARY KEY,
                user_id         BIGINT NOT NULL,
                created_at      BIGINT NOT NULL,
                expires_at      BIGINT NOT NULL,
                last_seen_at    BIGINT NOT NULL,
                INDEX idx_sessions_user (user_id),
                INDEX idx_sessions_expiry (expires_at),
                CONSTRAINT fk_sessions_user FOREIGN KEY (user_id)
                    REFERENCES users(id) ON DELETE CASCADE
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
            "CREATE TABLE IF NOT EXISTS activity (
                id              BIGINT AUTO_INCREMENT PRIMARY KEY,
                user_id         BIGINT NOT NULL,
                kind            VARCHAR(64) NOT NULL,
                title           VARCHAR(160) NOT NULL,
                detail          TEXT NOT NULL,
                created_at      BIGINT NOT NULL,
                INDEX idx_activity_user (user_id, created_at),
                CONSTRAINT fk_activity_user FOREIGN KEY (user_id)
                    REFERENCES users(id) ON DELETE CASCADE
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
            "CREATE TABLE IF NOT EXISTS game_profiles (
                user_id         BIGINT PRIMARY KEY,
                name            VARCHAR(64) NOT NULL,
                executable      TEXT NOT NULL,
                arguments       TEXT NOT NULL,
                working_dir     TEXT NOT NULL,
                created_at      BIGINT NOT NULL,
                updated_at      BIGINT NOT NULL,
                CONSTRAINT fk_game_profiles_user FOREIGN KEY (user_id)
                    REFERENCES users(id) ON DELETE CASCADE
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
            "CREATE TABLE IF NOT EXISTS app_meta (
                meta_key        VARCHAR(64) PRIMARY KEY,
                meta_value      TEXT NOT NULL
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
            "INSERT IGNORE INTO app_meta(meta_key, meta_value) VALUES ('schema_version', '5')",
            "CREATE TABLE IF NOT EXISTS email_verifications (
                user_id         BIGINT PRIMARY KEY,
                email           VARCHAR(160) NOT NULL,
                code_hash       VARCHAR(128) NOT NULL,
                expires_at      BIGINT NOT NULL,
                attempts        BIGINT NOT NULL DEFAULT 0,
                sent_at         BIGINT NOT NULL,
                CONSTRAINT fk_email_verifications_user FOREIGN KEY (user_id)
                    REFERENCES users(id) ON DELETE CASCADE
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
            "CREATE TABLE IF NOT EXISTS game_access (
                user_id         BIGINT NOT NULL,
                game_id         VARCHAR(64) NOT NULL,
                granted_at      BIGINT NOT NULL,
                PRIMARY KEY (user_id, game_id),
                CONSTRAINT fk_game_access_user FOREIGN KEY (user_id)
                    REFERENCES users(id) ON DELETE CASCADE
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
            "CREATE TABLE IF NOT EXISTS game_stats (
                user_id         BIGINT PRIMARY KEY,
                payload         LONGTEXT NOT NULL,
                updated_at      BIGINT NOT NULL,
                CONSTRAINT fk_game_stats_user FOREIGN KEY (user_id)
                    REFERENCES users(id) ON DELETE CASCADE
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
        ],
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sqlite_session_roundtrip_and_revocation() {
        let dir = std::env::temp_dir().join(format!("nutser-db-{}", auth::random_token(6)));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("nutser.db");
        let database = Database::sqlite(&path).unwrap();

        let secret = auth::generate_secret();
        let user_id = database
            .insert_user("tester", "tester@example.com", "hash", &secret)
            .unwrap();

        let (token, expires_at) = database.create_session(user_id, false).unwrap();
        assert!(expires_at > now());
        assert!(database.username_taken("TESTER").unwrap());
        assert!(database.email_taken("Tester@Example.com", None).unwrap());
        assert_eq!(database.count_users().unwrap(), 1);

        let (user, _) = database.require_user(&token).unwrap();
        assert_eq!(user.id, user_id);
        assert!(database.require_user("invalid-token").is_err());

        database.delete_session(&token).unwrap();
        assert!(database.require_user(&token).is_err());

        let info = database.info().unwrap();
        assert_eq!(info.backend, ENGINE_SQLITE);
        drop(database);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn redacts_passwords_in_connection_urls() {
        assert_eq!(
            redact_url("postgres://player:secret@db.example.com:5432/game"),
            "postgres://player:****@db.example.com:5432/game"
        );
        assert_eq!(
            redact_url("mysql://root@localhost/game"),
            "mysql://localhost/game"
        );
    }

    #[test]
    fn postgres_placeholders_are_numbered() {
        assert_eq!(
            pg_placeholders("SELECT * FROM users WHERE id = ? AND email = ?"),
            "SELECT * FROM users WHERE id = $1 AND email = $2"
        );
        assert_eq!(
            pg_placeholders("SELECT '?' WHERE id = ?"),
            "SELECT '?' WHERE id = $1"
        );
    }

    #[test]
    fn database_config_validates_schemes() {
        let mut config = DatabaseConfig::default();
        assert!(config.validate().is_ok());
        config.kind = DatabaseKind::Postgres;
        config.url = "mysql://localhost/game".to_string();
        assert!(config.validate().is_err());
        config.url = "postgres://localhost/game".to_string();
        assert!(config.validate().is_ok());
        config.kind = DatabaseKind::Mysql;
        config.url = "mariadb://localhost/game".to_string();
        assert_eq!(config.normalized_url(), "mysql://localhost/game");
    }
}
