import { RPC_DOCS_URL, RPC_METHOD_GROUPS } from "../lib/rpc";

export function RpcReference() {
  return (
    <section className="panel rpc-reference">
      <h2>RPC namespaces</h2>
      <p className="panel-desc">
        Method availability on public endpoints per the{" "}
        <a href={RPC_DOCS_URL} target="_blank" rel="noreferrer">
          Tempo RPC reference
        </a>
        . This app uses standard <code>eth_*</code> methods plus{" "}
        <code>tempo_forkSchedule</code>.
      </p>
      <div className="method-table-wrap">
        <table className="method-table">
          <thead>
            <tr>
              <th>Namespace</th>
              <th>Description</th>
              <th>On public RPC</th>
            </tr>
          </thead>
          <tbody>
            {RPC_METHOD_GROUPS.map((row) => (
              <tr key={row.namespace}>
                <td className="mono">{row.namespace}</td>
                <td>{row.description}</td>
                <td>{row.publicAvailability}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="panel-note">
        Tempo has no native gas token — <code>eth_getBalance</code> returns a
        constant. Use TIP-20 <code>balanceOf</code> for stablecoin balances.
      </p>
    </section>
  );
}
