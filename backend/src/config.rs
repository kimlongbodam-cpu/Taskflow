use anyhow::{bail, Context, Result};
use std::path::PathBuf;

#[derive(Clone, Debug)]
pub struct Config {
    pub database_url: String,
    pub port: u16,
    pub frontend_origin: String,
    pub jwt_access_secret: String,
    pub jwt_refresh_secret: String,
    pub access_ttl_secs: i64,
    pub refresh_ttl_secs: i64,
    pub upload_dir: PathBuf,
    /// How often the reminder job scans for due-soon / overdue tasks.
    pub reminder_interval_secs: u64,
}

fn var(name: &str) -> Option<String> {
    std::env::var(name).ok().filter(|v| !v.trim().is_empty())
}

fn parse_or<T: std::str::FromStr>(name: &str, default: T) -> Result<T> {
    match var(name) {
        None => Ok(default),
        Some(raw) => raw
            .trim()
            .parse()
            .map_err(|_| anyhow::anyhow!("{name} không hợp lệ: {raw}")),
    }
}

impl Config {
    pub fn from_env() -> Result<Self> {
        let jwt_access_secret = var("JWT_ACCESS_SECRET").context("Thiếu JWT_ACCESS_SECRET")?;
        let jwt_refresh_secret = var("JWT_REFRESH_SECRET").context("Thiếu JWT_REFRESH_SECRET")?;
        if jwt_access_secret.len() < 32 || jwt_refresh_secret.len() < 32 {
            bail!("JWT_ACCESS_SECRET và JWT_REFRESH_SECRET phải dài ít nhất 32 ký tự");
        }
        if jwt_access_secret == jwt_refresh_secret {
            bail!("JWT_ACCESS_SECRET và JWT_REFRESH_SECRET phải khác nhau");
        }
        Ok(Self {
            database_url: var("DATABASE_URL").context("Thiếu DATABASE_URL")?,
            port: parse_or("PORT", 4000)?,
            frontend_origin: var("FRONTEND_ORIGIN")
                .unwrap_or_else(|| "http://localhost:3000".into()),
            jwt_access_secret,
            jwt_refresh_secret,
            access_ttl_secs: parse_or("JWT_ACCESS_TTL_SECONDS", 900)?,
            refresh_ttl_secs: parse_or("JWT_REFRESH_TTL_SECONDS", 604_800)?,
            upload_dir: var("UPLOAD_DIR")
                .map(PathBuf::from)
                .unwrap_or_else(|| PathBuf::from("uploads")),
            reminder_interval_secs: parse_or("REMINDER_INTERVAL_SECONDS", 60)?,
        })
    }
}
