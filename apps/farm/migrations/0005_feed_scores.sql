-- Feed scoring: the feed left in the trough from the last fill, weighed before the next one.
-- Kept apart from stock_moves, so it never changes the stock on hand.
CREATE TABLE feed_scores (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  date        TEXT NOT NULL,               -- YYYY-MM-DD
  time        TEXT,                        -- HH:MM, Manila time
  pen_id      INTEGER REFERENCES pens(id),
  leftover_kg REAL NOT NULL,               -- 0 = trough was empty
  fill_kg     REAL,                        -- weight of the last fill, if known; gives the % left
  notes       TEXT,
  created_by  TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX feed_scores_date ON feed_scores(date);
