import type { TransferAlertPayload } from "./webhook.js";

export async function sendAlertEmail(
  to: string,
  payload: TransferAlertPayload,
  isDemo: boolean,
): Promise<boolean> {
  const subject = isDemo
    ? `[Tempo Watch demo] Payment received: ${payload.transfer.amountFormatted} ${payload.token.symbol}`
    : `[Tempo Watch] Payment received: ${payload.transfer.amountFormatted} ${payload.token.symbol}`;

  const text = [
    isDemo ? "This is a demo alert from Tempo Watch." : "Incoming transfer detected on Tempo.",
    "",
    `Amount: ${payload.transfer.amountFormatted} ${payload.token.symbol}`,
    `To: ${payload.watchedAddress}`,
    `From: ${payload.transfer.from}`,
    `Network: ${payload.network}`,
    `Tx: ${payload.transaction.hash}`,
    `Block: ${payload.transaction.blockNumber}`,
  ].join("\n");

  const host = process.env.SMTP_HOST;
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  const from = process.env.SMTP_FROM ?? "alerts@tempowatch.local";

  if (!host || !user || !pass) {
    console.log(`[email] (dev) Would send to ${to}:\n${subject}\n${text}`);
    return true;
  }

  try {
    const nodemailer = await import("nodemailer");
    const transport = nodemailer.createTransport({
      host,
      port: Number(process.env.SMTP_PORT ?? 587),
      secure: process.env.SMTP_SECURE === "true",
      auth: { user, pass },
    });
    await transport.sendMail({ from, to, subject, text });
    return true;
  } catch (err) {
    console.error("[email] send failed:", err);
    return false;
  }
}
