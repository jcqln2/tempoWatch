/** Tempo RPC + TIP-20 transfer monitoring */

export type NetworkId = "mainnet" | "testnet";

export const NETWORKS: Record<
  NetworkId,
  { rpcUrl: string; chainId: number; label: string }
> = {
  mainnet: {
    rpcUrl: "https://rpc.tempo.xyz",
    chainId: 4217,
    label: "Mainnet",
  },
  testnet: {
    rpcUrl: "https://rpc.moderato.tempo.xyz",
    chainId: 42431,
    label: "Moderato (Testnet)",
  },
};

/** Predeployed TIP-20 stablecoins (same on mainnet & testnet) */
const TIP20_RAW: Record<string, string> = {
  "0x20c0000000000000000000000000000000000000": "pathUSD",
  "0x20c0000000000000000000000000000000000001": "AlphaUSD",
  "0x20c0000000000000000000000000000000000002": "BetaUSD",
  "0x20c0000000000000000000000000000000000003": "ThetaUSD",
};

export const TIP20_TOKENS = Object.fromEntries(
  Object.entries(TIP20_RAW).map(([k, v]) => [k.toLowerCase(), v]),
);

export const TRANSFER_TOPIC =
  "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";

const TIP20_DECIMALS = 6;

let requestId = 0;

async function rpcCall<T>(
  rpcUrl: string,
  method: string,
  params: unknown[],
): Promise<T> {
  const res = await fetch(rpcUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: ++requestId,
      method,
      params,
    }),
  });
  const body = (await res.json()) as {
    result?: T;
    error?: { message: string };
  };
  if (body.error) throw new Error(body.error.message);
  return body.result as T;
}

export async function getBlockNumber(network: NetworkId): Promise<number> {
  const hex = await rpcCall<string>(NETWORKS[network].rpcUrl, "eth_blockNumber", []);
  return Number(BigInt(hex));
}

export interface RawLog {
  address: string;
  topics: string[];
  data: string;
  transactionHash: string;
  blockNumber: string;
  logIndex: string;
}

export function addressToTopic(address: string): string {
  return `0x${address.slice(2).toLowerCase().padStart(64, "0")}`;
}

export function topicToAddress(topic: string): string {
  return `0x${topic.slice(-40)}`;
}

export async function getIncomingTransfers(
  network: NetworkId,
  watchedAddress: string,
  fromBlock: number,
  toBlock: number,
): Promise<RawLog[]> {
  const rpcUrl = NETWORKS[network].rpcUrl;
  const toTopic = addressToTopic(watchedAddress);

  return rpcCall<RawLog[]>(rpcUrl, "eth_getLogs", [
    {
      fromBlock: `0x${fromBlock.toString(16)}`,
      toBlock: `0x${toBlock.toString(16)}`,
      topics: [TRANSFER_TOPIC, null, toTopic],
    },
  ]);
}

export function parseTransferLog(log: RawLog) {
  const from = topicToAddress(log.topics[1]);
  const to = topicToAddress(log.topics[2]);
  const amount = BigInt(log.data);
  const tokenAddress = log.address.toLowerCase();
  const symbol = TIP20_TOKENS[tokenAddress] ?? "TIP-20";

  return {
    from,
    to,
    amount: amount.toString(),
    amountFormatted: formatTokenAmount(amount),
    tokenAddress: log.address,
    tokenSymbol: symbol,
    txHash: log.transactionHash,
    blockNumber: Number(BigInt(log.blockNumber)),
    logIndex: Number(BigInt(log.logIndex)),
  };
}

function formatTokenAmount(raw: bigint): string {
  const whole = raw / 1_000_000n;
  const frac = (raw % 1_000_000n).toString().padStart(TIP20_DECIMALS, "0");
  return `${whole}.${frac}`;
}

export function isValidAddress(value: string): boolean {
  return /^0x[0-9a-fA-F]{40}$/.test(value.trim());
}
