import {
  getChainCursor,
  insertAlert,
  listAllWatchedForMonitor,
  setChainCursor,
} from "./db.js";
import {
  getBlockNumber,
  getIncomingTransfers,
  parseTransferLog,
  type NetworkId,
} from "./tempo.js";
import { deliverWebhook, type TransferAlertPayload } from "./webhook.js";

const POLL_MS = 4_000;
const BLOCK_CHUNK = 50;
const START_LAG_BLOCKS = 3;

export function startMonitor() {
  console.log("[monitor] watching TIP-20 incoming transfers");
  void tick();
  setInterval(() => void tick(), POLL_MS);
}

async function tick() {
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
}

async function scanNetwork(
  network: NetworkId,
  watchers: ReturnType<typeof listAllWatchedForMonitor>,
) {
  const head = await getBlockNumber(network);
  const safeHead = head - START_LAG_BLOCKS;
  if (safeHead < 0) return;

  let fromBlock = getChainCursor(network)?.last_block;
  if (fromBlock == null) {
    fromBlock = Math.max(0, safeHead - BLOCK_CHUNK);
  } else {
    fromBlock = fromBlock + 1;
  }

  if (fromBlock > safeHead) return;

  const uniqueAddresses = [...new Set(watchers.map((w) => w.address.toLowerCase()))];

  for (let start = fromBlock; start <= safeHead; start += BLOCK_CHUNK + 1) {
    const end = Math.min(start + BLOCK_CHUNK, safeHead);

    for (const address of uniqueAddresses) {
      const addressWatchers = watchers.filter(
        (w) => w.address.toLowerCase() === address,
      );
      if (addressWatchers.length === 0) continue;

      const logs = await getIncomingTransfers(network, address, start, end);

      for (const log of logs) {
        const transfer = parseTransferLog(log);

        for (const watcher of addressWatchers) {
          const payload: TransferAlertPayload = {
            event: "payment.received",
            network,
            watchedAddress: address,
            token: {
              address: transfer.tokenAddress,
              symbol: transfer.tokenSymbol,
            },
            transfer: {
              from: transfer.from,
              to: transfer.to,
              amount: transfer.amount,
              amountFormatted: transfer.amountFormatted,
            },
            transaction: {
              hash: transfer.txHash,
              blockNumber: transfer.blockNumber,
            },
            receivedAt: new Date().toISOString(),
          };

          let delivered = false;
          if (watcher.webhook_url) {
            delivered = await deliverWebhook(
              watcher.webhook_url,
              watcher.webhook_secret,
              payload,
            );
          }

          insertAlert({
            userId: watcher.user_id,
            watchedAddress: address,
            network,
            tokenAddress: transfer.tokenAddress,
            tokenSymbol: transfer.tokenSymbol,
            fromAddress: transfer.from,
            toAddress: transfer.to,
            amount: transfer.amount,
            amountFormatted: transfer.amountFormatted,
            txHash: transfer.txHash,
            blockNumber: transfer.blockNumber,
            logIndex: transfer.logIndex,
            webhookDelivered: delivered,
          });
        }
      }
    }

    setChainCursor(network, end);
  }
}
