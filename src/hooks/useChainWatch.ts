import { useCallback, useEffect, useRef, useState } from "react";
import {
  type ChainSnapshot,
  fetchChainSnapshot,
  NETWORKS,
  type NetworkId,
  RpcError,
} from "../lib/rpc";

const POLL_MS = 4_000;

export interface WatchState {
  network: NetworkId;
  snapshot: ChainSnapshot | null;
  loading: boolean;
  error: string | null;
  lastUpdated: Date | null;
  paused: boolean;
}

export function useChainWatch(initialNetwork: NetworkId = "testnet") {
  const [network, setNetwork] = useState<NetworkId>(initialNetwork);
  const [snapshot, setSnapshot] = useState<ChainSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [paused, setPaused] = useState(false);
  const inFlight = useRef(false);

  const refresh = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;

    const rpcUrl = NETWORKS[network].rpcUrl;
    try {
      const data = await fetchChainSnapshot(rpcUrl);
      setSnapshot(data);
      setError(null);
      setLastUpdated(new Date());
    } catch (err) {
      const message =
        err instanceof RpcError
          ? err.message
          : err instanceof Error
            ? err.message
            : "Failed to reach RPC endpoint";
      setError(message);
    } finally {
      setLoading(false);
      inFlight.current = false;
    }
  }, [network]);

  useEffect(() => {
    setLoading(true);
    setSnapshot(null);
    setError(null);
    void refresh();
  }, [network, refresh]);

  useEffect(() => {
    if (paused) return;
    const id = window.setInterval(() => void refresh(), POLL_MS);
    return () => window.clearInterval(id);
  }, [paused, refresh]);

  return {
    network,
    setNetwork,
    snapshot,
    loading,
    error,
    lastUpdated,
    paused,
    setPaused,
    refresh,
    config: NETWORKS[network],
  };
}
