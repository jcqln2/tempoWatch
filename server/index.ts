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
  generateAuthCode,
  getSettings,
  getUser,
  getUserByEmail,
  getUserByStripeCustomer,
  isSubscribed,
  listAlerts,
  listWatchedAddresses,
  removeWatchedAddress,
  saveAuthCode,
  setUserEmail,
  settingsToJson,
  updateSettings,
  updateSubscription,
  verifyAuthCode,
} from "./db.js";
import { TOKEN_FILTER_OPTIONS } from "./filters.js";
import { startMonitor } from "./monitor.js";
import { buildDemoTransfer, notifyTransfer } from "./notify.js";
import { isValidAddress, NETWORKS, type NetworkId } from "./tempo.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT ?? 3002);
const CLIENT_URL = process.env.CLIENT_URL ?? "http://localhost:5173";
const SESSION_COOKIE = "tw_session";
const SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const SUBSCRIPTION_PRICE_USD = Number(process.env.SUBSCRIPTION_PRICE_USD ?? 20);

const stripeKey = process.env.STRIPE_SECRET_KEY;
const stripePriceId = process.env.STRIPE_PRICE_ID;
const stripe =
  stripeKey && !stripeKey.includes("...")
    ? new Stripe(stripeKey)
    : null;

const app = express();

/** Always respond — registered before other middleware */
app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    port: PORT,
    monitor: process.env.DISABLE_MONITOR !== "true",
  });
});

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

function setSession(res: express.Response, userId: string) {
  res.cookie(SESSION_COOKIE, userId, {
    httpOnly: true,
    sameSite: "lax",
    maxAge: SESSION_MAX_AGE_MS,
    secure: process.env.NODE_ENV === "production",
  });
}

function ensureUser(req: express.Request, res: express.Response): string | null {
  let userId = getSessionUserId(req);
  if (!userId) {
    userId = randomBytes(16).toString("hex");
    createUser(userId, null);
    setSession(res, userId);
  } else if (!getUser(userId)) {
    createUser(userId, null);
  }
  return userId;
}

function requireSubscription(
  req: express.Request,
  res: express.Response,
): { userId: string; user: NonNullable<ReturnType<typeof getUser>> } | null {
  const userId = ensureUser(req, res);
  if (!userId) return null;
  const user = getUser(userId)!;
  if (!isSubscribed(user)) {
    res.status(402).json({ error: "subscription_required" });
    return null;
  }
  return { userId, user };
}

function requireAuthAndSubscription(
  req: express.Request,
  res: express.Response,
): { userId: string; user: NonNullable<ReturnType<typeof getUser>> } | null {
  const auth = requireSubscription(req, res);
  if (!auth) return null;
  if (!auth.user.email) {
    res.status(401).json({ error: "login_required" });
    return null;
  }
  return auth;
}

function notifyContext(userId: string, user: NonNullable<ReturnType<typeof getUser>>, watchedAddress: string, network: NetworkId) {
  const settings = getSettings(userId)!;
  return {
    userId,
    watchedAddress,
    network,
    webhookUrl: settings.webhook_url,
    webhookSecret: user.webhook_secret,
    tokenFilter: settings.token_filter,
    minAmountUsd: settings.min_amount_usd,
    alertEmail: settings.alert_email,
    emailAlertsEnabled: settings.email_alerts_enabled === 1,
  };
}

app.get("/api/config", (_req, res) => {
  res.json({
    subscriptionPriceUsd: SUBSCRIPTION_PRICE_USD,
    tokenFilters: TOKEN_FILTER_OPTIONS,
    networks: Object.entries(NETWORKS).map(([id, n]) => ({
      id,
      label: n.label,
    })),
  });
});

app.get("/api/me", (req, res) => {
  const userId = ensureUser(req, res);
  const user = getUser(userId!)!;
  const settings = getSettings(userId!)!;
  res.json({
    subscribed: isSubscribed(user),
    email: user.email,
    loggedIn: Boolean(user.email),
    devBypass: process.env.DEV_BYPASS_PAYMENT === "true",
    webhookSecret: isSubscribed(user) ? user.webhook_secret : null,
    settings: settingsToJson(settings),
    stripeConfigured: Boolean(stripe && stripePriceId),
    subscriptionPriceUsd: SUBSCRIPTION_PRICE_USD,
  });
});

app.post("/api/auth/send-code", (req, res) => {
  const { email } = req.body as { email?: string };
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    res.status(400).json({ error: "invalid_email" });
    return;
  }
  const code = generateAuthCode();
  const expiresAt = Date.now() + 10 * 60 * 1000;
  saveAuthCode(email, code, expiresAt);
  console.log(`[auth] Login code for ${email}: ${code}`);
  res.json({
    ok: true,
    message: "Check your email for the code. (In dev, see the server terminal.)",
  });
});

app.post("/api/auth/verify", (req, res) => {
  const { email, code } = req.body as { email?: string; code?: string };
  if (!email || !code) {
    res.status(400).json({ error: "missing_fields" });
    return;
  }
  if (!verifyAuthCode(email, code)) {
    res.status(401).json({ error: "invalid_code" });
    return;
  }

  const normalized = email.toLowerCase();
  const existing = getUserByEmail(normalized);
  const currentId = ensureUser(req, res)!;

  if (existing && existing.id !== currentId) {
    setSession(res, existing.id);
    res.json({ ok: true, email: normalized });
    return;
  }

  try {
    setUserEmail(currentId, normalized);
    const settings = getSettings(currentId)!;
    if (!settings.alert_email) {
      updateSettings(currentId, { alertEmail: normalized });
    }
    res.json({ ok: true, email: normalized });
  } catch {
    res.status(409).json({ error: "email_in_use" });
  }
});

app.post("/api/auth/logout", (req, res) => {
  const newId = randomBytes(16).toString("hex");
  createUser(newId, null);
  setSession(res, newId);
  res.json({ ok: true });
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
      email: user.email ?? undefined,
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
  const auth = requireAuthAndSubscription(req, res);
  if (!auth) return;
  res.json({ addresses: listWatchedAddresses(auth.userId) });
});

app.post("/api/addresses", (req, res) => {
  const auth = requireAuthAndSubscription(req, res);
  if (!auth) return;

  const { address, label } = req.body as { address?: string; label?: string };
  const settings = getSettings(auth.userId)!;
  const network = (settings.network ?? "mainnet") as NetworkId;

  if (!address || !isValidAddress(address)) {
    res.status(400).json({ error: "invalid_address" });
    return;
  }
  if (listWatchedAddresses(auth.userId).length >= 25) {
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
  const auth = requireAuthAndSubscription(req, res);
  if (!auth) return;
  removeWatchedAddress(auth.userId, Number(req.params.id));
  res.json({ ok: true, addresses: listWatchedAddresses(auth.userId) });
});

app.patch("/api/settings", (req, res) => {
  const auth = requireAuthAndSubscription(req, res);
  if (!auth) return;

  const body = req.body as {
    webhookUrl?: string;
    network?: string;
    tokenFilter?: string;
    minAmountUsd?: number;
    alertEmail?: string;
    emailAlertsEnabled?: boolean;
  };

  if (body.network !== undefined && !NETWORKS[body.network as NetworkId]) {
    res.status(400).json({ error: "invalid_network" });
    return;
  }
  if (
    body.tokenFilter !== undefined &&
    !TOKEN_FILTER_OPTIONS.some((o) => o.value === body.tokenFilter)
  ) {
    res.status(400).json({ error: "invalid_token_filter" });
    return;
  }
  if (body.webhookUrl !== undefined && body.webhookUrl && !/^https?:\/\/.+/i.test(body.webhookUrl)) {
    res.status(400).json({ error: "invalid_webhook_url" });
    return;
  }
  if (body.alertEmail !== undefined && body.alertEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.alertEmail)) {
    res.status(400).json({ error: "invalid_email" });
    return;
  }

  updateSettings(auth.userId, {
    webhookUrl: body.webhookUrl,
    network: body.network,
    tokenFilter: body.tokenFilter,
    minAmountUsd: body.minAmountUsd,
    alertEmail: body.alertEmail,
    emailAlertsEnabled: body.emailAlertsEnabled,
  });

  res.json(settingsToJson(getSettings(auth.userId)!));
});

app.get("/api/alerts", (req, res) => {
  const auth = requireAuthAndSubscription(req, res);
  if (!auth) return;
  res.json({ alerts: listAlerts(auth.userId) });
});

app.post("/api/test-webhook", async (req, res) => {
  const auth = requireAuthAndSubscription(req, res);
  if (!auth) return;

  const settings = getSettings(auth.userId)!;
  const network = (settings.network ?? "mainnet") as NetworkId;
  const addresses = listWatchedAddresses(auth.userId);
  const watched =
    addresses.find((a) => a.network === network)?.address ??
    "0x2222222222222222222222222222222222222222";

  const transfer = buildDemoTransfer(watched, network);
  const result = await notifyTransfer(
    notifyContext(auth.userId, auth.user, watched, network),
    transfer,
    { isDemo: true, skipFilters: true },
  );

  res.json({
    ok: true,
    webhookDelivered: result.webhookDelivered,
    emailDelivered: result.emailDelivered,
    alerts: listAlerts(auth.userId),
  });
});

app.post("/api/demo/seed", async (req, res) => {
  const auth = requireAuthAndSubscription(req, res);
  if (!auth) return;

  const settings = getSettings(auth.userId)!;
  if (settings.demo_seeded === 1) {
    res.json({ ok: true, alerts: listAlerts(auth.userId), alreadySeeded: true });
    return;
  }

  const network = (settings.network ?? "mainnet") as NetworkId;
  const watched = "0x2222222222222222222222222222222222222222";
  const transfer = buildDemoTransfer(watched, network);

  await notifyTransfer(
    notifyContext(auth.userId, auth.user, watched, network),
    transfer,
    { isDemo: true, skipFilters: true },
  );

  updateSettings(auth.userId, { demoSeeded: true });
  res.json({ ok: true, alerts: listAlerts(auth.userId) });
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
  console.log(`[server] Health check: curl http://127.0.0.1:${PORT}/api/health`);
  if (process.env.DISABLE_MONITOR === "true") {
    console.log("[server] Monitor disabled (DISABLE_MONITOR=true)");
  } else {
    startMonitor();
  }
});

server.on("error", (err: NodeJS.ErrnoException) => {
  if (err.code === "EADDRINUSE") {
    console.error(
      `[server] Port ${PORT} is in use. Set PORT=3002 in .env and restart.`,
    );
  } else {
    console.error("[server] failed to start:", err.message);
  }
  process.exit(1);
});
