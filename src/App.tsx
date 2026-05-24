import { useCallback, useEffect, useState } from "react";
import {
  getAddresses,
  getAlerts,
  getConfig,
  getMe,
  logout,
  seedDemo,
  startCheckout,
  updateSettings,
  type Alert,
  type AppConfig,
  type MeResponse,
  type WatchedAddress,
} from "./api";
import { DashboardPage } from "./pages/DashboardPage";
import { LoginPage } from "./pages/LoginPage";
import { PricingPage } from "./pages/PricingPage";
import "./App.css";

type View = "landing" | "pricing" | "login" | "dashboard";

export default function App() {
  const [view, setView] = useState<View>("landing");
  const [me, setMe] = useState<MeResponse | null>(null);
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [addresses, setAddresses] = useState<WatchedAddress[]>([]);
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [loading, setLoading] = useState(true);
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const priceUsd = me?.subscriptionPriceUsd ?? config?.subscriptionPriceUsd ?? 20;

  const resolveView = useCallback((profile: MeResponse) => {
    if (!profile.subscribed) {
      setView("landing");
      return;
    }
    if (!profile.loggedIn) {
      setView("login");
      return;
    }
    setView("dashboard");
  }, []);

  const loadDashboardData = useCallback(async () => {
    const [{ addresses: addrs }, { alerts: list }] = await Promise.all([
      getAddresses(),
      getAlerts(),
    ]);
    setAddresses(addrs);
    setAlerts(list);
    return list;
  }, []);

  const refresh = useCallback(async () => {
    try {
      const [profile, cfg] = await Promise.all([getMe(), getConfig()]);
      setMe(profile);
      setConfig(cfg);
      setError(null);
      resolveView(profile);

      if (profile.subscribed && profile.loggedIn) {
        const list = await loadDashboardData();
        if (!profile.settings.demoSeeded && list.length === 0) {
          const seeded = await seedDemo();
          setAlerts(seeded.alerts);
        }
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not reach the server. Run npm run dev.",
      );
    } finally {
      setLoading(false);
    }
  }, [resolveView, loadDashboardData]);

  useEffect(() => {
    void refresh();
    const id = setInterval(() => {
      if (view === "dashboard") void refresh();
    }, 10_000);
    return () => clearInterval(id);
  }, [refresh, view]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("subscribed") === "1") {
      window.history.replaceState({}, "", window.location.pathname);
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

  async function handleLogout() {
    await logout();
    setView("landing");
    void refresh();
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
        <button type="button" className="logo-btn" onClick={() => setView("landing")}>
          Tempo Watch
        </button>
        <span className="badge">Payment alerts</span>

        <nav className="topnav">
          {me?.subscribed && config ? (
            <label className="network-pill">
              Network
              <select
                value={me.settings.network}
                onChange={(e) => {
                  void updateSettings({ network: e.target.value }).then(() =>
                    refresh(),
                  );
                }}
              >
                {config.networks.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.label}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <button type="button" className="ghost-btn" onClick={() => setView("pricing")}>
            Pricing
          </button>
          {me?.loggedIn ? (
            <>
              <span className="user-email">{me.email}</span>
              <button type="button" className="ghost-btn" onClick={() => void handleLogout()}>
                Sign out
              </button>
            </>
          ) : me?.subscribed ? (
            <button type="button" className="ghost-btn" onClick={() => setView("login")}>
              Sign in
            </button>
          ) : null}
        </nav>
      </header>

      {view === "landing" && (
        <main className="landing">
          <h1>Token transfer alerts for payment processors</h1>
          <p className="lead">
            Watch merchant addresses on Tempo and get webhooks + email when
            settlement stablecoins arrive—built for reconciliation, not block
            exploration.
          </p>
          <ul className="features">
            <li>Filter by token (pathUSD / stablecoins) and minimum amount</li>
            <li>Webhook POST within ~10 seconds, HMAC-signed</li>
            <li>30-day payment history for audit</li>
            <li>Email alerts for teams without webhooks</li>
          </ul>
          <div className="pricing">
            <span className="price">${priceUsd}</span>
            <span className="per">/ month</span>
          </div>
          {me && !me.stripeConfigured && !me.devBypass ? (
            <p className="warn">
              Stripe not configured — use <code>DEV_BYPASS_PAYMENT=true</code> locally.
            </p>
          ) : null}
          <div className="cta-row">
            <button
              type="button"
              className="primary"
              disabled={checkoutLoading || (!me?.stripeConfigured && !me?.devBypass)}
              onClick={() => {
                if (me?.devBypass) {
                  void refresh();
                } else {
                  void handleSubscribe();
                }
              }}
            >
              {checkoutLoading
                ? "Redirecting…"
                : me?.devBypass
                  ? "Open dashboard"
                  : `Start — $${priceUsd}/month`}
            </button>
            <button type="button" className="secondary" onClick={() => setView("pricing")}>
              See pricing
            </button>
          </div>
        </main>
      )}

      {view === "pricing" && (
        <PricingPage
          priceUsd={priceUsd}
          onSubscribe={() => {
            if (me?.devBypass) void refresh();
            else void handleSubscribe();
          }}
          onBack={() => setView(me?.subscribed ? "dashboard" : "landing")}
          loading={checkoutLoading}
          stripeConfigured={me?.stripeConfigured ?? false}
          devBypass={me?.devBypass ?? false}
        />
      )}

      {view === "login" && (
        <LoginPage onSuccess={() => void refresh()} />
      )}

      {view === "dashboard" && me && config && (
        <DashboardPage
          me={me}
          config={config}
          addresses={addresses}
          alerts={alerts}
          onError={setError}
        />
      )}

      {error ? <p className="error global-error">{error}</p> : null}
    </div>
  );
}
