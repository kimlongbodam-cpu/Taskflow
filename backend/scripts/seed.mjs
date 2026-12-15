// Demo data for local development: `npm run seed` (add `-- --remote` for the deployed DB).
// Safe to run twice. Every demo account uses the password below.
import { execute, hashPassword, q, query, searchable, target, uuid } from "./lib.mjs";

const DEMO_PASSWORD = "TeamFlow@123";
const where = target(process.argv);

if (query("SELECT 1 AS ok FROM organizations WHERE slug = 'demo-team'", where).length > 0) {
  console.log("Dữ liệu mẫu đã có sẵn, bỏ qua.");
  process.exit(0);
}

const hash = hashPassword(DEMO_PASSWORD);
const now = Date.now();
const at = (hours) => (hours === null ? null : new Date(now + hours * 3_600_000).toISOString());
const sql = [];
const org = uuid();
sql.push(`INSERT INTO organizations (id, name, slug, task_seq) VALUES (${q(org)}, 'Team Demo', 'demo-team', 7)`);

const people = [
  ["an@teamflow.local", "Nguyễn An", "ADMIN"],
  ["binh@teamflow.local", "Trần Bình", "MANAGER"],
  ["chi@teamflow.local", "Lê Chi", "MEMBER"],
  ["dung@teamflow.local", "Phạm Dũng", "MEMBER"],
];
const user = (email) => `(SELECT id FROM users WHERE email = ${q(email)})`;
for (const [email, name, role] of people) {
  sql.push(
    `INSERT INTO users (id, email, name, password_hash) VALUES (${q(uuid())}, ${q(email)}, ${q(name)}, ${q(hash)}) ON CONFLICT (email) DO NOTHING`,
  );
  sql.push(
    `INSERT INTO organization_members (organization_id, user_id, role) VALUES (${q(org)}, ${user(email)}, ${q(role)})`,
  );
}
const [an, binh, chi, dung] = people.map(([email]) => email);

const website = uuid();
const marketing = uuid();
for (const [id, name, description, days, owner] of [
  [website, "Website mới", "Làm lại trang chủ và trang sản phẩm", 21, binh],
  [marketing, "Marketing tháng này", "Nội dung mạng xã hội và email", 10, an],
]) {
  sql.push(
    `INSERT INTO projects (id, organization_id, name, name_search, description, due_at, owner_id)
     VALUES (${q(id)}, ${q(org)}, ${q(name)}, ${q(searchable(name))}, ${q(description)}, ${q(at(days * 24))}, ${user(owner)})`,
  );
}

const tasks = [
  {
    title: "Thiết kế lại trang chủ", status: "DOING", priority: "P1", due: 20, project: website, assignees: [chi],
    checklist: [["Phác thảo bố cục", true], ["Chọn màu sắc", true], ["Bản thiết kế cuối", false]],
  },
  {
    title: "Viết nội dung trang Giới thiệu", status: "NEW", priority: "P2", due: 72, project: website, assignees: [dung],
    checklist: [["Lịch sử công ty", false], ["Đội ngũ", false]],
  },
  { title: "Kiểm tra tốc độ tải trang", status: "REVIEW", priority: "P3", due: 120, project: website, assignees: [binh], checklist: [] },
  {
    title: "Lên lịch đăng bài tuần này", status: "DOING", priority: "P2", due: -26, project: marketing, assignees: [an, chi],
    checklist: [["Thứ 2", true], ["Thứ 4", false], ["Thứ 6", false]],
  },
  {
    title: "Gửi email khuyến mãi", status: "NEW", priority: "P1", due: 5, project: marketing, assignees: [an],
    checklist: [["Soạn nội dung", false], ["Duyệt danh sách người nhận", false]],
  },
  { title: "Họp tổng kết tháng", status: "NEW", priority: "P3", due: 24 * 6, project: null, assignees: [an, binh, chi, dung], checklist: [] },
  {
    title: "Cập nhật tài liệu hướng dẫn", status: "DONE", priority: "P4", due: -48, project: null, assignees: [dung],
    checklist: [["Phần cài đặt", true]],
  },
];
tasks.forEach((t, i) => {
  const id = uuid();
  const done = t.checklist.filter(([, d]) => d).length;
  const progress = t.status === "DONE" ? 100 : t.checklist.length ? Math.floor((done * 100) / t.checklist.length) : 0;
  const completedAt = t.status === "DONE" ? new Date(now).toISOString() : null;
  sql.push(
    `INSERT INTO tasks (id, organization_id, number, project_id, title, search_text, status, priority, progress, due_at, creator_id, completed_at)
     VALUES (${q(id)}, ${q(org)}, ${i + 1}, ${q(t.project)}, ${q(t.title)}, ${q(searchable(t.title))}, ${q(t.status)},
             ${q(t.priority)}, ${progress}, ${q(at(t.due))}, ${user(an)}, ${q(completedAt)})`,
  );
  for (const email of t.assignees) {
    sql.push(`INSERT INTO task_assignees (task_id, user_id) VALUES (${q(id)}, ${user(email)})`);
  }
  t.checklist.forEach(([title, isDone], pos) =>
    sql.push(
      `INSERT INTO checklist_items (id, task_id, title, is_done, position) VALUES (${q(uuid())}, ${q(id)}, ${q(title)}, ${q(isDone)}, ${pos})`,
    ),
  );
});
for (const [name, color] of [["Gấp", "#ef4444"], ["Khách hàng", "#0ea5e9"], ["Nội bộ", "#10b981"]]) {
  sql.push(`INSERT INTO labels (id, organization_id, name, color) VALUES (${q(uuid())}, ${q(org)}, ${q(name)}, ${q(color)})`);
}

execute(sql, where, ".seed.sql");
console.log(`Đã tạo dữ liệu mẫu. Đăng nhập: an@teamflow.local / ${DEMO_PASSWORD}`);
