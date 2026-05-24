import { useState } from "react";
import {
  addAddress,
  removeAddress,
  testWebhook,
  updateSettings,
  type Alert,
  type AppConfig,
  type MeResponse,
  type UserSettings,
  type WatchedAddress,
} from "../api";

function shorten(addr: string) {
  return `${addr.slice(0, 8)}…${addr.slice(-6)}`;
}

export function DashboardPage({
  me,
  config,
  addresses: initialAddresses,
  alerts: initialAlerts,
  onError,
}: {
  me: MeResponse;
  config: AppConfig;
  addresses: WatchedAddress[];
  alerts: Alert[];
  onError: (msg: string | null) => void;
}) {
  const [addresses, setAddresses] = useState(initialAddresses);
  const [alerts, setAlerts] = useState(initialAlerts);
  const [settings, setSettings] = useState(me.settings);
  const [newAddress, setNewAddress] = useState("");
  const [newLabel, setNewLabel] = useState("");
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  const networkLabel =
    settings.network === "testnet" ? "Moderato (Testnet)" : "Mainnet";

  async function saveSettings(patch: Partial<UserSettings>) {
    setSaving(true);
    onError(null);
    try {
      const updated = await updateSettings(patch);
      setSettings(updated);
    } catch {
      onError("Could not save settings.");
    } finally {
      setSaving(false);
    }
  }

  async function handleAddAddress(e: React.FormEvent) {
    e.preventDefault();
    onError(null);
    try {
      const { addresses: addrs } = await addAddress(newAddress, newLabel);
      setAddresses(addrs);
      setNewAddress("");
      setNewLabel("");
    } catch (err) {
      const e = err as { data?: { error?: string } };
      onError(
        e.data?.error === "duplicate_address"
          ? "That address is already on your list."
          : e.data?.error === "invalid_address"
            ? "Enter a valid 0x address."
            : "Could not add address.",
      );
    }
  }

  async function handleTestWebhook() {
    setTesting(true);
    onError(null);
    try {
      const res = await testWebhook();
      setAlerts(res.alerts);
      if (!settings.webhookUrl) {
        onError("Demo alert saved. Add a webhook URL to receive a real POST.");
      } else if (!res.webhookDelivered) {
        onError("Alert saved but webhook delivery failed. Check your URL.");
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : "Test failed");
    } finally {
      setTesting(false);
    }
  }

  return (
    <main className="dashboard">
      <p className="next-steps">
        <strong>What happens next:</strong> When a matching transfer hits your
        address, your webhook receives a signed POST within ~10 seconds. Email
        alerts send in parallel if enabled.
      </p>

      <section className="card">
        <h2>Alert settings</h2>
        <form
          className="settings-form"
          onSubmit={(e) => {
            e.preventDefault();
            void saveSettings({
              webhookUrl: settings.webhookUrl,
              network: settings.network,
              tokenFilter: settings.tokenFilter,
              minAmountUsd: settings.minAmountUsd,
              alertEmail: settings.alertEmail,
              emailAlertsEnabled: settings.emailAlertsEnabled,
            });
          }}
        >
          <label>
            Network
            <select
              value={settings.network}
              onChange={(e) =>
                setSettings((s) => ({ ...s, network: e.target.value }))
              }
            >
              {config.networks.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.label}
                </option>
              ))}
            </select>
            <span className="field-hint">
              Use Moderato testnet to try flows before mainnet.
            </span>
          </label>

          <label>
            Token filter
            <select
              value={settings.tokenFilter}
              onChange={(e) =>
                setSettings((s) => ({ ...s, tokenFilter: e.target.value }))
              }
            >
              {config.tokenFilters.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
            <span className="field-hint">
              On Tempo, pathUSD is the primary USD settlement token (USDC-equivalent).
            </span>
          </label>

          <label>
            Minimum amount (USD)
            <input
              type="number"
              min={0}
              step={0.01}
              value={settings.minAmountUsd || ""}
              placeholder="0 = no minimum"
              onChange={(e) =>
                setSettings((s) => ({
                  ...s,
                  minAmountUsd: parseFloat(e.target.value) || 0,
                }))
              }
            />
            <span className="field-hint">
              Only alert when transfer value is at or above this amount.
            </span>
          </label>

          <label>
            Webhook URL
            <input
              type="url"
              placeholder="https://api.yourcompany.com/tempo/payments"
              value={settings.webhookUrl ?? ""}
              onChange={(e) =>
                setSettings((s) => ({
                  ...s,
                  webhookUrl: e.target.value || null,
                }))
              }
            />
          </label>

          <label>
            Alert email
            <input
              type="email"
              placeholder="ops@yourcompany.com"
              value={settings.alertEmail ?? ""}
              onChange={(e) =>
                setSettings((s) => ({
                  ...s,
                  alertEmail: e.target.value || null,
                }))
              }
            />
          </label>

          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={settings.emailAlertsEnabled}
              onChange={(e) =>
                setSettings((s) => ({
                  ...s,
                  emailAlertsEnabled: e.target.checked,
                }))
              }
            />
            Also send email on each transfer
          </label>

          <button type="submit" className="secondary" disabled={saving}>
            {saving ? "Saving…" : "Save settings"}
          </button>
        </form>

        {me.webhookSecret ? (
          <p className="secret-hint">
            Webhook signing secret:{" "}
            <code className="secret">{me.webhookSecret}</code>
          </p>
        ) : null}
      </section>

      <section className="card">
        <h2>Watched addresses</h2>
        <p className="hint">
          Alerts fire when a filtered token is sent <em>to</em> these addresses
          on {networkLabel}.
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
        <div className="card-header-row">
          <h2>Payment history</h2>
          <button
            type="button"
            className="secondary"
            disabled={testing}
            onClick={() => void handleTestWebhook()}
          >
            {testing ? "Sending…" : "Send test alert"}
          </button>
        </div>
        <p className="hint">
          Last 30 days of detected transfers. Use <strong>Send test alert</strong>{" "}
          to preview what customers see before going live.
        </p>

        {alerts.length === 0 ? (
          <p className="empty">
            No payments yet. Click <strong>Send test alert</strong> to demo a
            $250 pathUSD deposit.
          </p>
        ) : (
          <ul className="alert-list">
            {alerts.map((a) => (
              <li key={a.id} className={a.is_demo ? "demo-row" : ""}>
                <div className="alert-main">
                  <strong>
                    +{a.amount_formatted} {a.token_symbol}
                  </strong>
                  {a.is_demo ? <span className="demo-badge">Demo</span> : null}
                  <span className="muted">→ {shorten(a.watched_address)}</span>
                </div>
                <div className="alert-meta">
                  <span>from {shorten(a.from_address)}</span>
                  <span>
                    {a.webhook_delivered ? "webhook ✓" : "webhook —"}
                    {" · "}
                    {a.email_delivered ? "email ✓" : "email —"}
                  </span>
                  <span>{new Date(a.created_at).toLocaleString()}</span>
                </div>
                <code className="tx">{shorten(a.tx_hash)}</code>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
