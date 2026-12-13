-- Apply after 20261213_chat_management.sql, before deploying the hub.
BEGIN;
ALTER TABLE quizer_ai.messages
  ADD COLUMN IF NOT EXISTS capability text NOT NULL DEFAULT 'chat.general',
  ADD COLUMN IF NOT EXISTS revision_of text;
COMMIT;
