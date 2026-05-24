# Tempo Watch

**Token transfer alerts for payment processors** on [Tempo](https://tempo.xyz). Watch merchant deposit addresses and receive signed webhooks when TIP-20 stablecoins arrive.

**$5/month** via Stripe.

Not a block explorer—only payment notifications.

## What it does

1. You add Tempo addresses your business receives payments on.
2. A background worker polls [Tempo public RPC](https://docs.tempo.xyz/protocol/rpc) for incoming `Transfer` events.
3. Each payment triggers a webhook to your endpoint (`payment.received` payload, HMAC-signed).

## Quick start

```bash
cp .env.example .env
# For local dev without Stripe:
# DEV_BYPASS_PAYMENT=true

npm install
npm run dev
```

- App: http://localhost:5173  
- API: http://localhost:3001  

## Stripe setup ($5/month)

1. Create a [Stripe](https://stripe.com) product with a **$5/month** recurring price.
2. Copy the Price ID to `STRIPE_PRICE_ID`.
3. Set `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`.
4. Forward webhooks to `http://localhost:3001/api/stripe/webhook` (use Stripe CLI in dev):

```bash
stripe listen --forward-to localhost:3001/api/stripe/webhook
```

## Webhook payload

```json
{
  "event": "payment.received",
  "network": "mainnet",
  "watchedAddress": "0x…",
  "token": { "address": "0x20c0…", "symbol": "pathUSD" },
  "transfer": {
    "from": "0x…",
    "to": "0x…",
    "amount": "1000000",
    "amountFormatted": "1.000000"
  },
  "transaction": { "hash": "0x…", "blockNumber": 12345 },
  "receivedAt": "2026-05-23T12:00:00.000Z"
}
```

Verify with header `X-TempoWatch-Signature: sha256=<hmac>` using your account webhook secret (shown in API after subscribe—extend UI as needed; secret is stored server-side per user).

## Production

```bash
npm run build
NODE_ENV=production npm start
```

Serves the built UI and API on `PORT` (default 3001).
