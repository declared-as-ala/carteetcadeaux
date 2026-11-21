-- Logo stocke en base (inclus dans les sauvegardes) : PNG/JPEG/WebP uniquement, 512 Ko max (controle applicatif + CHECK).
ALTER TABLE merchants ADD COLUMN logo_data BYTEA, ADD COLUMN logo_mime TEXT, ADD COLUMN logo_version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE merchants ADD CONSTRAINT chk_logo CHECK (
  (logo_data IS NULL AND logo_mime IS NULL)
  OR (logo_data IS NOT NULL AND octet_length(logo_data) <= 524288 AND logo_mime IN ('image/png','image/jpeg','image/webp')));
