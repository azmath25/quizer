-- Additive migration. No existing conversations are removed.
BEGIN;
ALTER TABLE quizer_ai.threads ADD COLUMN IF NOT EXISTS pinned boolean NOT NULL DEFAULT false, ADD COLUMN IF NOT EXISTS archived_at timestamptz, ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
CREATE INDEX IF NOT EXISTS threads_live_owner_recent ON quizer_ai.threads(owner_uid, (archived_at IS NOT NULL), updated_at DESC,id DESC) WHERE deleted_at IS NULL;
GRANT DELETE ON quizer_ai.messages TO quizer_app;
COMMIT;
