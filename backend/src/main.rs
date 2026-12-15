use std::time::Duration;

use anyhow::Context;
use sqlx::postgres::PgPoolOptions;
use teamflow::{build_app, config::Config, notify, seed, state::AppState, MIGRATOR};
use tracing_subscriber::EnvFilter;

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let _ = dotenvy::dotenv();
    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "teamflow=info,tower_http=info".into()),
        )
        .init();

    let config = Config::from_env()?;
    let db = PgPoolOptions::new()
        .max_connections(10)
        .acquire_timeout(Duration::from_secs(5))
        .connect(&config.database_url)
        .await
        .context("Không kết nối được PostgreSQL (kiểm tra DATABASE_URL)")?;
    MIGRATOR.run(&db).await.context("Chạy migration thất bại")?;

    if std::env::args().nth(1).as_deref() == Some("seed") {
        seed::run(&db).await?;
        println!("Đã tạo dữ liệu mẫu. Đăng nhập: an@teamflow.local / TeamFlow@123");
        return Ok(());
    }

    notify::spawn_reminder_job(
        db.clone(),
        Duration::from_secs(config.reminder_interval_secs.max(10)),
    );

    let port = config.port;
    let app = build_app(AppState::new(db, config));
    let listener = tokio::net::TcpListener::bind(("0.0.0.0", port)).await?;
    tracing::info!("TeamFlow API listening on http://localhost:{port}/api/v1");
    axum::serve(listener, app)
        .with_graceful_shutdown(async {
            let _ = tokio::signal::ctrl_c().await;
        })
        .await?;
    Ok(())
}
