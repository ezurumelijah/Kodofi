# Kodofi · Wallet dashboard and transfer simulator

[**Open the dashboard**](https://ezurumelijah.github.io/Kodofi/) · [Replay a transfer](https://ezurumelijah.github.io/Kodofi/#transfers) · [Explore the tests](test) · [Build status](https://github.com/ezurumelijah/Kodofi/actions/workflows/verify.yml)

Kodofi lets you explore a five-asset wallet and see exactly when a pending deposit changes its value. The TypeScript demo runs in the browser using simulated prices, balances and network events. It has no wallet connection, signing keys or live transactions.

[![Kodofi wallet with a 30-day balance chart, allocation ring, five holdings and a pending USDC deposit](preview.png)](https://ezurumelijah.github.io/Kodofi/)

## Try it in a minute

1. Switch the chart from **30D** to **24H**. Drag across the chart or use the arrow keys to inspect a point. Select an asset to see its price, quantity, share and daily range.
2. Open **Pending · 125.00 USDC**. Choose **Chain reorg**, then **Next event**. The pending amount disappears when block A is removed. The available portfolio stays at **$24,936.08**.
3. Step forward until the transfer settles in block B. Return to **Overview**. The portfolio is now **$25,061.08**. Stepping back in the simulator reverses the change. The earlier chart points stay the same.

Use the pencil in the simulator to change the deposit. On the dashboard, the eye button masks portfolio amounts while leaving prices and percentage shares visible. The simulator shows its own example amounts. Refreshing resets the session. **Offline copy** saves both views as a single HTML file.

| Scenario | What to watch for |
| --- | --- |
| Duplicate event | A repeated receipt arrives both before and after settlement. Only one credit appears. |
| Chain reorg | The wallet drops a provisional credit, counts confirmations on the replacement block and ignores the old receipt. |
| Network outage | The wallet marks its last balance as stale. Only a fresh snapshot clears the warning. |

## How it works

The [portfolio model](src/portfolio.ts) values BTC, ETH, SOL, USDC and AVAX in integer base units. It rounds each position to the nearest cent before adding the values. The allocation ring distributes leftover tenths of a percent by largest remainder so the displayed weights sum to 100.0%.

The [charts](src/chart.ts) sample a fixed fictional history ending December 29, 2026 at 12:00 UTC. The same timestamp returns the same price across time ranges. USDC stays fixed at $1. The portfolio chart measures **balance change**, including any settled deposit at the final point. The individual asset charts measure **unit price change**. The [portfolio tests](test/portfolio.test.mjs) check that the charts and holdings agree.

The [scenario definitions](src/scenarios.ts) provide an ordered sequence of observations for one transfer. The [projection function](src/transfer.ts) replays the selected history and returns a balance, confirmation count, block identity and connection status. The [interface](src/app.ts) only selects the events and draws the result. Going back one step means replaying a shorter history.

- **Exact amounts.** Each USDC amount becomes an integer number of millionths using `bigint`. Extra precision is rejected at input. Formatting happens at the display boundary.
- **One deposit, one credit.** The available balance is the opening balance plus the deposit if it has settled. Repeating an inclusion cannot increment a stored total. A removed block stays excluded until a trusted snapshot supersedes it.
- **Explicit uncertainty.** After a disconnect, individual callbacks cannot close the gap. If an observation contradicts settlement, the model freezes the last result for review. This case is covered in the [test suite](test/transfer.test.mjs).
- **Bounded replay.** Rebuilding from the start makes a five-step example easy to inspect. It takes linear time in the event count and tracks removed blocks in memory. A longer history would need checkpoints and durable storage.

## Run locally

Use Node.js 22.19 or a recent Node.js 24 release. The only build tools are TypeScript and esbuild.

```sh
git clone https://github.com/ezurumelijah/Kodofi.git
cd Kodofi
npm ci --ignore-scripts
npm run verify
```

Open `dist/index.html` in a browser. No web server, API key or database is required. Run `npm test` to exercise the model in isolation. The [workflow](.github/workflows/verify.yml) type-checks, tests and builds pull requests. Successful builds on the original repository's main branch publish the demo to GitHub Pages.

## Scope and next steps

The three-confirmation rule is an illustrative policy for a fictional network. The model assumes that an upstream service has already identified one transfer and ordered its observations. It does not establish chain consensus, reconcile multiple accounts or provide a production ledger.

The next milestone is to track two simultaneous deposits, give each a stable identity and test what happens when their updates interleave. A second milestone is to recover the same balances after a restart by replaying a persisted event log.

## License

Copyright 2026 Kodofi contributors. Distributed under the [Apache License 2.0](LICENSE).
