-- Photos live in the private R2 bucket "farm-photos"; this table indexes them.
-- A photo belongs to an animal, and optionally to one of its log entries (a weight or a treatment).
CREATE TABLE photos (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  r2_key      TEXT NOT NULL UNIQUE,        -- full size; the thumbnail is r2_key with "_t" before ".jpg"
  cattle_id   INTEGER REFERENCES cattle(id),
  log_kind    TEXT CHECK (log_kind IN ('weight', 'health')),
  log_id      INTEGER,
  caption     TEXT,
  taken_on    TEXT,                        -- YYYY-MM-DD
  bytes       INTEGER,
  width       INTEGER,
  height      INTEGER,
  created_by  TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX photos_cattle ON photos(cattle_id, taken_on);
CREATE INDEX photos_log ON photos(log_kind, log_id);

-- Main photo shown in the cattle list.
ALTER TABLE cattle ADD COLUMN photo_id INTEGER REFERENCES photos(id);
