-- RO Survivors 玩家交易所 D1 schema
-- 在 Cloudflare 後台 D1 主控台整段貼上執行一次即可。
CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  nickname TEXT NOT NULL DEFAULT '無名玩家',
  balance INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0),
  pending INTEGER NOT NULL DEFAULT 0 CHECK (pending >= 0),
  last_write_at INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS gear_registry (
  uid TEXT PRIMARY KEY,
  first_account TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS escrow (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  kind TEXT NOT NULL CHECK (kind IN ('gear','cards','materials','jewels')),
  item_id TEXT NOT NULL,
  qty INTEGER NOT NULL CHECK (qty > 0),
  gear_json TEXT,
  gear_uid TEXT UNIQUE,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_escrow_account ON escrow(account_id);
CREATE TABLE IF NOT EXISTS listings (
  id TEXT PRIMARY KEY,
  seller_id TEXT NOT NULL REFERENCES accounts(id),
  kind TEXT NOT NULL CHECK (kind IN ('gear','cards','materials','jewels')),
  item_id TEXT NOT NULL,
  qty INTEGER NOT NULL CHECK (qty > 0),
  gear_json TEXT,
  gear_uid TEXT,
  price INTEGER NOT NULL CHECK (price > 0),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','sold','cancelled')),
  buyer_id TEXT,
  created_at INTEGER NOT NULL,
  sold_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_listings_status ON listings(status, kind, price);
CREATE INDEX IF NOT EXISTS idx_listings_seller ON listings(seller_id, status);
CREATE TABLE IF NOT EXISTS withdrawals (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed')),
  created_at INTEGER NOT NULL,
  confirmed_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_withdrawals_account ON withdrawals(account_id, status);
CREATE TABLE IF NOT EXISTS daily_counters (
  account_id TEXT NOT NULL,
  day TEXT NOT NULL,
  counter TEXT NOT NULL,
  amount INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (account_id, day, counter)
);
-- 交易守衛：batch 內插入 ok=0 會違反 CHECK，整批回滾（原子性用）
CREATE TABLE IF NOT EXISTS tx_guard (
  ok INTEGER NOT NULL CHECK (ok = 1)
);
CREATE TRIGGER IF NOT EXISTS tx_guard_cleanup AFTER INSERT ON tx_guard
BEGIN
  DELETE FROM tx_guard WHERE rowid < NEW.rowid;
END;
