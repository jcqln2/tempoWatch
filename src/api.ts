export interface AppConfig {
  subscriptionPriceUsd: number;
  tokenFilters: { value: string; label: string }[];
  networks: { id: string; label: string }[];
}

export interface UserSettings {
  webhookUrl: string | null;
  network: string;
  tokenFilter: string;
  minAmountUsd: number;
  alertEmail: string | null;
  emailAlertsEnabled: boolean;
  demoSeeded: boolean;
}

export interface MeResponse {
  subscribed: boolean;
  email: string | null;
  loggedIn: boolean;
  devBypass: boolean;
  webhookSecret: string | null;
  stripeConfigured: boolean;
  subscriptionPriceUsd: number;
  settings: UserSettings;
}

export interface WatchedAddress {
  id: number;
  address: string;
  network: string;
  label: string | null;
  created_at: number;
}

export interface Alert {
  id: number;
  watched_address: string;
  network: string;
  token_symbol: string;
  from_address: string;
  to_address: string;
  amount_formatted: string;
  tx_hash: string;
  block_number: number;
  webhook_delivered: number;
  email_delivered: number;
  is_demo: number;
  created_at: number;
}

const API_BASE = import.meta.env.VITE_API_URL ?? (import.meta.env.DEV ? "" : "");
const REQUEST_TIMEOUT_MS = 12_000;

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const res = await fetch(`${API_BASE}${path}`, {
      ...init,
      credentials: "include",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        ...init?.headers,
      },
    });
    const data = (await res.json().catch(() => ({}))) as T & {
      error?: string;
      message?: string;
    };
    if (!res.ok) {
      throw Object.assign(
        new Error(data.message ?? data.error ?? res.statusText),
        { status: res.status, data },
      );
    }
    return data;
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error(
        "Request timed out. Is the API server running? Check the [server] port in your terminal (default 3002).",
      );
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export const getConfig = () => api<AppConfig>("/api/config");
export const getMe = () => api<MeResponse>("/api/me");
export const sendAuthCode = (email: string) =>
  api<{ ok: boolean; message: string }>("/api/auth/send-code", {
    method: "POST",
    body: JSON.stringify({ email }),
  });
export const verifyAuthCode = (email: string, code: string) =>
  api<{ ok: boolean; email: string }>("/api/auth/verify", {
    method: "POST",
    body: JSON.stringify({ email, code }),
  });
export const logout = () =>
  api<{ ok: boolean }>("/api/auth/logout", { method: "POST" });
export const startCheckout = () =>
  api<{ url: string }>("/api/checkout", { method: "POST" });
export const getAddresses = () =>
  api<{ addresses: WatchedAddress[] }>("/api/addresses");
export const addAddress = (address: string, label?: string) =>
  api<{ addresses: WatchedAddress[] }>("/api/addresses", {
    method: "POST",
    body: JSON.stringify({ address, label }),
  });
export const removeAddress = (id: number) =>
  api<{ addresses: WatchedAddress[] }>(`/api/addresses/${id}`, {
    method: "DELETE",
  });
export const updateSettings = (data: Partial<UserSettings>) =>
  api<UserSettings>("/api/settings", {
    method: "PATCH",
    body: JSON.stringify({
      webhookUrl: data.webhookUrl,
      network: data.network,
      tokenFilter: data.tokenFilter,
      minAmountUsd: data.minAmountUsd,
      alertEmail: data.alertEmail,
      emailAlertsEnabled: data.emailAlertsEnabled,
    }),
  });
export const getAlerts = () => api<{ alerts: Alert[] }>("/api/alerts");
export const testWebhook = () =>
  api<{
    ok: boolean;
    webhookDelivered: boolean;
    emailDelivered: boolean;
    alerts: Alert[];
  }>("/api/test-webhook", { method: "POST" });
export const seedDemo = () =>
  api<{ ok: boolean; alerts: Alert[] }>("/api/demo/seed", { method: "POST" });
