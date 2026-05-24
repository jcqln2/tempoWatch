import { useCallback, useEffect, useState } from "react";
import {
  addAddress,
  getAddresses,
  getAlerts,
  getMe,
  removeAddress,
  startCheckout,
  updateSettings,
  type Alert,
  type MeResponse,
  type WatchedAddress,
} from "./api";
import "./App.css";

function shorten(addr: string) {
  return `${addr.slice(0, 8)}…${addr.slice(-6)}`;
}

export default function App() {
  const [me, setMe] = useState<MeResponse | null>(null);
  const [addresses, setAddresses] = useState<WatchedAddress[]>([]);
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [loading, setLoading] = useState(true);
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [newAddress, setNewAddress] = useState("");
  const [newLabel, setNewLabel] = useState("");
  const [webhookUrl, setWebhookUrl] = useState("");
  const [network, setNetwork] = useState("mainnet");
  const [error, setError] = useState<string | null>(null);
  const [savingWebhook, setSavingWebhook] = useState(false);
  const [webhookSecret, setWebhookSecret] = useState<string | null>(null);

  const subscribed = me?.subscribed ?? false;

  const refresh = useCallback(async () => {
    try {
      const profile = await getMe();
      setMe(profile);
      setWebhookUrl(profile.settings.webhookUrl ?? "");
      setNetwork(profile.settings.network);
      setWebhookSecret(profile.webhookSecret);
      setError(null);
      setLoading(false);

      if (profile.subscribed) {
        const [{ addresses: addrs }, { alerts: list }] = await Promise.all([
          getAddresses(),
          getAlerts(),
        ]);
        setAddresses(addrs);
        setAlerts(list);
      }
    } catch (err) {
      setLoading(false);
      setError(
        err instanceof Error
          ? err.message
          : "Could not reach the server. Run npm run dev.",
      );
    }
  }, []);

  useEffect(() => {
    void refresh();
    const id = setInterval(() => {
      if (subscribed) void refresh();
    }, 8_000);
    return () => clearInterval(id);
  }, [refresh, subscribed]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("subscribed") === "1") {
      window.history.replaceState({}, "", "/");
      void refresh();
    }
  }, [refresh]);

  async function handleSubscribe() {
    setCheckoutLoading(true);
    setError(null);
    try {
      const { url } = await startCheckout();
      window.location.href = url;
    } catch (err) {
      const e = err as { data?: { message?: string }; message?: string };
      setError(e.data?.message ?? e.message ?? "Checkout failed");
    } finally {
      setCheckoutLoading(false);
    }
  }

  async function handleAddAddress(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const { addresses: addrs } = await addAddress(newAddress, newLabel);
      setAddresses(addrs);
      setNewAddress("");
      setNewLabel("");
    } catch (err) {
      const e = err as { data?: { error?: string } };
      setError(
        e.data?.error === "duplicate_address"
          ? "That address is already on your list."
          : e.data?.error === "invalid_address"
            ? "Enter a valid 0x address."
            : "Could not add address.",
      );
    }
  }

  async function handleSaveWebhook(e: React.FormEvent) {
    e.preventDefault();
    setSavingWebhook(true);
    try {
      await updateSettings({ webhookUrl, network });
    } catch {
      setError("Could not save settings.");
    } finally {
      setSavingWebhook(false);
    }
  }

  if (loading) {
    return (
      <div className="app loading-screen">
        <p>Loading…</p>
      </div>
    );
  }

  return (
    <div className="app">
      <header className="topbar">
        <div className="logo">Tempo Watch</div>
        <span className="badge">Payment alerts</span>
      </header>

      {!subscribed ? (
        <main className="landing">
          <h1>Token transfer alerts for payment processors</h1>
          <p className="lead">
            Watch merchant addresses on Tempo and get instant webhooks when
            TIP-20 stablecoins arrive—built for reconciliation, not block
            exploration.
          </p>

          <ul className="features">
            <li>Monitor up to 25 deposit addresses</li>
            <li>Webhook on every incoming pathUSD, AlphaUSD, BetaUSD, or ThetaUSD transfer</li>
            <li>~4s detection via Tempo public RPC</li>
            <li>Signed payloads for your payment stack</li>
          </ul>

          <div className="pricing">
            <span className="price">$5</span>
            <span className="per">/ month</span>
          </div>

          {me && !me.stripeConfigured && !me.devBypass ? (
            <p className="warn">
              Stripe is not configured. Set <code>STRIPE_SECRET_KEY</code> and{" "}
              <code>STRIPE_PRICE_ID</code> in <code>.env</code>, or use{" "}
              <code>DEV_BYPASS_PAYMENT=true</code> locally.
            </p>
          ) : null}

          <button
            type="button"
            className="primary"
            disabled={checkoutLoading || (!me?.stripeConfigured && !me?.devBypass)}
            onClick={() => void handleSubscribe()}
          >
            {checkoutLoading ? "Redirecting…" : "Subscribe for $5/month"}
          </button>

          {error ? <p className="error">{error}</p> : null}
        </main>
      ) : (
        <main className="dashboard">
          <section className="card">
            <h2>Webhook</h2>
            <p className="hint">
              We POST a signed JSON payload on each incoming transfer to your
              addresses.
            </p>
            <form onSubmit={(e) => void handleSaveWebhook(e)}>
              <label>
                Network
                <select
                  value={network}
                  onChange={(e) => {
                    const v = e.target.value;
                    setNetwork(v);
                    void updateSettings({ network: v });
                  }}
                >
                  <option value="mainnet">Mainnet</option>
                  <option value="testnet">Moderato (Testnet)</option>
                </select>
              </label>
              <label>
                Webhook URL
                <input
                  type="url"
                  placeholder="https://api.yourcompany.com/tempo/payments"
                  value={webhookUrl}
                  onChange={(e) => setWebhookUrl(e.target.value)}
                />
              </label>
              <button type="submit" className="secondary" disabled={savingWebhook}>
                {savingWebhook ? "Saving…" : "Save"}
              </button>
            </form>
            {webhookSecret ? (
              <p className="secret-hint">
                Verify signatures with secret:{" "}
                <code className="secret">{webhookSecret}</code>
              </p>
            ) : null}
            <pre className="sample">{`{
  "event": "payment.received",
  "network": "mainnet",
  "watchedAddress": "0x…",
  "token": { "symbol": "pathUSD", … },
  "transfer": { "from", "to", "amountFormatted" },
  "transaction": { "hash", "blockNumber" }
}`}</pre>
          </section>

          <section className="card">
            <h2>Watched addresses</h2>
            <p className="hint">
              Alerts fire when any TIP-20 token is sent <em>to</em> these
              addresses on {network === "testnet" ? "Moderato" : "mainnet"}.
            </p>
            <form className="inline-form" onSubmit={(e) => void handleAddAddress(e)}>
              <input
                type="text"
                placeholder="0x merchant address"
                value={newAddress}
                onChange={(e) => setNewAddress(e.target.value)}
                spellCheck={false}
              />
              <input
                type="text"
                placeholder="Label (optional)"
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
              />
              <button type="submit" className="primary">
                Add
              </button>
            </form>

            {addresses.length === 0 ? (
              <p className="empty">No addresses yet. Add a deposit address above.</p>
            ) : (
              <ul className="address-list">
                {addresses.map((a) => (
                  <li key={a.id}>
                    <div>
                      <code>{shorten(a.address)}</code>
                      {a.label ? <span className="label">{a.label}</span> : null}
                    </div>
                    <button
                      type="button"
                      className="text-btn"
                      onClick={() =>
                        void removeAddress(a.id).then(({ addresses: addrs }) =>
                          setAddresses(addrs),
                        )
                      }
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="card">
            <h2>Recent payments</h2>
            {alerts.length === 0 ? (
              <p className="empty">
                Waiting for incoming transfers. Send a test payment to a watched
                address.
              </p>
            ) : (
              <ul className="alert-list">
                {alerts.map((a) => (
                  <li key={a.id}>
                    <div className="alert-main">
                      <strong>
                        +{a.amount_formatted} {a.token_symbol}
                      </strong>
                      <span className="muted">→ {shorten(a.watched_address)}</span>
                    </div>
                    <div className="alert-meta">
                      <span>from {shorten(a.from_address)}</span>
                      <span>
                        {a.webhook_delivered ? "webhook ✓" : "webhook pending"}
                      </span>
                      <span>{new Date(a.created_at).toLocaleString()}</span>
                    </div>
                    <code className="tx">{shorten(a.tx_hash)}</code>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {error ? <p className="error">{error}</p> : null}
        </main>
      )}
    </div>
  );
}
