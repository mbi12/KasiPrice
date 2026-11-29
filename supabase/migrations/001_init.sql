-- Nicole Beauty Parlour — Supabase Postgres schema (audit E1)
--
-- Table names use the `nbp_` prefix, matching the storage driver in
-- lib/storage.js and the existing supabase/schema.sql. (The audit brief named
-- bare `styles`/`promotions`/`bookings`/`settings`; the code uses `nbp_*`, so
-- we follow the code to keep the driver working.)
--
-- The app's Postgres driver (STORAGE_DRIVER=postgres) creates these tables
-- idempotently at startup, so running this migration is optional but recommended
-- for RLS and index configuration.

-- ---------- Tables ----------

CREATE TABLE IF NOT EXISTS nbp_styles (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  category      TEXT,
  image         TEXT,
  pricing_mode  TEXT NOT NULL DEFAULT 'matrix',
  flat_price    DOUBLE PRECISION NOT NULL DEFAULT 0,
  price_offset  DOUBLE PRECISION NOT NULL DEFAULT 0,
  default_size  TEXT,
  default_length TEXT,
  duration      TEXT,
  packs         TEXT,
  description   TEXT,
  badge         TEXT,
  active        BOOLEAN NOT NULL DEFAULT TRUE,
  featured      BOOLEAN NOT NULL DEFAULT FALSE,
  rating        DOUBLE PRECISION NOT NULL DEFAULT 0,
  reviews_count INTEGER NOT NULL DEFAULT 0,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS nbp_promotions (
  id              TEXT PRIMARY KEY,
  title           TEXT,
  subtitle        TEXT,
  code            TEXT,
  discount_percent DOUBLE PRECISION NOT NULL DEFAULT 0,
  image           TEXT,
  price_highlight TEXT,
  theme           TEXT,
  style_id        TEXT,
  valid_until     TEXT,
  badge           TEXT,
  active          BOOLEAN NOT NULL DEFAULT FALSE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS nbp_bookings (
  id           TEXT PRIMARY KEY,
  status       TEXT NOT NULL DEFAULT 'Confirmed',
  client_name  TEXT,
  client_phone TEXT,
  style_id     TEXT,
  style_name   TEXT,
  style_image  TEXT,
  size         TEXT,
  size_label   TEXT,
  length       TEXT,
  length_label TEXT,
  hair_color   TEXT,
  stylist_id   TEXT,
  stylist_name TEXT,
  date         TEXT,
  time         TEXT,
  add_ons      TEXT[],
  promo_code   TEXT,
  subtotal     DOUBLE PRECISION NOT NULL DEFAULT 0,
  discount     DOUBLE PRECISION NOT NULL DEFAULT 0,
  total        DOUBLE PRECISION NOT NULL DEFAULT 0,
  payment_method TEXT,
  notes        TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Settings holds the price matrix and the admin credential hash.
CREATE TABLE IF NOT EXISTS nbp_settings (
  key   TEXT PRIMARY KEY,
  value JSONB
);

-- Server mirror of the conversation (used for the admin inbox view).
CREATE TABLE IF NOT EXISTS nbp_messages (
  id          TEXT PRIMARY KEY,
  thread_id   TEXT NOT NULL DEFAULT '',
  sender      TEXT NOT NULL,
  sender_name TEXT,
  text        TEXT,
  image       TEXT,
  badge       TEXT,
  timestamp   TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Client accounts: phone + password (set on first booking). Passwords are
-- stored only as scrypt hashes.
CREATE TABLE IF NOT EXISTS nbp_clients (
  phone         TEXT PRIMARY KEY,
  name          TEXT,
  password_hash TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ---------- Indexes ----------

-- Prevent double-booking a braider's slot (ignore cancelled bookings).
CREATE UNIQUE INDEX IF NOT EXISTS nbp_bookings_slot_unique
  ON nbp_bookings (stylist_id, date, time)
  WHERE status <> 'Cancelled';

CREATE INDEX IF NOT EXISTS nbp_bookings_created_idx ON nbp_bookings (created_at DESC);
CREATE INDEX IF NOT EXISTS nbp_messages_thread_idx ON nbp_messages (thread_id, created_at);

-- ---------- Row Level Security ----------

ALTER TABLE nbp_styles    ENABLE ROW LEVEL SECURITY;
ALTER TABLE nbp_promotions ENABLE ROW LEVEL SECURITY;
ALTER TABLE nbp_bookings  ENABLE ROW LEVEL SECURITY;
ALTER TABLE nbp_settings  ENABLE ROW LEVEL SECURITY;
ALTER TABLE nbp_messages  ENABLE ROW LEVEL SECURITY;
ALTER TABLE nbp_clients   ENABLE ROW LEVEL SECURITY;

-- No public policies: only the service role (which bypasses RLS) accesses data.
-- Replace with explicit ownership policies if you later add app users.
