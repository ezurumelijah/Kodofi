# Kodofi · Transfer simulator

[**Try the live demo**](https://ezurumelijah.github.io/Kodofi/) · [Read the model](src/transfer.ts) · [Explore the tests](test/transfer.test.mjs) · [Build status](https://github.com/ezurumelijah/Kodofi/actions/workflows/verify.yml)

A wallet receives the same deposit notification twice. Should the balance change twice?

Kodofi is a wallet project in development. This public TypeScript prototype shows how one deposit moves from pending to available when network messages arrive twice, a block disappears, or a provider goes offline. The demonstration runs in your browser with synthetic data. It has no wallet connection, signing keys or live transactions.

[![Kodofi showing 125 USDC pending after a duplicate notification, with 1,240.50 USDC still available](preview.png)](https://ezurumelijah.github.io/Kodofi/)

## Try it in a minute

Select **Chain reorg** and choose **Next event**. Watch the pending 125 USDC disappear when the network removes block A. Step forward again and the deposit returns in block B. Only after the third confirmation does the available balance move from **1,240.50 to 1,365.50 USDC**.

Select the pencil beside the amount to replay with as little as 0.000001 USDC. Use **Offline copy** in the live demo to save the page as a single HTML file.

| Scenario | What to watch for |
| --- | --- |
| Duplicate event | A repeated receipt arrives both before and after settlement. Only one credit appears. |
| Chain reorg | The wallet drops a provisional credit, counts confirmations on the replacement block and ignores the old receipt. |
| Network outage | The wallet marks its last balance as stale. Only a fresh snapshot clears the warning. |

## How it works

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

This repository contains the standalone simulator. The three-confirmation rule is an illustrative policy for a fictional network. The model assumes that an upstream service has already identified one transfer and ordered its observations. It does not establish chain consensus, reconcile multiple accounts or provide a production ledger.

The next milestone is to track two simultaneous deposits, give each a stable identity and test what happens when their updates interleave. A second milestone is to recover the same balances after a restart by replaying a persisted event log.

## License

Copyright 2026 Kodofi contributors. Distributed under the [Apache License 2.0](LICENSE).
