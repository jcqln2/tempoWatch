import { useState } from "react";
import {
  fundTestnetAddress,
  isValidAddress,
  NETWORKS,
  RpcError,
  RPC_DOCS_URL,
  shortenHash,
} from "../lib/rpc";

export function FaucetPanel() {
  const config = NETWORKS.testnet;
  const [address, setAddress] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [txHashes, setTxHashes] = useState<string[] | null>(null);

  async function handleFund(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = address.trim();
    if (!isValidAddress(trimmed)) {
      setError("Enter a valid 0x address (42 characters).");
      setTxHashes(null);
      return;
    }

    setLoading(true);
    setError(null);
    setTxHashes(null);

    try {
      const hashes = await fundTestnetAddress(config.rpcUrl, trimmed);
      setTxHashes(hashes);
    } catch (err) {
      setTxHashes(null);
      setError(
        err instanceof RpcError ? err.message : "Faucet request failed",
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="panel faucet-panel">
      <h2>Testnet faucet</h2>
      <p className="panel-desc">
        Calls{" "}
        <a href={RPC_DOCS_URL} target="_blank" rel="noreferrer">
          <code>tempo_fundAddress</code>
        </a>{" "}
        on the public Moderato endpoint. Mints pathUSD, AlphaUSD, BetaUSD, and
        ThetaUSD to your address.
      </p>

      <form className="faucet-form" onSubmit={(e) => void handleFund(e)}>
        <label htmlFor="faucet-address">Recipient address</label>
        <div className="faucet-row">
          <input
            id="faucet-address"
            type="text"
            placeholder="0x…"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            spellCheck={false}
            autoComplete="off"
            className="mono"
          />
          <button type="submit" disabled={loading}>
            {loading ? "Minting…" : "Fund address"}
          </button>
        </div>
      </form>

      {error ? (
        <p className="faucet-error" role="alert">
          {error}
        </p>
      ) : null}

      {txHashes && txHashes.length > 0 ? (
        <div className="faucet-success">
          <p>
            <strong>{txHashes.length}</strong> mint transaction
            {txHashes.length === 1 ? "" : "s"} submitted:
          </p>
          <ul>
            {txHashes.map((hash) => (
              <li key={hash}>
                <a
                  href={`${config.explorerUrl}/tx/${hash}`}
                  target="_blank"
                  rel="noreferrer"
                  className="mono"
                >
                  {shortenHash(hash, 10)}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
