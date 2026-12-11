-- Two roles only: admin (owner, siblings, family) and staff (workers, employees).
CREATE TABLE members_new (
  email       TEXT PRIMARY KEY,
  name        TEXT NOT NULL DEFAULT '',
  role        TEXT NOT NULL CHECK (role IN ('admin', 'staff')),
  active      INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
INSERT INTO members_new (email, name, role, active, created_at)
  SELECT email, name, CASE role WHEN 'caretaker' THEN 'staff' ELSE 'admin' END, active, created_at FROM members;
DROP TABLE members;
ALTER TABLE members_new RENAME TO members;
