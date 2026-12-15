-- API key cho từng team (để hệ thống khác đẩy dữ liệu vào) và mã ngoài cho task import.

CREATE TABLE api_keys (
    id              TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    -- Key mang quyền của người tạo trong team; người đó bị khóa thì key ngừng hoạt động.
    created_by      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name            TEXT NOT NULL,
    -- vài ký tự đầu của key, để nhận ra key trong danh sách
    prefix          TEXT NOT NULL,
    -- SHA-256 của key; bản thân key chỉ hiện một lần lúc tạo
    key_hash        TEXT NOT NULL UNIQUE,
    created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    last_used_at    TEXT,
    revoked_at      TEXT
);
CREATE INDEX api_keys_org_idx ON api_keys (organization_id);

-- Mã của task ở hệ thống nguồn (vd. "jira-123"); import lại cùng mã thì cập nhật thay vì tạo mới.
ALTER TABLE tasks ADD COLUMN external_id TEXT;
CREATE UNIQUE INDEX tasks_external_id_idx ON tasks (organization_id, external_id)
    WHERE external_id IS NOT NULL AND deleted_at IS NULL;
