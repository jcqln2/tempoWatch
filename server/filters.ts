import { TIP20_TOKENS } from "./tempo.js";

export const TOKEN_FILTER_OPTIONS = [
  { value: "all", label: "All TIP-20 tokens" },
  { value: "stablecoins", label: "Stablecoins only (pathUSD, AlphaUSD, BetaUSD, ThetaUSD)" },
  { value: "pathUSD", label: "pathUSD (USD settlement)" },
  { value: "AlphaUSD", label: "AlphaUSD" },
  { value: "BetaUSD", label: "BetaUSD" },
  { value: "ThetaUSD", label: "ThetaUSD" },
] as const;

export type TokenFilter = (typeof TOKEN_FILTER_OPTIONS)[number]["value"];

const STABLECOIN_SYMBOLS = new Set(["pathUSD", "AlphaUSD", "BetaUSD", "ThetaUSD"]);

export function passesTokenFilter(
  tokenAddress: string,
  tokenSymbol: string,
  filter: string,
): boolean {
  if (!filter || filter === "all") return true;
  if (filter === "stablecoins") {
    return STABLECOIN_SYMBOLS.has(tokenSymbol);
  }
  const addr = tokenAddress.toLowerCase();
  for (const [address, symbol] of Object.entries(TIP20_TOKENS)) {
    if (symbol === filter && address === addr) return true;
  }
  return tokenSymbol === filter;
}

export function passesAmountThreshold(
  amountFormatted: string,
  minAmountUsd: number,
): boolean {
  if (!minAmountUsd || minAmountUsd <= 0) return true;
  const amount = parseFloat(amountFormatted);
  return !Number.isNaN(amount) && amount >= minAmountUsd;
}
