-- Apply before enabling larger Mimo replies. Keep input and ownership checks intact.
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE quizer_ai.messages
  DROP CONSTRAINT messages_body_check,
  ADD CONSTRAINT messages_body_check CHECK (
    char_length(body) BETWEEN 1 AND CASE WHEN role='assistant' THEN 120000 ELSE 14000 END
  ) NOT VALID;
COMMIT;
ALTER TABLE quizer_ai.messages VALIDATE CONSTRAINT messages_body_check;
