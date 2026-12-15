// Creates a team and its first Admin, e.g. right after the first deployment:
//   npm run create-admin -- --email you@company.com --name "Tên bạn" --team "Tên team" --remote
// Prints a one-time password for a new account; an existing account keeps its password.
import { randomBytes } from "node:crypto";
import { execute, hashPassword, q, query, target, uuid } from "./lib.mjs";

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1]?.trim() : undefined;
}

const email = arg("email")?.toLowerCase();
const name = arg("name");
const team = arg("team");
if (!email || !email.includes("@") || !name || !team) {
  console.error(
    'Cách dùng: npm run create-admin -- --email you@company.com --name "Tên bạn" --team "Tên team" [--remote]',
  );
  process.exit(1);
}
const where = target(process.argv);

const existing = query(`SELECT id FROM users WHERE email = ${q(email)}`, where)[0];
const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
const password = existing ? null : `Tf-${[...randomBytes(14)].map((b) => alphabet[b % alphabet.length]).join("")}`;
const userId = existing?.id ?? uuid();
const orgId = uuid();
const slug =
  team
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40) || "team";

const sql = [];
if (!existing) {
  sql.push(
    `INSERT INTO users (id, email, name, password_hash) VALUES (${q(userId)}, ${q(email)}, ${q(name)}, ${q(hashPassword(password))})`,
  );
}
sql.push(`INSERT INTO organizations (id, name, slug) VALUES (${q(orgId)}, ${q(team)}, ${q(`${slug}-${orgId.slice(0, 6)}`)})`);
sql.push(`INSERT INTO organization_members (organization_id, user_id, role) VALUES (${q(orgId)}, ${q(userId)}, 'ADMIN')`);
execute(sql, where, ".admin.sql");

console.log(`Đã tạo team "${team}" với Admin ${email}.`);
if (password) console.log(`Mật khẩu đăng nhập lần đầu: ${password}`);
else console.log("Tài khoản đã tồn tại nên giữ nguyên mật khẩu cũ.");
