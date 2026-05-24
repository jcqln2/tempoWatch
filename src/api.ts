export interface MeResponse {
  subscribed: boolean;
  email: string | null;
  devBypass: boolean;
  webhookSecret: string | null;
  stripeConfigured: boolean;
  settings: {
    webhookUrl: string | null;
    network: string;
  };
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
  created_at: number;
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...init?.headers,
    },
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw Object.assign(new Error(data.error ?? res.statusText), {
      status: res.status,
      data,
    });
  }
  return data;
}

export const getMe = () => api<MeResponse>("/api/me");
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
export const updateSettings = (data: {
  webhookUrl?: string;
  network?: string;
}) =>
  api<{ webhookUrl: string | null; network: string }>("/api/settings", {
    method: "PATCH",
    body: JSON.stringify(data),
  });
export const getAlerts = () => api<{ alerts: Alert[] }>("/api/alerts");
