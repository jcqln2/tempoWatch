import { FaucetPanel } from "./components/FaucetPanel";
import { RpcReference } from "./components/RpcReference";
import { useChainWatch } from "./hooks/useChainWatch";
import {
  formatActivationTime,
  formatGas,
  formatGwei,
  formatTimestamp,
  NETWORKS,
  RPC_DOCS_URL,
  shortenHash,
  type NetworkId,
} from "./lib/rpc";
import "./App.css";

function StatCard({
  label,
  value,
  hint,
  mono,
}: {
  label: string;
  value: string;
  hint?: string;
  mono?: boolean;
}) {
  return (
    <article className="stat-card">
      <span className="stat-label">{label}</span>
      <span className={`stat-value${mono ? " mono" : ""}`}>{value}</span>
      {hint ? <span className="stat-hint">{hint}</span> : null}
    </article>
  );
}

export default function App() {
  const {
    network,
    setNetwork,
    snapshot,
    loading,
    error,
    lastUpdated,
    paused,
    setPaused,
    refresh,
    config,
  } = useChainWatch("testnet");

  const block = snapshot?.latestBlock;
  const forks = snapshot?.forkSchedule.schedule ?? [];
  const activeFork = snapshot?.forkSchedule.active;

  return (
    <div className="app">
      <header className="header">
        <div className="brand">
          <span className="pulse" aria-hidden />
          <div>
            <h1>Tempo Watch</h1>
            <p className="tagline">
              Live monitor via{" "}
              <a href={RPC_DOCS_URL} target="_blank" rel="noreferrer">
                Tempo JSON-RPC
              </a>
            </p>
          </div>
        </div>

        <div className="header-actions">
          <div className="network-toggle" role="group" aria-label="Network">
            {(Object.keys(NETWORKS) as NetworkId[]).map((id) => (
              <button
                key={id}
                type="button"
                className={network === id ? "active" : ""}
                onClick={() => setNetwork(id)}
              >
                {NETWORKS[id].label}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="ghost-btn"
            onClick={() => setPaused((p) => !p)}
          >
            {paused ? "Resume" : "Pause"}
          </button>
          <button type="button" className="ghost-btn" onClick={() => void refresh()}>
            Refresh
          </button>
        </div>
      </header>

      <section className="rpc-banner">
        <span className="rpc-label">RPC endpoint</span>
        <code>{config.rpcUrl}</code>
        {lastUpdated ? (
          <span className="updated">
            Updated {lastUpdated.toLocaleTimeString()}
            {paused ? " · paused" : " · auto-refresh 4s"}
          </span>
        ) : null}
      </section>

      {error ? (
        <div className="alert" role="alert">
          <strong>RPC error</strong>
          <p>{error}</p>
        </div>
      ) : null}

      <section className="stats-grid" aria-busy={loading && !snapshot}>
        <StatCard
          label="Block height"
          value={
            snapshot
              ? snapshot.blockNumber.toLocaleString()
              : loading
                ? "…"
                : "—"
          }
          hint={block ? shortenHash(block.hash, 8) : undefined}
          mono
        />
        <StatCard
          label="Chain ID"
          value={
            snapshot
              ? `${snapshot.chainId} (0x${snapshot.chainId.toString(16)})`
              : "…"
          }
        />
        <StatCard
          label="Active fork"
          value={activeFork ?? "…"}
          hint="tempo_forkSchedule"
        />
        <StatCard
          label="Transactions (latest block)"
          value={block ? String(block.transactionCount) : "…"}
        />
        <StatCard
          label="Gas used"
          value={
            block ? formatGas(block.gasUsed, block.gasLimit) : "…"
          }
          hint={
            block
              ? `${block.gasUsed.toLocaleString()} / ${block.gasLimit.toLocaleString()}`
              : undefined
          }
        />
        <StatCard
          label="Gas price"
          value={
            snapshot?.gasPrice != null
              ? `${formatGwei(snapshot.gasPrice)} gwei`
              : "—"
          }
        />
      </section>

      {block ? (
        <section className="panel">
          <h2>Latest block</h2>
          <dl className="detail-grid">
            <div>
              <dt>Number</dt>
              <dd className="mono">{block.number.toLocaleString()}</dd>
            </div>
            <div>
              <dt>Timestamp</dt>
              <dd>{formatTimestamp(block.timestamp)}</dd>
            </div>
            <div>
              <dt>Miner</dt>
              <dd className="mono">
                <a
                  href={`${config.explorerUrl}/address/${block.miner}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  {shortenHash(block.miner, 8)}
                </a>
              </dd>
            </div>
            <div>
              <dt>Base fee</dt>
              <dd>
                {block.baseFeePerGas != null
                  ? `${formatGwei(block.baseFeePerGas)} gwei`
                  : "—"}
              </dd>
            </div>
            {block.consensus ? (
              <>
                <div>
                  <dt>Consensus epoch</dt>
                  <dd>{block.consensus.epoch}</dd>
                </div>
                <div>
                  <dt>View</dt>
                  <dd>
                    {block.consensus.view}
                    <span className="muted">
                      {" "}
                      (parent {block.consensus.parentView})
                    </span>
                  </dd>
                </div>
              </>
            ) : null}
            <div className="span-2">
              <dt>Block hash</dt>
              <dd className="mono">
                <a
                  href={`${config.explorerUrl}/block/${block.hash}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  {block.hash}
                </a>
              </dd>
            </div>
          </dl>
        </section>
      ) : null}

      {forks.length > 0 ? (
        <section className="panel">
          <h2>Fork schedule</h2>
          <p className="panel-desc">
            From <code>tempo_forkSchedule</code> — network upgrade timeline on{" "}
            {config.label}.
          </p>
          <div className="fork-table-wrap">
            <table className="fork-table">
              <thead>
                <tr>
                  <th>Fork</th>
                  <th>Activation</th>
                  <th>Status</th>
                  <th>Fork ID</th>
                </tr>
              </thead>
              <tbody>
                {forks.map((fork) => (
                  <tr
                    key={fork.name}
                    className={
                      fork.name === activeFork
                        ? "active-fork"
                        : fork.active
                          ? "activated"
                          : ""
                    }
                  >
                    <td className="mono">{fork.name}</td>
                    <td>{formatActivationTime(fork.activationTime)}</td>
                    <td>
                      {fork.name === activeFork ? (
                        <span className="badge current">Current</span>
                      ) : fork.active ? (
                        <span className="badge done">Active</span>
                      ) : (
                        <span className="badge pending">Scheduled</span>
                      )}
                    </td>
                    <td className="mono muted">
                      {fork.forkId ? shortenHash(fork.forkId, 4) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {config.faucetEnabled ? <FaucetPanel /> : null}

      <RpcReference />

      {snapshot?.clientVersion ? (
        <footer className="footer">
          <span>
            Client: <code>{snapshot.clientVersion}</code>
          </span>
          <a href={RPC_DOCS_URL} target="_blank" rel="noreferrer">
            docs.tempo.xyz/protocol/rpc
          </a>
        </footer>
      ) : null}
    </div>
  );
}
