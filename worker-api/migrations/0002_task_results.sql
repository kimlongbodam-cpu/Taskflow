-- Task result updates (note, links, KPI metrics) + files linked to a result.
CREATE TABLE "task_results" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "organization_id" TEXT NOT NULL,
    "task_id" TEXT NOT NULL,
    "author_id" TEXT NOT NULL,
    "note" TEXT,
    "links" JSONB NOT NULL DEFAULT '[]',
    "metrics" JSONB NOT NULL DEFAULT '[]',
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "task_results_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "task_results_organization_id_task_id_fkey" FOREIGN KEY ("organization_id", "task_id") REFERENCES "tasks" ("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "task_results_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "task_results_organization_id_task_id_created_at_idx" ON "task_results"("organization_id", "task_id", "created_at");
CREATE UNIQUE INDEX "task_results_organization_id_id_key" ON "task_results"("organization_id", "id");

-- Plain ADD COLUMN instead of Prisma's table rebuild: keeps existing rows untouched on D1.
ALTER TABLE "task_attachments" ADD COLUMN "result_id" TEXT REFERENCES "task_results" ("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "task_attachments_result_id_idx" ON "task_attachments"("result_id");
