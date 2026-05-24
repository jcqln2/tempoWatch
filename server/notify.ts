import { insertAlert } from "./db.js";
import { passesAmountThreshold, passesTokenFilter } from "./filters.js";
import { sendAlertEmail } from "./email.js";
import { deliverWebhook, type TransferAlertPayload } from "./webhook.js";
import type { NetworkId } from "./tempo.js";

export interface NotifyContext {
  userId: string;
  watchedAddress: string;
  network: NetworkId;
  webhookUrl: string | null;
  webhookSecret: string;
  tokenFilter: string;
  minAmountUsd: number;
  alertEmail: string | null;
  emailAlertsEnabled: boolean;
}

export interface TransferData {
  from: string;
  to: string;
  amount: string;
  amountFormatted: string;
  tokenAddress: string;
  tokenSymbol: string;
  txHash: string;
  blockNumber: number;
  logIndex: number;
}

export async function notifyTransfer(
  ctx: NotifyContext,
  transfer: TransferData,
  options: { isDemo?: boolean; skipFilters?: boolean } = {},
) {
  const isDemo = options.isDemo ?? false;

  if (
    !options.skipFilters &&
    !passesTokenFilter(
      transfer.tokenAddress,
      transfer.tokenSymbol,
      ctx.tokenFilter,
    )
  ) {
    return { skipped: true, reason: "token_filter" as const };
  }

  if (
    !options.skipFilters &&
    !passesAmountThreshold(transfer.amountFormatted, ctx.minAmountUsd)
  ) {
    return { skipped: true, reason: "amount_threshold" as const };
  }

  const payload: TransferAlertPayload = {
    event: isDemo ? "payment.received.demo" : "payment.received",
    network: ctx.network,
    watchedAddress: ctx.watchedAddress.toLowerCase(),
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

  let webhookDelivered = false;
  if (ctx.webhookUrl) {
    webhookDelivered = await deliverWebhook(
      ctx.webhookUrl,
      ctx.webhookSecret,
      payload,
    );
  }

  let emailDelivered = false;
  if (ctx.emailAlertsEnabled && ctx.alertEmail) {
    emailDelivered = await sendAlertEmail(ctx.alertEmail, payload, isDemo);
  }

  const inserted = insertAlert({
    userId: ctx.userId,
    watchedAddress: ctx.watchedAddress,
    network: ctx.network,
    tokenAddress: transfer.tokenAddress,
    tokenSymbol: transfer.tokenSymbol,
    fromAddress: transfer.from,
    toAddress: transfer.to,
    amount: transfer.amount,
    amountFormatted: transfer.amountFormatted,
    txHash: transfer.txHash,
    blockNumber: transfer.blockNumber,
    logIndex: transfer.logIndex,
    webhookDelivered,
    emailDelivered,
    isDemo,
  });

  return {
    skipped: false,
    payload,
    webhookDelivered,
    emailDelivered,
    inserted,
  };
}

export function buildDemoTransfer(
  watchedAddress: string,
  network: NetworkId,
): TransferData {
  return {
    from: "0x1111111111111111111111111111111111111111",
    to: watchedAddress,
    amount: "250000000",
    amountFormatted: "250.000000",
    tokenAddress: "0x20c0000000000000000000000000000000000000",
    tokenSymbol: "pathUSD",
    txHash: `0xdemo${Date.now().toString(16)}${"0".repeat(48)}`.slice(0, 66),
    blockNumber: 1_000_000,
    logIndex: 0,
  };
}
