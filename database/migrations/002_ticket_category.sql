BEGIN;

ALTER TABLE tickets
  ADD COLUMN category VARCHAR(50) NOT NULL DEFAULT 'general'
  CONSTRAINT tickets_category_check
  CHECK (char_length(btrim(category)) > 0);

COMMIT;
