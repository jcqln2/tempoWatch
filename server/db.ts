import Database from "better-sqlite3";
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

const DB_PATH = process.env.DATABASE_PATH ?? "./data/tempowatch.db";

mkdirSync(dirname(DB_PATH), { recursive: true });

export const db = new Database(DB_PATH);

db.pragma("journal_mode = WAL");

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT,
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
    network TEXT NOT NULL DEFAULT 'mainnet'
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
    created_at INTEGER NOT NULL,
    UNIQUE(tx_hash, log_index, user_id)
  );

  CREATE TABLE IF NOT EXISTS chain_cursor (
    network TEXT PRIMARY KEY,
    last_block INTEGER NOT NULL
  );
`);

export function createUser(id: string, email: string | null) {
  const webhookSecret = randomBytes(24).toString("hex");
  const now = Date.now();
  db.prepare(
    `INSERT INTO users (id, email, subscription_status, webhook_secret, created_at)
     VALUES (?, ?, 'inactive', ?, ?)`,
  ).run(id, email, webhookSecret, now);
  db.prepare(
    `INSERT INTO settings (user_id, network) VALUES (?, 'mainnet')`,
  ).run(id);
  return webhookSecret;
}

export function getUser(id: string) {
  return db
    .prepare(`SELECT * FROM users WHERE id = ?`)
    .get(id) as UserRow | undefined;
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
    data.email ?? null,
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

export interface WatchedAddressRow {
  id: number;
  user_id: string;
  address: string;
  network: string;
  label: string | null;
  created_at: number;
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

export function getSettings(userId: string) {
  return db.prepare(`SELECT * FROM settings WHERE user_id = ?`).get(userId) as
    | { user_id: string; webhook_url: string | null; network: string }
    | undefined;
}

export function updateSettings(
  userId: string,
  data: { webhookUrl?: string | null; network?: string },
) {
  if (data.webhookUrl !== undefined) {
    db.prepare(`UPDATE settings SET webhook_url = ? WHERE user_id = ?`).run(
      data.webhookUrl,
      userId,
    );
  }
  if (data.network !== undefined) {
    db.prepare(`UPDATE settings SET network = ? WHERE user_id = ?`).run(
      data.network,
      userId,
    );
  }
}

export function listAlerts(userId: string, limit = 50) {
  return db
    .prepare(
      `SELECT * FROM alerts WHERE user_id = ? ORDER BY created_at DESC LIMIT ?`,
    )
    .all(userId, limit) as AlertRow[];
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
}) {
  try {
    db.prepare(
      `INSERT INTO alerts (
        user_id, watched_address, network, token_address, token_symbol,
        from_address, to_address, amount, amount_formatted, tx_hash,
        block_number, log_index, webhook_delivered, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
      Date.now(),
    );
    return true;
  } catch {
    return false; // duplicate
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

/** All watched addresses grouped for the monitor worker */
export function listAllWatchedForMonitor() {
  return db
    .prepare(
      `SELECT wa.*, s.webhook_url, u.webhook_secret, u.subscription_status
       FROM watched_addresses wa
       JOIN users u ON u.id = wa.user_id
       JOIN settings s ON s.user_id = wa.user_id
       WHERE u.subscription_status = 'active'
          OR ? = 'true'`,
    )
    .all(process.env.DEV_BYPASS_PAYMENT === "true" ? "true" : "false") as Array<
    WatchedAddressRow & {
      webhook_url: string | null;
      webhook_secret: string;
      subscription_status: string;
    }
  >;
}
