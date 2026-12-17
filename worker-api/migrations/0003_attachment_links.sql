-- Link attachments: a URL instead of stored file bytes.
ALTER TABLE "task_attachments" ADD COLUMN "url" TEXT;
