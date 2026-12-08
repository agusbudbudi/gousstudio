-- Turso (libSQL / SQLite) schema. Ported from the Supabase Postgres schema.
--
-- Type conventions read by api/_lib/db.js (via PRAGMA table_info):
--   JSON_TEXT  JSON stored as text (was jsonb / text[]); returned parsed
--   BOOLEAN    0/1; returned as true/false
--   TEXT timestamps are ISO-8601 UTC strings, e.g. 2026-12-09T08:15:30.123Z
--   UUID ids are generated as lowercase v4 strings (DEFAULT below)
--
-- Apply: turso db shell gousstudio < db/schema.sql

CREATE TABLE IF NOT EXISTS services (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  slug        TEXT,
  title       TEXT,
  description TEXT,
  category    TEXT,
  icon        TEXT,
  color       TEXT,
  included    JSON_TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  order_index INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS pricelists (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  slug                TEXT,
  servicename         TEXT,
  description         TEXT,
  retailprice         NUMERIC,
  finalprice          NUMERIC,
  duration            INTEGER,
  isrevisionunlimited BOOLEAN,
  totalrevision       INTEGER,
  deliverables        JSON_TEXT,
  order_index         INTEGER,
  created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  is_show_to_customer BOOLEAN NOT NULL DEFAULT 0,
  service_id          INTEGER REFERENCES services(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS pricelists_service_id_idx ON pricelists (service_id);
CREATE INDEX IF NOT EXISTS pricelists_slug_idx ON pricelists (slug);
CREATE INDEX IF NOT EXISTS pricelists_servicename_idx ON pricelists (servicename);

CREATE TABLE IF NOT EXISTS portfolios (
  id           TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))),
  title        TEXT,
  description  TEXT,
  category     TEXT,
  tags         JSON_TEXT,
  image        TEXT,
  linkurl      TEXT,
  imgalt       TEXT,
  role         TEXT,
  tools        JSON_TEXT,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  order_index  INTEGER NOT NULL DEFAULT 0,
  pricelist_id INTEGER REFERENCES pricelists(id) ON DELETE SET NULL,
  service_id   INTEGER REFERENCES services(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS portfolios_service_id_idx ON portfolios (service_id);
CREATE INDEX IF NOT EXISTS portfolios_pricelist_id_idx ON portfolios (pricelist_id);

CREATE TABLE IF NOT EXISTS clients (
  id               TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))),
  full_name        TEXT NOT NULL,
  phone_number     TEXT,
  company          TEXT,
  notes            TEXT,
  created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  client_no        INTEGER NOT NULL,
  photo_url        TEXT,
  magic_link_token TEXT DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6))))
);
CREATE UNIQUE INDEX IF NOT EXISTS clients_magic_link_token_idx ON clients (magic_link_token);

CREATE TABLE IF NOT EXISTS orders (
  id                TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))),
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  order_number      TEXT NOT NULL,
  full_name         TEXT NOT NULL,
  phone_number      TEXT NOT NULL,
  design_category   TEXT,
  selected_package  TEXT,
  brief_detail      TEXT,
  deadline          TEXT,
  source_order      TEXT DEFAULT 'web',
  status            TEXT DEFAULT 'DRAFT',
  deliverables_url  TEXT,
  internal_notes    TEXT,
  price             NUMERIC DEFAULT 0,
  discount_value    NUMERIC DEFAULT 0,
  discount_type     TEXT DEFAULT 'fixed',
  final_price       NUMERIC,
  payment_proof_url TEXT,
  client_id         TEXT REFERENCES clients(id),
  payment_method    TEXT,
  paid_amount       NUMERIC,
  paid_at           TEXT,
  is_sandbox        BOOLEAN DEFAULT 0,
  package_details   JSON_TEXT,
  voucher_code      TEXT,
  referral_id       TEXT REFERENCES referral_codes(id),
  review_url        TEXT,
  revision_count    INTEGER NOT NULL DEFAULT 0,
  revision_notes    JSON_TEXT NOT NULL DEFAULT '[]',
  approved_at       TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS orders_order_number_idx ON orders (order_number);
CREATE INDEX IF NOT EXISTS orders_client_id_idx ON orders (client_id);
CREATE INDEX IF NOT EXISTS orders_referral_id_idx ON orders (referral_id);
CREATE INDEX IF NOT EXISTS orders_created_at_idx ON orders (created_at);

CREATE TABLE IF NOT EXISTS referral_codes (
  id             TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))),
  code           TEXT NOT NULL,
  order_id       TEXT REFERENCES orders(id),
  client_id      TEXT REFERENCES clients(id),
  discount_value INTEGER DEFAULT 5,
  discount_type  TEXT DEFAULT 'percentage',
  is_used        BOOLEAN DEFAULT 0,
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS referral_codes_code_idx ON referral_codes (code);
CREATE INDEX IF NOT EXISTS referral_codes_order_id_idx ON referral_codes (order_id);
CREATE INDEX IF NOT EXISTS referral_codes_client_id_idx ON referral_codes (client_id);

CREATE TABLE IF NOT EXISTS testimonials (
  id          TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))),
  name        TEXT NOT NULL,
  title       TEXT NOT NULL,
  rating      INTEGER NOT NULL DEFAULT 5,
  testimony   TEXT NOT NULL,
  avatar_url  TEXT,
  is_show     BOOLEAN NOT NULL DEFAULT 1,
  order_index INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS fastwork_items (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  title       TEXT,
  image       TEXT,
  url         TEXT,
  rating      NUMERIC,
  installment BOOLEAN,
  rehire      BOOLEAN,
  delay       TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  order_index INTEGER NOT NULL DEFAULT 0
);
