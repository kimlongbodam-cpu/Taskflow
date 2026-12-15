//! Demo data for local development: `cargo run -- seed`. Safe to run twice.

use chrono::{Duration, Utc};
use sqlx::PgPool;
use uuid::Uuid;

pub const DEMO_PASSWORD: &str = "TeamFlow@123";

pub async fn run(db: &PgPool) -> anyhow::Result<()> {
    let exists: bool =
        sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM organizations WHERE slug = 'demo-team')")
            .fetch_one(db)
            .await?;
    if exists {
        println!("Dữ liệu mẫu đã có sẵn, bỏ qua.");
        return Ok(());
    }

    let hash =
        tokio::task::spawn_blocking(|| bcrypt::hash(DEMO_PASSWORD, bcrypt::DEFAULT_COST)).await??;
    let mut tx = db.begin().await?;
    let org: Uuid = sqlx::query_scalar(
        "INSERT INTO organizations (name, slug) VALUES ('Team Demo', 'demo-team') RETURNING id",
    )
    .fetch_one(&mut *tx)
    .await?;

    let people = [
        ("an@teamflow.local", "Nguyễn An", "ADMIN"),
        ("binh@teamflow.local", "Trần Bình", "MANAGER"),
        ("chi@teamflow.local", "Lê Chi", "MEMBER"),
        ("dung@teamflow.local", "Phạm Dũng", "MEMBER"),
    ];
    let mut ids = Vec::new();
    for (email, name, role) in people {
        let id: Uuid = sqlx::query_scalar(
            "INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3)
             ON CONFLICT (email) DO UPDATE SET email = EXCLUDED.email RETURNING id",
        )
        .bind(email)
        .bind(name)
        .bind(&hash)
        .fetch_one(&mut *tx)
        .await?;
        sqlx::query(
            "INSERT INTO organization_members (organization_id, user_id, role) VALUES ($1, $2, $3)",
        )
        .bind(org)
        .bind(id)
        .bind(role)
        .execute(&mut *tx)
        .await?;
        ids.push(id);
    }
    let (an, binh, chi, dung) = (ids[0], ids[1], ids[2], ids[3]);

    let now = Utc::now();
    let website: Uuid = sqlx::query_scalar(
        "INSERT INTO projects (organization_id, name, description, due_at, owner_id)
         VALUES ($1, 'Website mới', 'Làm lại trang chủ và trang sản phẩm', $2, $3) RETURNING id",
    )
    .bind(org)
    .bind(now + Duration::days(21))
    .bind(binh)
    .fetch_one(&mut *tx)
    .await?;
    let marketing: Uuid = sqlx::query_scalar(
        "INSERT INTO projects (organization_id, name, description, due_at, owner_id)
         VALUES ($1, 'Marketing tháng này', 'Nội dung mạng xã hội và email', $2, $3) RETURNING id",
    )
    .bind(org)
    .bind(now + Duration::days(10))
    .bind(an)
    .fetch_one(&mut *tx)
    .await?;

    struct T<'a> {
        title: &'a str,
        status: &'a str,
        priority: &'a str,
        due_in_hours: Option<i64>,
        project: Option<Uuid>,
        assignees: Vec<Uuid>,
        checklist: Vec<(&'a str, bool)>,
    }
    let tasks = vec![
        T {
            title: "Thiết kế lại trang chủ",
            status: "DOING",
            priority: "P1",
            due_in_hours: Some(20),
            project: Some(website),
            assignees: vec![chi],
            checklist: vec![
                ("Phác thảo bố cục", true),
                ("Chọn màu sắc", true),
                ("Bản thiết kế cuối", false),
            ],
        },
        T {
            title: "Viết nội dung trang Giới thiệu",
            status: "NEW",
            priority: "P2",
            due_in_hours: Some(72),
            project: Some(website),
            assignees: vec![dung],
            checklist: vec![("Lịch sử công ty", false), ("Đội ngũ", false)],
        },
        T {
            title: "Kiểm tra tốc độ tải trang",
            status: "REVIEW",
            priority: "P3",
            due_in_hours: Some(120),
            project: Some(website),
            assignees: vec![binh],
            checklist: vec![],
        },
        T {
            title: "Lên lịch đăng bài tuần này",
            status: "DOING",
            priority: "P2",
            due_in_hours: Some(-26),
            project: Some(marketing),
            assignees: vec![an, chi],
            checklist: vec![("Thứ 2", true), ("Thứ 4", false), ("Thứ 6", false)],
        },
        T {
            title: "Gửi email khuyến mãi",
            status: "NEW",
            priority: "P1",
            due_in_hours: Some(5),
            project: Some(marketing),
            assignees: vec![an],
            checklist: vec![
                ("Soạn nội dung", false),
                ("Duyệt danh sách người nhận", false),
            ],
        },
        T {
            title: "Họp tổng kết tháng",
            status: "NEW",
            priority: "P3",
            due_in_hours: Some(24 * 6),
            project: None,
            assignees: vec![an, binh, chi, dung],
            checklist: vec![],
        },
        T {
            title: "Cập nhật tài liệu hướng dẫn",
            status: "DONE",
            priority: "P4",
            due_in_hours: Some(-48),
            project: None,
            assignees: vec![dung],
            checklist: vec![("Phần cài đặt", true)],
        },
    ];

    for (i, t) in tasks.into_iter().enumerate() {
        let done = t.checklist.iter().filter(|(_, d)| *d).count();
        let progress = if t.status == "DONE" {
            100
        } else if t.checklist.is_empty() {
            0
        } else {
            (done * 100 / t.checklist.len()) as i32
        };
        let task: Uuid = sqlx::query_scalar(
            "INSERT INTO tasks (organization_id, number, project_id, title, status, priority, progress, due_at, creator_id, completed_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, CASE WHEN $5 = 'DONE' THEN now() END) RETURNING id",
        )
        .bind(org)
        .bind(i as i32 + 1)
        .bind(t.project)
        .bind(t.title)
        .bind(t.status)
        .bind(t.priority)
        .bind(progress)
        .bind(t.due_in_hours.map(|h| now + Duration::hours(h)))
        .bind(an)
        .fetch_one(&mut *tx)
        .await?;
        for user in t.assignees {
            sqlx::query("INSERT INTO task_assignees (task_id, user_id) VALUES ($1, $2)")
                .bind(task)
                .bind(user)
                .execute(&mut *tx)
                .await?;
        }
        for (pos, (title, is_done)) in t.checklist.into_iter().enumerate() {
            sqlx::query("INSERT INTO checklist_items (task_id, title, is_done, position) VALUES ($1, $2, $3, $4)")
                .bind(task)
                .bind(title)
                .bind(is_done)
                .bind(pos as i32)
                .execute(&mut *tx)
                .await?;
        }
    }
    sqlx::query("UPDATE organizations SET task_seq = 7 WHERE id = $1")
        .bind(org)
        .execute(&mut *tx)
        .await?;
    for (name, color) in [
        ("Gấp", "#ef4444"),
        ("Khách hàng", "#0ea5e9"),
        ("Nội bộ", "#10b981"),
    ] {
        sqlx::query("INSERT INTO labels (organization_id, name, color) VALUES ($1, $2, $3)")
            .bind(org)
            .bind(name)
            .bind(color)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    Ok(())
}
