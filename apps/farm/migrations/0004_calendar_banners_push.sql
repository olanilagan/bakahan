-- Key dates. Everyone on the farm list can see them.
CREATE TABLE events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  date        TEXT NOT NULL,               -- YYYY-MM-DD
  end_date    TEXT,                        -- last day, for events longer than one day
  time        TEXT,                        -- HH:MM, Manila time
  title       TEXT NOT NULL,
  kind        TEXT NOT NULL DEFAULT 'other',
  repeat      TEXT,                        -- null, daily, weekly, biweekly, monthly, quarterly, yearly
  repeat_until TEXT,                       -- last date it can repeat on; null = no end
  remind_days INTEGER,                     -- null = no reminder; 0 = on the day; n = n days before
  remind_time TEXT,                        -- HH:MM, Manila time; null = 07:00
  remind_mode TEXT,                        -- once, again (also on the day), daily (every day until the day)
  reminded    TEXT,                        -- the last reminder sent, so none goes out twice
  notes       TEXT,
  created_by  TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX events_date ON events(date);

-- Messages at the top of the home screen, posted by admins.
CREATE TABLE banners (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  message     TEXT NOT NULL,
  level       TEXT NOT NULL DEFAULT 'info' CHECK (level IN ('info', 'urgent')),
  show_until  TEXT,                        -- last day shown; null = until deleted
  created_by  TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- One row per phone or browser that has notifications turned on.
CREATE TABLE push_subs (
  endpoint    TEXT PRIMARY KEY,
  p256dh      TEXT NOT NULL,
  auth        TEXT NOT NULL,
  email       TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX push_subs_email ON push_subs(email);
