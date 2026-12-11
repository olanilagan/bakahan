-- Farm tracker schema. Every row records who created it (an email from Cloudflare Access).

-- People allowed into the app. The owner (OWNER_EMAIL secret) is always allowed and is added on first sign-in.
CREATE TABLE members (
  email       TEXT PRIMARY KEY,           -- lower-case
  name        TEXT NOT NULL DEFAULT '',
  role        TEXT NOT NULL CHECK (role IN ('owner', 'family', 'caretaker')),
  active      INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE pens (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL,
  capacity    INTEGER,
  feed        TEXT,                        -- usual ration for this pen
  last_cleaned TEXT,                       -- YYYY-MM-DD
  notes       TEXT,
  archived    INTEGER NOT NULL DEFAULT 0,
  created_by  TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE cattle (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  tag         TEXT NOT NULL,               -- ear tag / farm ID
  tag_color   TEXT,
  vid         TEXT,                        -- visual ID / brand / name
  breed       TEXT,
  sex         TEXT CHECK (sex IN ('bull', 'steer', 'heifer', 'cow', 'calf')),
  birth_date  TEXT,
  acquired_on TEXT,
  source      TEXT,                        -- where it came from
  buy_price   REAL,                        -- hidden from caretakers
  pen_id      INTEGER REFERENCES pens(id),
  status      TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'sick', 'sold', 'dead')),
  exit_date   TEXT,
  sale_price  REAL,                        -- hidden from caretakers
  notes       TEXT,
  created_by  TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX cattle_status ON cattle(status);

CREATE TABLE weights (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  cattle_id   INTEGER NOT NULL REFERENCES cattle(id),
  date        TEXT NOT NULL,
  kg          REAL NOT NULL CHECK (kg > 0 AND kg < 2000),
  method      TEXT,                        -- scale / tape
  created_by  TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX weights_cattle ON weights(cattle_id, date);

CREATE TABLE health (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  cattle_id   INTEGER REFERENCES cattle(id), -- null = whole pen / herd treatment
  pen_id      INTEGER REFERENCES pens(id),
  date        TEXT NOT NULL,
  kind        TEXT NOT NULL,               -- deworm, vitamins, vaccine, treatment, check
  product     TEXT,
  dose        TEXT,
  notes       TEXT,
  created_by  TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX health_cattle ON health(cattle_id, date);

-- Feeds and silage inventory. Stock on hand = sum of stock_moves.
CREATE TABLE feeds (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL,
  category    TEXT NOT NULL DEFAULT 'concentrate', -- concentrate, forage, silage, mineral, medicine, other
  unit        TEXT NOT NULL DEFAULT 'kg',
  reorder_at  REAL,
  supplier    TEXT,
  cost_per_unit REAL,                      -- hidden from caretakers
  location    TEXT,
  stored_on   TEXT,                        -- silage: date ensiled
  expires_on  TEXT,
  quality     TEXT,
  notes       TEXT,
  archived    INTEGER NOT NULL DEFAULT 0,
  created_by  TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE stock_moves (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  feed_id     INTEGER NOT NULL REFERENCES feeds(id),
  date        TEXT NOT NULL,
  qty         REAL NOT NULL,               -- + received, - used
  pen_id      INTEGER REFERENCES pens(id),
  notes       TEXT,
  created_by  TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX stock_moves_feed ON stock_moves(feed_id, date);

-- Owner and family only.
CREATE TABLE money (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  date        TEXT NOT NULL,
  description TEXT NOT NULL,
  category    TEXT NOT NULL,
  amount_in   REAL NOT NULL DEFAULT 0,
  amount_out  REAL NOT NULL DEFAULT 0,
  via         TEXT,                        -- cash, bank, gcash
  notes       TEXT,
  created_by  TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX money_date ON money(date);
