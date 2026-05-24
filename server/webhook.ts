import { createHmac } from "node:crypto";

export interface TransferAlertPayload {
  event: "payment.received";
  network: string;
  watchedAddress: string;
  token: { address: string; symbol: string };
  transfer: {
    from: string;
    to: string;
    amount: string;
    amountFormatted: string;
  };
  transaction: { hash: string; blockNumber: number };
  receivedAt: string;
}

export async function deliverWebhook(
  url: string,
  secret: string,
  payload: TransferAlertPayload,
): Promise<boolean> {
  const body = JSON.stringify(payload);
  const signature = createHmac("sha256", secret).update(body).digest("hex");

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-TempoWatch-Signature": `sha256=${signature}`,
        "User-Agent": "TempoWatch/1.0",
      },
      body,
      signal: AbortSignal.timeout(10_000),
    });
    return res.ok;
  } catch {
    return false;
  }
}
