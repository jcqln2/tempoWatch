/** @see https://docs.tempo.xyz/protocol/rpc */
export const RPC_DOCS_URL = "https://docs.tempo.xyz/protocol/rpc";

export type NetworkId = "mainnet" | "testnet";

export interface NetworkConfig {
  id: NetworkId;
  label: string;
  rpcUrl: string;
  explorerUrl: string;
  chainId: number;
  /** `tempo_fundAddress` is only on faucet-enabled testnet endpoints */
  faucetEnabled: boolean;
}

export const NETWORKS: Record<NetworkId, NetworkConfig> = {
  mainnet: {
    id: "mainnet",
    label: "Mainnet",
    rpcUrl: "https://rpc.tempo.xyz",
    explorerUrl: "https://explore.mainnet.tempo.xyz",
    chainId: 4217,
    faucetEnabled: false,
  },
  testnet: {
    id: "testnet",
    label: "Moderato (Testnet)",
    rpcUrl: "https://rpc.moderato.tempo.xyz",
    explorerUrl: "https://explore.tempo.xyz",
    chainId: 42431,
    faucetEnabled: true,
  },
};

/** Public RPC method groups per https://docs.tempo.xyz/protocol/rpc */
export const RPC_METHOD_GROUPS = [
  {
    namespace: "eth_, net_, web3_, txpool_, trace_, debug_",
    description: "Standard Ethereum JSON-RPC",
    publicAvailability: "Public endpoints",
  },
  {
    namespace: "tempo_forkSchedule",
    description: "Fork schedule and active fork at chain head",
    publicAvailability: "All Tempo nodes",
  },
  {
    namespace: "tempo_fundAddress",
    description: "Mint test stablecoins (pathUSD, AlphaUSD, BetaUSD, ThetaUSD)",
    publicAvailability: "Moderato testnet only",
  },
  {
    namespace: "consensus_*",
    description: "Finalization, notarization, identity proofs",
    publicAvailability: "Validator nodes only",
  },
  {
    namespace: "admin_validatorKey",
    description: "Node validator public key",
    publicAvailability: "Self-hosted nodes with admin API",
  },
] as const;

export interface ForkEntry {
  name: string;
  activationTime: number;
  active: boolean;
  /** EIP-2124 fork hash; omitted for forks not yet active */
  forkId?: string;
}

export interface ForkSchedule {
  schedule: ForkEntry[];
  active: string;
}

export interface ConsensusContext {
  epoch: number;
  view: number;
  parentView: number;
  proposer: string;
}

export interface BlockSummary {
  number: number;
  hash: string;
  timestamp: number;
  gasUsed: bigint;
  gasLimit: bigint;
  baseFeePerGas: bigint | null;
  transactionCount: number;
  miner: string;
  consensus?: ConsensusContext;
}

export class RpcError extends Error {
  constructor(
    message: string,
    readonly code?: number,
  ) {
    super(message);
    this.name = "RpcError";
  }
}

let requestId = 0;

export async function rpcCall<T>(
  rpcUrl: string,
  method: string,
  params: unknown[] = [],
): Promise<T> {
  const response = await fetch(rpcUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: ++requestId,
      method,
      params,
    }),
  });

  if (!response.ok) {
    throw new RpcError(`HTTP ${response.status}: ${response.statusText}`);
  }

  const payload = (await response.json()) as {
    result?: T;
    error?: { message: string; code: number };
  };

  if (payload.error) {
    throw new RpcError(payload.error.message, payload.error.code);
  }

  return payload.result as T;
}

function parseHex(value: string | undefined | null): bigint {
  if (!value) return 0n;
  return BigInt(value);
}

function parseHexNumber(value: string | undefined | null): number {
  if (!value) return 0;
  return Number(BigInt(value));
}

export async function fetchChainSnapshot(rpcUrl: string) {
  const [blockHex, chainIdHex, clientVersion, forkSchedule, gasPriceHex] =
    await Promise.all([
      rpcCall<string>(rpcUrl, "eth_blockNumber"),
      rpcCall<string>(rpcUrl, "eth_chainId"),
      rpcCall<string>(rpcUrl, "web3_clientVersion"),
      rpcCall<ForkSchedule>(rpcUrl, "tempo_forkSchedule"),
      rpcCall<string>(rpcUrl, "eth_gasPrice").catch(() => null),
    ]);

  const block = await rpcCall<{
    number: string;
    hash: string;
    timestamp: string;
    gasUsed: string;
    gasLimit: string;
    baseFeePerGas?: string;
    transactions: string[];
    miner: string;
    consensusContext?: ConsensusContext;
  }>(rpcUrl, "eth_getBlockByNumber", [blockHex, false]);

  const summary: BlockSummary = {
    number: parseHexNumber(block.number),
    hash: block.hash,
    timestamp: parseHexNumber(block.timestamp),
    gasUsed: parseHex(block.gasUsed),
    gasLimit: parseHex(block.gasLimit),
    baseFeePerGas: block.baseFeePerGas ? parseHex(block.baseFeePerGas) : null,
    transactionCount: block.transactions.length,
    miner: block.miner,
    consensus: block.consensusContext,
  };

  return {
    blockNumber: parseHexNumber(blockHex),
    chainId: parseHexNumber(chainIdHex),
    clientVersion,
    forkSchedule,
    gasPrice: gasPriceHex ? parseHex(gasPriceHex) : null,
    latestBlock: summary,
  };
}

/** Mint test stablecoins via Moderato faucet — returns one tx hash per token */
export async function fundTestnetAddress(
  rpcUrl: string,
  address: string,
): Promise<string[]> {
  return rpcCall<string[]>(rpcUrl, "tempo_fundAddress", [address]);
}

export function isValidAddress(value: string): boolean {
  return /^0x[0-9a-fA-F]{40}$/.test(value.trim());
}

export type ChainSnapshot = Awaited<ReturnType<typeof fetchChainSnapshot>>;

export function formatGwei(wei: bigint): string {
  const gwei = Number(wei) / 1e9;
  if (gwei >= 100) return gwei.toFixed(0);
  if (gwei >= 1) return gwei.toFixed(2);
  return gwei.toFixed(4);
}

export function formatGas(used: bigint, limit: bigint): string {
  const pct = limit > 0n ? Number((used * 10000n) / limit) / 100 : 0;
  return `${pct.toFixed(1)}%`;
}

export function shortenHash(value: string, chars = 6): string {
  if (value.length <= chars * 2 + 2) return value;
  return `${value.slice(0, chars + 2)}…${value.slice(-chars)}`;
}

export function formatTimestamp(unixSeconds: number): string {
  return new Date(unixSeconds * 1000).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "medium",
  });
}

export function formatActivationTime(unixSeconds: number): string {
  if (unixSeconds === 0) return "Genesis";
  return new Date(unixSeconds * 1000).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}
