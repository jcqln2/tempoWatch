import {
  getChainCursor,
  listAllWatchedForMonitor,
  setChainCursor,
} from "./db.js";
import { notifyTransfer } from "./notify.js";
import {
  getBlockNumber,
  getIncomingTransfers,
  parseTransferLog,
  type NetworkId,
} from "./tempo.js";

const POLL_MS = 4_000;
const MAX_BLOCKS_PER_TICK = 4;
const START_LAG_BLOCKS = 3;
const MAX_LOGS_PER_TICK = 80;
const MONITOR_START_DELAY_MS = 2_500;

let ticking = false;

export function startMonitor() {
  console.log("[monitor] watching TIP-20 incoming transfers");
  setTimeout(() => {
    void tick();
    setInterval(() => void tick(), POLL_MS);
  }, MONITOR_START_DELAY_MS);
}

async function tick() {
  if (ticking) return;
  ticking = true;
  await new Promise<void>((resolve) => setImmediate(resolve));
  try {
    const rows = listAllWatchedForMonitor();
    if (rows.length === 0) return;

    const byNetwork = new Map<NetworkId, typeof rows>();
    for (const row of rows) {
      const network = row.network as NetworkId;
      if (!byNetwork.has(network)) byNetwork.set(network, []);
      byNetwork.get(network)!.push(row);
    }

    for (const [network, watchers] of byNetwork) {
      try {
        await scanNetwork(network, watchers);
      } catch (err) {
        console.error(`[monitor] ${network} error:`, err);
      }
    }
  } finally {
    ticking = false;
  }
}

async function scanNetwork(network: NetworkId, watchers: ReturnType<typeof listAllWatchedForMonitor>) {
  const head = await getBlockNumber(network);
  const safeHead = head - START_LAG_BLOCKS;
  if (safeHead < 0) return;

  let fromBlock = getChainCursor(network)?.last_block;
  if (fromBlock == null) {
    fromBlock = safeHead;
    setChainCursor(network, safeHead);
    return;
  }
  fromBlock = fromBlock + 1;
  if (fromBlock > safeHead) return;

  const end = Math.min(fromBlock + MAX_BLOCKS_PER_TICK - 1, safeHead);
  const uniqueAddresses = [...new Set(watchers.map((w) => w.address.toLowerCase()))];
  let processedLogs = 0;

  for (const address of uniqueAddresses) {
    if (processedLogs >= MAX_LOGS_PER_TICK) break;

    const addressWatchers = watchers.filter((w) => w.address.toLowerCase() === address);
    if (addressWatchers.length === 0) continue;

    const logs = await getIncomingTransfers(network, address, fromBlock, end);

    for (const log of logs) {
      if (processedLogs >= MAX_LOGS_PER_TICK) break;
      processedLogs++;

      const transfer = parseTransferLog(log);

      for (const watcher of addressWatchers) {
        await notifyTransfer(
          {
            userId: watcher.user_id,
            watchedAddress: address,
            network,
            webhookUrl: watcher.webhook_url,
            webhookSecret: watcher.webhook_secret,
            tokenFilter: watcher.token_filter,
            minAmountUsd: watcher.min_amount_usd,
            alertEmail: watcher.alert_email,
            emailAlertsEnabled: watcher.email_alerts_enabled === 1,
          },
          transfer,
        );
      }
    }
  }

  setChainCursor(network, end);
}
