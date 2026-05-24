import Database from "better-sqlite3";
import { randomBytes, randomInt } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

const DB_PATH = process.env.DATABASE_PATH ?? "./data/tempowatch.db";
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

mkdirSync(dirname(DB_PATH), { recursive: true });

export const db = new Database(DB_PATH);

db.pragma("journal_mode = WAL");

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE,
    stripe_customer_id TEXT,
    stripe_subscription_id TEXT,
    subscription_status TEXT NOT NULL DEFAULT 'inactive',
    webhook_secret TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS watched_addresses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    address TEXT NOT NULL,
    network TEXT NOT NULL,
    label TEXT,
    created_at INTEGER NOT NULL,
    UNIQUE(user_id, address, network)
  );

  CREATE TABLE IF NOT EXISTS settings (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    webhook_url TEXT,
    network TEXT NOT NULL DEFAULT 'mainnet',
    token_filter TEXT NOT NULL DEFAULT 'stablecoins',
    min_amount_usd REAL NOT NULL DEFAULT 0,
    alert_email TEXT,
    email_alerts_enabled INTEGER NOT NULL DEFAULT 0,
    demo_seeded INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS alerts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT NOT NULL,
    watched_address TEXT NOT NULL,
    network TEXT NOT NULL,
    token_address TEXT NOT NULL,
    token_symbol TEXT NOT NULL,
    from_address TEXT NOT NULL,
    to_address TEXT NOT NULL,
    amount TEXT NOT NULL,
    amount_formatted TEXT NOT NULL,
    tx_hash TEXT NOT NULL,
    block_number INTEGER NOT NULL,
    log_index INTEGER NOT NULL,
    webhook_delivered INTEGER NOT NULL DEFAULT 0,
    email_delivered INTEGER NOT NULL DEFAULT 0,
    is_demo INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    UNIQUE(tx_hash, log_index, user_id)
  );

  CREATE TABLE IF NOT EXISTS chain_cursor (
    network TEXT PRIMARY KEY,
    last_block INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS auth_codes (
    email TEXT PRIMARY KEY,
    code TEXT NOT NULL,
    expires_at INTEGER NOT NULL
  );
`);

function migrate() {
  const cols = db
    .prepare(`PRAGMA table_info(settings)`)
    .all() as { name: string }[];
  const names = new Set(cols.map((c) => c.name));
  const add = (sql: string) => {
    try {
      db.exec(sql);
    } catch {
      /* column may exist */
    }
  };
  if (!names.has("token_filter")) add(`ALTER TABLE settings ADD COLUMN token_filter TEXT NOT NULL DEFAULT 'stablecoins'`);
  if (!names.has("min_amount_usd")) add(`ALTER TABLE settings ADD COLUMN min_amount_usd REAL NOT NULL DEFAULT 0`);
  if (!names.has("alert_email")) add(`ALTER TABLE settings ADD COLUMN alert_email TEXT`);
  if (!names.has("email_alerts_enabled")) add(`ALTER TABLE settings ADD COLUMN email_alerts_enabled INTEGER NOT NULL DEFAULT 0`);
  if (!names.has("demo_seeded")) add(`ALTER TABLE settings ADD COLUMN demo_seeded INTEGER NOT NULL DEFAULT 0`);

  const alertCols = db.prepare(`PRAGMA table_info(alerts)`).all() as { name: string }[];
  const alertNames = new Set(alertCols.map((c) => c.name));
  if (!alertNames.has("email_delivered")) add(`ALTER TABLE alerts ADD COLUMN email_delivered INTEGER NOT NULL DEFAULT 0`);
  if (!alertNames.has("is_demo")) add(`ALTER TABLE alerts ADD COLUMN is_demo INTEGER NOT NULL DEFAULT 0`);
}

migrate();

export interface SettingsRow {
  user_id: string;
  webhook_url: string | null;
  network: string;
  token_filter: string;
  min_amount_usd: number;
  alert_email: string | null;
  email_alerts_enabled: number;
  demo_seeded: number;
}

export function settingsToJson(s: SettingsRow) {
  return {
    webhookUrl: s.webhook_url,
    network: s.network,
    tokenFilter: s.token_filter,
    minAmountUsd: s.min_amount_usd,
    alertEmail: s.alert_email,
    emailAlertsEnabled: s.email_alerts_enabled === 1,
    demoSeeded: s.demo_seeded === 1,
  };
}

export function createUser(id: string, email: string | null) {
  const webhookSecret = randomBytes(24).toString("hex");
  const now = Date.now();
  db.prepare(
    `INSERT INTO users (id, email, subscription_status, webhook_secret, created_at)
     VALUES (?, ?, 'inactive', ?, ?)`,
  ).run(id, email, webhookSecret, now);
  db.prepare(`INSERT INTO settings (user_id, network) VALUES (?, 'mainnet')`).run(id);
  return webhookSecret;
}

export function getUser(id: string) {
  return db.prepare(`SELECT * FROM users WHERE id = ?`).get(id) as UserRow | undefined;
}

export function getUserByEmail(email: string) {
  return db
    .prepare(`SELECT * FROM users WHERE email = ?`)
    .get(email.toLowerCase()) as UserRow | undefined;
}

export function setUserEmail(userId: string, email: string) {
  db.prepare(`UPDATE users SET email = ? WHERE id = ?`).run(email.toLowerCase(), userId);
}

export function getUserByStripeCustomer(customerId: string) {
  return db
    .prepare(`SELECT * FROM users WHERE stripe_customer_id = ?`)
    .get(customerId) as UserRow | undefined;
}

export function updateSubscription(
  userId: string,
  data: {
    stripeCustomerId?: string;
    stripeSubscriptionId?: string;
    status: string;
    email?: string;
  },
) {
  db.prepare(
    `UPDATE users SET
      stripe_customer_id = COALESCE(?, stripe_customer_id),
      stripe_subscription_id = COALESCE(?, stripe_subscription_id),
      subscription_status = ?,
      email = COALESCE(?, email)
     WHERE id = ?`,
  ).run(
    data.stripeCustomerId ?? null,
    data.stripeSubscriptionId ?? null,
    data.status,
    data.email?.toLowerCase() ?? null,
    userId,
  );
}

export function isSubscribed(user: UserRow): boolean {
  if (process.env.DEV_BYPASS_PAYMENT === "true") return true;
  return user.subscription_status === "active";
}

export interface UserRow {
  id: string;
  email: string | null;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  subscription_status: string;
  webhook_secret: string;
  created_at: number;
}

export function getSettings(userId: string) {
  return db.prepare(`SELECT * FROM settings WHERE user_id = ?`).get(userId) as
    | SettingsRow
    | undefined;
}

export function updateSettings(
  userId: string,
  data: {
    webhookUrl?: string | null;
    network?: string;
    tokenFilter?: string;
    minAmountUsd?: number;
    alertEmail?: string | null;
    emailAlertsEnabled?: boolean;
    demoSeeded?: boolean;
  },
) {
  const cur = getSettings(userId);
  if (!cur) return;

  db.prepare(
    `UPDATE settings SET
      webhook_url = ?,
      network = ?,
      token_filter = ?,
      min_amount_usd = ?,
      alert_email = ?,
      email_alerts_enabled = ?,
      demo_seeded = ?
     WHERE user_id = ?`,
  ).run(
    data.webhookUrl !== undefined ? data.webhookUrl : cur.webhook_url,
    data.network ?? cur.network,
    data.tokenFilter ?? cur.token_filter,
    data.minAmountUsd ?? cur.min_amount_usd,
    data.alertEmail !== undefined ? data.alertEmail?.toLowerCase() ?? null : cur.alert_email,
    data.emailAlertsEnabled !== undefined
      ? data.emailAlertsEnabled
        ? 1
        : 0
      : cur.email_alerts_enabled,
    data.demoSeeded !== undefined ? (data.demoSeeded ? 1 : 0) : cur.demo_seeded,
    userId,
  );
}

export function listWatchedAddresses(userId: string) {
  return db
    .prepare(
      `SELECT * FROM watched_addresses WHERE user_id = ? ORDER BY created_at DESC`,
    )
    .all(userId) as WatchedAddressRow[];
}

export function addWatchedAddress(
  userId: string,
  address: string,
  network: string,
  label: string | null,
) {
  return db
    .prepare(
      `INSERT INTO watched_addresses (user_id, address, network, label, created_at)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .run(userId, address.toLowerCase(), network, label, Date.now());
}

export function removeWatchedAddress(userId: string, id: number) {
  return db
    .prepare(`DELETE FROM watched_addresses WHERE id = ? AND user_id = ?`)
    .run(id, userId);
}

export function listAlerts(userId: string, limit = 200) {
  const since = Date.now() - THIRTY_DAYS_MS;
  return db
    .prepare(
      `SELECT * FROM alerts
       WHERE user_id = ? AND created_at >= ?
       ORDER BY created_at DESC
       LIMIT ?`,
    )
    .all(userId, since, limit) as AlertRow[];
}

export function insertAlert(data: {
  userId: string;
  watchedAddress: string;
  network: string;
  tokenAddress: string;
  tokenSymbol: string;
  fromAddress: string;
  toAddress: string;
  amount: string;
  amountFormatted: string;
  txHash: string;
  blockNumber: number;
  logIndex: number;
  webhookDelivered: boolean;
  emailDelivered?: boolean;
  isDemo?: boolean;
}) {
  try {
    db.prepare(
      `INSERT INTO alerts (
        user_id, watched_address, network, token_address, token_symbol,
        from_address, to_address, amount, amount_formatted, tx_hash,
        block_number, log_index, webhook_delivered, email_delivered, is_demo, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      data.userId,
      data.watchedAddress.toLowerCase(),
      data.network,
      data.tokenAddress,
      data.tokenSymbol,
      data.fromAddress.toLowerCase(),
      data.toAddress.toLowerCase(),
      data.amount,
      data.amountFormatted,
      data.txHash,
      data.blockNumber,
      data.logIndex,
      data.webhookDelivered ? 1 : 0,
      data.emailDelivered ? 1 : 0,
      data.isDemo ? 1 : 0,
      Date.now(),
    );
    return true;
  } catch {
    return false;
  }
}

export interface AlertRow {
  id: number;
  user_id: string;
  watched_address: string;
  network: string;
  token_address: string;
  token_symbol: string;
  from_address: string;
  to_address: string;
  amount: string;
  amount_formatted: string;
  tx_hash: string;
  block_number: number;
  log_index: number;
  webhook_delivered: number;
  email_delivered: number;
  is_demo: number;
  created_at: number;
}

export function getChainCursor(network: string) {
  return db
    .prepare(`SELECT last_block FROM chain_cursor WHERE network = ?`)
    .get(network) as { last_block: number } | undefined;
}

export function setChainCursor(network: string, block: number) {
  db.prepare(
    `INSERT INTO chain_cursor (network, last_block) VALUES (?, ?)
     ON CONFLICT(network) DO UPDATE SET last_block = excluded.last_block`,
  ).run(network, block);
}

export interface MonitorRow extends WatchedAddressRow {
  webhook_url: string | null;
  webhook_secret: string;
  subscription_status: string;
  token_filter: string;
  min_amount_usd: number;
  alert_email: string | null;
  email_alerts_enabled: number;
}

export function listAllWatchedForMonitor() {
  return db
    .prepare(
      `SELECT wa.*, s.webhook_url, s.token_filter, s.min_amount_usd,
              s.alert_email, s.email_alerts_enabled,
              u.webhook_secret, u.subscription_status
       FROM watched_addresses wa
       JOIN users u ON u.id = wa.user_id
       JOIN settings s ON s.user_id = wa.user_id
       WHERE u.subscription_status = 'active'
          OR ? = 'true'`,
    )
    .all(process.env.DEV_BYPASS_PAYMENT === "true" ? "true" : "false") as MonitorRow[];
}

export function saveAuthCode(email: string, code: string, expiresAt: number) {
  db.prepare(
    `INSERT INTO auth_codes (email, code, expires_at) VALUES (?, ?, ?)
     ON CONFLICT(email) DO UPDATE SET code = excluded.code, expires_at = excluded.expires_at`,
  ).run(email.toLowerCase(), code, expiresAt);
}

export function verifyAuthCode(email: string, code: string): boolean {
  const row = db
    .prepare(`SELECT code, expires_at FROM auth_codes WHERE email = ?`)
    .get(email.toLowerCase()) as { code: string; expires_at: number } | undefined;
  if (!row) return false;
  if (Date.now() > row.expires_at) return false;
  if (row.code !== code) return false;
  db.prepare(`DELETE FROM auth_codes WHERE email = ?`).run(email.toLowerCase());
  return true;
}

export function generateAuthCode(): string {
  return String(randomInt(100000, 999999));
}
