# Kodofi · Wallet and transfer simulator

[**Open the dashboard**](https://ezurumelijah.github.io/Kodofi/) · [Replay a transfer](https://ezurumelijah.github.io/Kodofi/#transfers) · [Explore the tests](test) · [Build status](https://github.com/ezurumelijah/Kodofi/actions/workflows/verify.yml)

Kodofi is an interactive five-asset wallet demo in TypeScript. Create a QR request, review the network fee, simulate a transfer and follow the balance through a network outage. Everything runs in the browser using fictional addresses, prices and network events. No wallet connection, signing keys or real funds are involved.

[![Kodofi wallet with a 30-day balance chart, allocation ring, five holdings and a pending USDC deposit](preview.png)](https://ezurumelijah.github.io/Kodofi/)

## Try it in a minute

1. Select **Send**, choose USDC on Ethereum, select **Use sample** and enter **12.50**. Review the recipient, amount and fee before confirming.
2. The simulated transfer deducts **12.50 USDC** and **0.00065 ETH**. Open **Session activity** to check the receipt. Use **Reset transfers** to restore the opening holdings.
3. Select **Receive**. Choose an asset and network, add an optional amount and save the QR image. Open a second tab, select **Send** and use **Load QR image** to fill in the request.

<p align="center">
  <img src="docs/qr.png" width="30%" alt="Create a demo request for 12.50 USDC on Ethereum">
  <img src="docs/review.png" width="30%" alt="Review the recipient, amount, fee and new balance">
  <img src="docs/receipt.png" width="30%" alt="Inspect the matching simulated receipt">
</p>

Each tab has its own demo account. A QR shares a request between tabs. Confirming a send updates only the sender's local session. Use **Simulate deposit** in the receiving tab to model a credit separately. **Copy address** copies the address alone. QR files can also include the amount.

## Replay a deposit

1. Switch the chart from **30D** to **24H**. Drag across the chart or use the arrow keys to inspect a point. Select an asset to see its price, quantity, share and daily range.
2. Open **Pending · 125.00 USDC**. Choose **Chain reorg**, then **Next event**. The pending amount disappears when block A is removed. The available portfolio stays at **$24,936.08**.
3. Step forward until the transfer settles in block B. Return to **Overview**. The portfolio is now **$25,061.08**. Stepping back in the simulator reverses the change. The earlier chart points stay the same.

Use the pencil in the simulator to change the deposit. The eye button masks portfolio balances and session receipts. Prices, percentage shares and amounts you enter remain visible. The simulator shows its own example amounts. Refreshing resets the session. **Offline copy** saves the app as a single HTML file.

| Scenario | What to watch for |
| --- | --- |
| Duplicate event | A repeated receipt arrives both before and after settlement. Only one credit appears. |
| Chain reorg | The wallet drops a provisional credit, counts confirmations on the replacement block and ignores the old receipt. |
| Network outage | The wallet marks its last balance as stale. Only a fresh snapshot clears the warning. |

## How it works

The [payment model](src/payments.ts) supports BTC, ETH, SOL and AVAX on their corresponding simulated networks. USDC can use Solana, Ethereum or Avalanche C-Chain. These routes share one demo USDC balance. Fees are fixed examples paid in the selected network's native asset. **Max** reserves that fee for native transfers. A token transfer checks the fee balance separately.

The [QR reader](src/qr.ts) accepts local PNG, JPEG and WebP images up to 8 MB. Only Kodofi requests such as `KODO-USDC-ETH-ACED8220?amount=12.50` are accepted. The demo rejects self-transfers, unsupported asset and network combinations, overprecision and overspending. It rechecks the balance on confirmation and ignores a repeated confirmation of the same entry. A simulated deposit is limited to $1,000,000. Transfers pause when the simulator shows stale data. Rewinding a deposit is blocked if the resulting USDC balance would be negative.

The [portfolio model](src/portfolio.ts) values BTC, ETH, SOL, USDC and AVAX in integer base units. It rounds each position to the nearest cent before adding the values. The allocation ring distributes leftover tenths of a percent by largest remainder so the displayed weights sum to 100.0%.

The [charts](src/chart.ts) sample a fixed fictional history ending December 29, 2026 at 12:00 UTC. The same timestamp returns the same price across time ranges. USDC stays fixed at $1. The portfolio chart measures **balance change**, including transfers and fees at the final point. The individual asset charts measure **unit price change**. The [portfolio tests](test/portfolio.test.mjs) check that the charts and holdings agree.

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

Next steps include filtering session activity, modeling concurrent deposits and restoring the same balances after a restart.

## License

Copyright 2026 Kodofi contributors. Distributed under the [Apache License 2.0](LICENSE). The offline build includes the license texts for [uqr](https://github.com/unjs/uqr) (MIT) and [jsQR](https://github.com/cozmo/jsQR) (Apache 2.0).
