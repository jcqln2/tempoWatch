import "dotenv/config";
import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Stripe from "stripe";
import {
  addWatchedAddress,
  createUser,
  getSettings,
  getUser,
  isSubscribed,
  listAlerts,
  listWatchedAddresses,
  removeWatchedAddress,
  updateSettings,
  updateSubscription,
  getUserByStripeCustomer,
} from "./db.js";
import { startMonitor } from "./monitor.js";
import { isValidAddress, NETWORKS, type NetworkId } from "./tempo.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT ?? 3002);
const CLIENT_URL = process.env.CLIENT_URL ?? "http://localhost:5173";
const SESSION_COOKIE = "tw_session";
const SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

const stripeKey = process.env.STRIPE_SECRET_KEY;
const stripePriceId = process.env.STRIPE_PRICE_ID;
const stripe =
  stripeKey && !stripeKey.includes("...")
    ? new Stripe(stripeKey)
    : null;

const app = express();

app.use(
  cors({
    origin(origin, callback) {
      if (
        !origin ||
        /^http:\/\/127\.0\.0\.1:\d+$/.test(origin) ||
        /^http:\/\/localhost:\d+$/.test(origin)
      ) {
        callback(null, true);
        return;
      }
      if (origin === CLIENT_URL) {
        callback(null, true);
        return;
      }
      callback(null, false);
    },
    credentials: true,
  }),
);
app.use(cookieParser());

app.post(
  "/api/stripe/webhook",
  express.raw({ type: "application/json" }),
  async (req, res) => {
    if (!stripe || !process.env.STRIPE_WEBHOOK_SECRET) {
      res.status(503).send("Stripe not configured");
      return;
    }

    const sig = req.headers["stripe-signature"];
    if (!sig || typeof sig !== "string") {
      res.status(400).send("Missing signature");
      return;
    }

    let event: Stripe.Event;
    try {
      event = stripe.webhooks.constructEvent(
        req.body,
        sig,
        process.env.STRIPE_WEBHOOK_SECRET,
      );
    } catch (err) {
      console.error("[stripe] webhook verify failed", err);
      res.status(400).send("Invalid signature");
      return;
    }

    try {
      await handleStripeEvent(event);
      res.json({ received: true });
    } catch (err) {
      console.error("[stripe] handler error", err);
      res.status(500).send("Handler error");
    }
  },
);

app.use(express.json());

function getSessionUserId(req: express.Request): string | null {
  const raw = req.cookies[SESSION_COOKIE];
  return typeof raw === "string" && raw.length > 0 ? raw : null;
}

function ensureUser(req: express.Request, res: express.Response): string | null {
  let userId = getSessionUserId(req);
  if (!userId) {
    userId = randomBytes(16).toString("hex");
    createUser(userId, null);
    res.cookie(SESSION_COOKIE, userId, {
      httpOnly: true,
      sameSite: "lax",
      maxAge: SESSION_MAX_AGE_MS,
      secure: process.env.NODE_ENV === "production",
    });
  } else if (!getUser(userId)) {
    createUser(userId, null);
  }
  return userId;
}

function requireSubscription(
  req: express.Request,
  res: express.Response,
): { userId: string } | null {
  const userId = ensureUser(req, res);
  if (!userId) return null;
  const user = getUser(userId)!;
  if (!isSubscribed(user)) {
    res.status(402).json({ error: "subscription_required" });
    return null;
  }
  return { userId };
}

app.get("/api/health", (_req, res) => {
  res.json({ ok: true });
});

app.get("/api/me", (req, res) => {
  const userId = ensureUser(req, res);
  const user = getUser(userId!)!;
  const settings = getSettings(userId!)!;
  res.json({
    subscribed: isSubscribed(user),
    email: user.email,
    devBypass: process.env.DEV_BYPASS_PAYMENT === "true",
    webhookSecret: isSubscribed(user) ? user.webhook_secret : null,
    settings: {
      webhookUrl: settings.webhook_url,
      network: settings.network,
    },
    stripeConfigured: Boolean(stripe && stripePriceId),
  });
});

app.post("/api/checkout", async (req, res) => {
  const userId = ensureUser(req, res);
  const user = getUser(userId!)!;

  if (!stripe || !stripePriceId) {
    res.status(503).json({
      error: "stripe_not_configured",
      message: "Set STRIPE_SECRET_KEY and STRIPE_PRICE_ID",
    });
    return;
  }

  if (isSubscribed(user)) {
    res.status(400).json({ error: "already_subscribed" });
    return;
  }

  let customerId = user.stripe_customer_id;
  if (!customerId) {
    const customer = await stripe.customers.create({
      metadata: { userId },
    });
    customerId = customer.id;
    updateSubscription(userId!, {
      stripeCustomerId: customerId,
      status: user.subscription_status,
    });
  }

  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer: customerId,
    line_items: [{ price: stripePriceId, quantity: 1 }],
    success_url: `${CLIENT_URL}?subscribed=1`,
    cancel_url: `${CLIENT_URL}?canceled=1`,
    metadata: { userId },
  });

  res.json({ url: session.url });
});

app.get("/api/addresses", (req, res) => {
  const auth = requireSubscription(req, res);
  if (!auth) return;
  res.json({ addresses: listWatchedAddresses(auth.userId) });
});

app.post("/api/addresses", (req, res) => {
  const auth = requireSubscription(req, res);
  if (!auth) return;

  const { address, label } = req.body as { address?: string; label?: string };
  const settings = getSettings(auth.userId)!;
  const network = (settings.network ?? "mainnet") as NetworkId;

  if (!address || !isValidAddress(address)) {
    res.status(400).json({ error: "invalid_address" });
    return;
  }

  const existing = listWatchedAddresses(auth.userId);
  if (existing.length >= 25) {
    res.status(400).json({ error: "limit_reached", max: 25 });
    return;
  }

  try {
    addWatchedAddress(auth.userId, address, network, label?.trim() || null);
    res.json({ ok: true, addresses: listWatchedAddresses(auth.userId) });
  } catch {
    res.status(409).json({ error: "duplicate_address" });
  }
});

app.delete("/api/addresses/:id", (req, res) => {
  const auth = requireSubscription(req, res);
  if (!auth) return;
  const id = Number(req.params.id);
  removeWatchedAddress(auth.userId, id);
  res.json({ ok: true, addresses: listWatchedAddresses(auth.userId) });
});

app.patch("/api/settings", (req, res) => {
  const auth = requireSubscription(req, res);
  if (!auth) return;

  const { webhookUrl, network } = req.body as {
    webhookUrl?: string;
    network?: string;
  };

  if (network !== undefined) {
    if (!NETWORKS[network as NetworkId]) {
      res.status(400).json({ error: "invalid_network" });
      return;
    }
    updateSettings(auth.userId, { network });
  }

  if (webhookUrl !== undefined) {
    if (webhookUrl && !/^https?:\/\/.+/i.test(webhookUrl)) {
      res.status(400).json({ error: "invalid_webhook_url" });
      return;
    }
    updateSettings(auth.userId, { webhookUrl: webhookUrl || null });
  }

  const settings = getSettings(auth.userId)!;
  res.json({
    webhookUrl: settings.webhook_url,
    network: settings.network,
  });
});

app.get("/api/alerts", (req, res) => {
  const auth = requireSubscription(req, res);
  if (!auth) return;
  res.json({ alerts: listAlerts(auth.userId) });
});

async function handleStripeEvent(event: Stripe.Event) {
  switch (event.type) {
    case "checkout.session.completed": {
      const session = event.data.object as Stripe.Checkout.Session;
      const userId = session.metadata?.userId;
      if (!userId) return;
      updateSubscription(userId, {
        stripeCustomerId:
          typeof session.customer === "string" ? session.customer : undefined,
        stripeSubscriptionId:
          typeof session.subscription === "string"
            ? session.subscription
            : undefined,
        status: "active",
        email: session.customer_details?.email ?? undefined,
      });
      break;
    }
    case "customer.subscription.updated":
    case "customer.subscription.deleted": {
      const sub = event.data.object as Stripe.Subscription;
      const customerId =
        typeof sub.customer === "string" ? sub.customer : sub.customer.id;
      const user = getUserByStripeCustomer(customerId);
      if (!user) return;
      const status =
        sub.status === "active" || sub.status === "trialing"
          ? "active"
          : "inactive";
      updateSubscription(user.id, {
        stripeSubscriptionId: sub.id,
        status,
      });
      break;
    }
  }
}

const distPath = path.join(__dirname, "../dist");
if (existsSync(distPath)) {
  app.use(express.static(distPath));
  app.get(/^(?!\/api).*/, (_req, res) => {
    res.sendFile(path.join(distPath, "index.html"));
  });
}

const server = app.listen(PORT, "127.0.0.1", () => {
  console.log(`[server] http://127.0.0.1:${PORT}`);
  startMonitor();
});

server.on("error", (err: NodeJS.ErrnoException) => {
  if (err.code === "EADDRINUSE") {
    console.error(
      `[server] Port ${PORT} is already in use (often Next.js on 3001). Set PORT=3002 in .env and restart.`,
    );
  } else {
    console.error("[server] failed to start:", err.message);
  }
  process.exit(1);
});
