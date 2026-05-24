# Tempo Watch

Live dashboard for the [Tempo](https://tempo.xyz) blockchain, built against the official [Tempo RPC Reference](https://docs.tempo.xyz/protocol/rpc).

## Public RPC endpoints

| Network | URL |
| --- | --- |
| Mainnet | `https://rpc.tempo.xyz` |
| Testnet (Moderato) | `https://rpc.moderato.tempo.xyz` |

## Methods used in this app

| Method | Availability (per docs) |
| --- | --- |
| `eth_blockNumber`, `eth_getBlockByNumber`, `eth_chainId`, `eth_gasPrice` | Standard Ethereum JSON-RPC on public endpoints |
| `web3_clientVersion` | Standard Ethereum JSON-RPC |
| `tempo_forkSchedule` | All Tempo nodes |
| `tempo_fundAddress` | Moderato testnet faucet UI only |

Validator-only methods (`consensus_*`, `admin_*`) are documented in the UI but not called from the browser.

## Development

```bash
npm install
npm run dev
```

Open http://localhost:5173

## Build

```bash
npm run build
npm run preview
```
