# Developing Kodofi

[Wallet guide](wallet-guide.md) · [Wallet review and testing gaps](wallet-review.md) · [Repository overview](../README.md)

The browser app uses vanilla TypeScript, HTML and CSS. [The build script](../scripts/build.mjs) bundles the app with esbuild. Use only disposable test accounts. The app has no mainnet transfer flow.

## Run locally

Use Node.js 22.19 or a recent Node.js 24 release. The only build tools are TypeScript and esbuild.

```sh
git clone https://github.com/ezurumelijah/Kodofi.git
cd Kodofi
npm ci --ignore-scripts
npm run verify
```

Open `dist/index.html` in a browser. Live network data requires internet access. Open the separate recovery tool directly from disk for offline use. For browser extensions and consistent local wallet storage, use the [HTTPS deployment](https://ezurumelijah.github.io/Kodofi/#wallet) or serve the build locally with `python3 -m http.server 8080 --bind 127.0.0.1 --directory dist` and open [localhost](http://127.0.0.1:8080/#wallet). Only the optional WalletConnect connection needs a public [Reown Project ID](#configure-walletconnect). Run `npm test` to run the offline test suite. The [workflow](../.github/workflows/verify.yml) type-checks, tests and builds pull requests. Successful builds on the original repository's main branch publish Kodofi to GitHub Pages.

After building, run `npm run test:browser` with Google Chrome installed. Playwright Core opens isolated Chrome profiles and serves the built page from a test fixture. The [mobile tests](../test/mobile.browser.mjs) simulate providers and wallet approvals. The [recovery tests](../test/recovery.browser.mjs) use disposable accounts in separate profiles. GitHub Actions also runs recovery across Chrome, Firefox and WebKit before publishing. See the [wallet review and phone checklist](wallet-review.md) for what still requires a physical device.

To repeat the cross-browser recovery checks locally with Chrome already installed, run `./node_modules/.bin/playwright-core install firefox webkit` followed by `KODOFI_RECOVERY_BROWSERS=chrome,firefox,webkit npm run test:browser`.

### Browser policy

[The build](../scripts/build.mjs) generates the content security policy from the bundled script, CSS and optional WalletConnect file. The browser checks the SDK’s integrity on demand. Publish the HTML and SDK together. When adding a network or market data source, review the disclosure in the wallet and add only the required origins to the policy. Open Kodofi in its own tab. The wallet does not start inside a frame.

### Configure WalletConnect

1. Create a project in the [Reown dashboard](https://dashboard.reown.com/). Add the deployment origin to the [relay allowlist](https://docs.reown.com/cloud/relay). For this repository use `https://ezurumelijah.github.io` without the repository path. The public Project ID is visible in the browser. Never put a secret key in this setting.
2. In **Settings → Secrets and variables → Actions → Variables**, add the repository variable `WALLETCONNECT_PROJECT_ID` with the 32-character hex Project ID. Run **Actions → Verify and publish → Run workflow** on `main`. The next successful deployment uses this ID automatically.
3. For a local build, run `WALLETCONNECT_PROJECT_ID=your_public_project_id npm run build` and serve the full `dist` directory on localhost. WalletConnect requires HTTPS or localhost and internet access. On an unconfigured deployment you can also supply the ID from the WalletConnect panel for the current tab. Reload to clear it.

## Offline development example

The original [offline payment example](offline-example.md) is available separately with `npm run example:offline`. It writes to `offline/` and is excluded from GitHub Pages. The public wallet does not read simulated balances or receipts.

## Navigation and signing state

[The router](../src/app.ts) has three tabs. Wallet contains market prices, Send, Receive, Scan tokens, activity and transaction lookup. Swap uses Ethereum Sepolia. Charts compares historical prices and calculates profit and loss for manual entries.

[Wallet navigation](../src/testnet-ui.ts) keeps external sessions in tab memory by network. Switching clears addresses, activity, drafts, quotes and monitoring from the previous view. Returning checks account access and the network before restoring the signer. WalletConnect lists and disconnects pairings for the selected network. Changing networks or opening transaction details, Charts or Scan tokens locks local wallets. A pending wallet prompt can outlive a form. Check its status before trying again.

The router keeps the selected address, transfer details and transaction ID out of navigation URLs. A direct link to `#transaction` opens an empty lookup. An activity row passes its network and ID to the lookup in memory. Returning from that record restores keyboard focus to the activity heading and preserves filters. The public address clipboard button validates locally and waits for a separate lookup action. The bell keeps notifications for this tab, including IDs returned after leaving Send or Swap. [Unresolved submissions](../src/submissions.ts) retain only validated public IDs, network, operation and time in session storage. Restoring ignores any stored status and waits for a click before looking up a transaction. Storage is scoped to the origin and tab. It can be unavailable, and the browser can restore a session. IDs expire after 24 hours and are pruned on read or write. Wallet reads the active address’s native balance and activity independently. Disconnecting or changing the address cancels both requests.

## Networks and wallet connections

| Network | Optional browser wallet | Balance and transaction data | Explorer |
| --- | --- | --- | --- |
| Ethereum Sepolia | Injected [EIP-1193](https://eips.ethereum.org/EIPS/eip-1193) wallet set to Sepolia or [WalletConnect](wallet-guide.md#walletconnect) | [PublicNode](https://ethereum-sepolia.publicnode.com) and [dRPC](https://sepolia.drpc.org) for backup balance and transaction reads | [Blockscout](https://eth-sepolia.blockscout.com/) |
| BNB Smart Chain Testnet | Injected wallet or WalletConnect on chain ID 97 | [BNB Chain RPC](https://docs.bnbchain.org/bnb-smart-chain/developers/json_rpc/json-rpc-endpoint/) for native balances, blocks, fees and receipts | [BscScan Testnet](https://testnet.bscscan.com/) |
| Solana Devnet | [Solana Wallet Standard](wallet-guide.md#solana-wallets) or [WalletConnect](wallet-guide.md#walletconnect) with Devnet signing | [Devnet RPC](https://solana.com/docs/references/clusters) for balances, fees and [signature status](https://solana.com/docs/rpc/http/getsignaturestatuses) | [Solana Explorer](https://explorer.solana.com/?cluster=devnet) |
| Bitcoin Signet | [UniSat](https://docs.unisat.io/developer-support/open-api-documentation/unisat-wallet/supported-chains) set to Signet | [Blockstream Esplora](https://github.com/Blockstream/esplora/blob/master/API.md) for confirmed satoshis and block confirmations | [Blockstream](https://blockstream.info/signet/) |

**Connect wallet** opens the chooser. Selecting an extension requests a public account. Creating or unlocking a local wallet works without an extension. The Wallet overview checks a connected account automatically. A Receive click can reuse an unambiguous MetaMask provider after checking the existing permission with `eth_accounts` and the selected chain. An opt-out flag in session storage prevents automatic reconnection after Disconnect. Paste a public address in Wallet or a transaction identifier in Wallet → Look up a transaction. The [reader](../src/testnets.ts) checks the endpoint's chain ID or genesis hash before sending the identifier to the provider. Signet shares its address format with other Bitcoin test networks. Solana public keys also work across clusters. Always check the selected network.

[Wallet reads](../src/wallet-reads.ts) can retry once on a transport failure, timeout or selected HTTP errors. The backup repeats the chain check before receiving a public address or transaction ID. Sepolia uses dRPC and BNB uses a second BNB Chain endpoint. A network mismatch, malformed result or cancellation stops the lookup. Signing, simulation, submission and history queries use their original providers.

Results are snapshots. The larger balance rounds to six decimal places when needed, with the exact base units beneath it. A confirmed transaction can still have failed execution. A missing result can mean the provider lacks that history. Public endpoints may rate-limit requests and test networks may reset.

Testnet queries require internet access. For WalletConnect and local ETH, BNB, SOL and USDC transfers, fee checks and simulations share transaction details with PublicNode, BNB Chain or Solana Devnet. Signet requests the sender’s outputs and previous transactions from Blockstream and submits the signed transfer there. The selected provider receives the public identifier and connection metadata. Opening an explorer includes that identifier in its URL. Kodofi keeps public lookups out of persistent storage. The encrypted local wallet stays in IndexedDB. **Disconnect** releases Kodofi's local connection. Manage lasting site permissions in the extension. Never paste private keys or recovery phrases.

The [network tests](../test/testnets.test.mjs) and [wallet tests](../test/wallets.test.mjs) use deterministic responses and simulated providers so CI runs without internet access to blockchains, extensions or secrets.

The [connection module](../src/walletconnect.ts) uses [WalletConnect Sign Client](https://docs.reown.com/advanced/api/sign/dapp-usage). Pairing contacts WalletConnect services and shares app metadata with the wallet. The SDK loads on demand and keeps its session store in memory. Each pairing requests a single method on one network. On Sepolia and BNB Smart Chain Testnet, `eth_sendTransaction` asks the wallet to approve and submit. On Devnet, `solana_signTransaction` asks for a signature. Kodofi verifies the signature and reviewed message before submitting to Devnet. The [Devnet tests](../test/devnet.test.mjs) cover both signed transaction and detached signature replies.

Kodofi uses [MetaMask’s mobile app link](https://docs.metamask.com/metamask-connect/evm/guides/metamask-exclusive/use-deeplinks/). The link always opens the public deployment with the wallet chooser open. Enter transfer details inside the app. Local passwords, accounts and payment drafts stay in the original browser.

## Local storage and recovery

The [vault](../src/vault.ts) saves an encrypted record in IndexedDB. The backup contains the same versioned record. Web Crypto uses [PBKDF2-HMAC-SHA-256](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) with 600,000 iterations and a random 16-byte salt to derive an AES-256 key. [AES-GCM](https://developer.mozilla.org/en-US/docs/Web/API/AesGcmParams) uses a fresh 12-byte IV. The hosted wallet imports only encrypted Kodofi JSON files. It has no phrase or private key field.

The [local signer](../src/local-wallet.ts) decrypts keys for one approval and clears its temporary byte buffer before submission. JavaScript cannot guarantee complete memory erasure. This design relies on the browser, extensions and code served from the same origin. Other pages on the same origin share access to browser storage. Clearing site data or closing a private session can remove the wallet. Keep a backup and test recovery before relying on it. The [vault tests](../test/vault.test.mjs) cover recovery, tampering, lock expiry and local signing with intercepted submissions.

The [offline implementation](../src/mnemonic.ts) supports one [BIP39](https://bips.dev/39/) account without an additional passphrase. It uses `m/44'/60'/0'/0/0` for both Ethereum and BNB Smart Chain, `m/44'/501'/0'/0'` for Solana with SLIP-0010 and [BIP84](https://bips.dev/84/) `m/84'/1'/0'/0/0` for Bitcoin Signet. The file contains the encrypted keys only. The page clears inputs on hiding or after five minutes of inactivity. A content security policy blocks network requests. JavaScript cannot guarantee complete memory erasure. Existing three-key backups already cover BNB. Ethereum and BNB use the same address and have separate network balances and nonces.

## Balances and activity

The [activity reader](../src/activity.ts) checks each provider's network before sharing the address. It puts pending entries first and orders dated activity from newest to oldest. This is a recent snapshot. It can differ from an explorer's complete history.

| Network | What the activity row means |
| --- | --- |
| Ethereum Sepolia | [Blockscout](https://docs.blockscout.com/api-reference/get-address-transactions) lists transactions involving the address. Successful transfers show the ETH value before gas. Failed and pending rows have no settled amount. |
| BNB Smart Chain Testnet | A batch reads the latest 32 blocks and checks matching direct transactions against receipts. [BNB tests](../test/bnb.test.mjs) cover shuffled responses, failed execution and mismatched block hashes. Each scan covers up to 32 blocks. The cursor resumes within a busy block after checking its hash. The window can miss transfers between refreshes. |
| Solana Devnet | [Solana RPC](https://solana.com/docs/rpc/http/getsignaturesforaddress) lists signatures referencing the account. Open a row to check execution, fees and any supported direct SOL or USDC transfer. |
| Bitcoin Signet | [Blockstream](https://github.com/Blockstream/esplora/blob/master/API.md) returns inputs and outputs. The net change equals outputs to the tracked address minus inputs spent from it. A pending change is excluded from the confirmed balance. |

Activity uses Blockscout’s address cursor, Solana's previous signature or the last confirmed Signet transaction to fetch older pages on demand. BNB steps back through blocks. The list removes duplicates and keeps previously loaded pages across overlapping updates. Refresh failures leave a visible warning. Receive monitoring still checks only ten recent transactions per poll.

The [activity tests](../test/activity.test.mjs) cover chain identity checks, integer amounts, failed transfers and unavailable history. Wallet refreshes connected balances and the selected network’s activity every minute while visible. Manual address lookups run on demand.

[Total assets and allocation](../src/holdings.ts) use one account per connected network. Wallet rechecks inactive sessions before reading balances and discards obsolete results. Only native balances and [supported USDC deployments](wallet-guide.md#send-test-usdc) count. The reader adds USDC base units across networks, uses prices with up to eight decimal places, then rounds each position to cents. Shares distribute remaining tenths of a percent by largest remainder. An unavailable balance or a missing price for a positive holding suppresses the total. [Tests](../test/holdings.test.mjs) cover multiple networks, fractional prices and missing data.

The [scanner](../src/tokens.ts) uses listed contract addresses and up to 12 contracts you add for this tab. Base and OP also check up to 100 inbound transfer logs in the latest 200 blocks for up to five other contracts each. Ethereum Sepolia requires a contract filter at the configured provider. This limited search can miss tokens. Unverified contracts are excluded from totals regardless of the symbol they claim. Scanning cannot request a signature or enable transfers on these networks. Use **Clear scan** to forget this list.

The [Wallet price reader](../src/spot.ts) requests ETH, SOL, BTC, BNB and USDC in one [CoinGecko request](https://docs.coingecko.com/reference/simple-price) each minute while the overview is visible. It retries missing or invalid assets individually with [CoinPaprika](https://docs.coinpaprika.com/api-reference/tickers/get-ticker-for-a-specific-coin). It rejects timestamps older than ten minutes or over 90 seconds ahead. Requests omit credentials, referrers, balances and addresses. A pricing outage leaves wallet operations available.

[Charts](https://ezurumelijah.github.io/Kodofi/#prices) requests [tickers](https://docs.cdp.coinbase.com/api-reference/exchange-api/rest-api/products/get-product-ticker) and [candles](https://docs.cdp.coinbase.com/api-reference/exchange-api/rest-api/products/get-product-candles) from Coinbase Exchange for BTC, ETH, SOL, BNB and AVAX while the page is visible. The [price reader](../src/markets.ts) checks timestamps and coverage. A missing or stale price for a holding prevents a combined estimate.

## QR formats and monitoring

| Network | QR format | What the monitor checks |
| --- | --- | --- |
| Ethereum Sepolia | [ERC-681](https://eips.ethereum.org/EIPS/eip-681) with chain ID `11155111` | A successful incoming ETH transfer with matching recipient, amount and block across Blockscout and PublicNode. |
| BNB Smart Chain Testnet | ERC-681 with chain ID `97` | A direct incoming BNB transfer matched to its receipt within the 32-block window. |
| Solana Devnet | [Solana Pay](https://solana.com/developers/docs/tools/solana-pay/quickstart/transfer-requests) with a Devnet label | A confirmed or finalized transaction with one direct native SOL transfer to the account. |
| Bitcoin Signet | [Bitcoin URI](https://bips.dev/321/) with a Signet label | A confirmed net increase for the connected address after subtracting its spent inputs. |

Busy accounts, delayed indexing and complex transactions can cause missed credits. Use the explorer to verify any missing payment. The [tests](../test/receive.test.mjs) decode QR images and check failed, unrelated, duplicate and older transactions using offline fixtures.

## Transfer verification

### Bitcoin Signet

The [Signet module](../src/signet.ts) uses [Esplora](https://github.com/Blockstream/esplora/blob/master/API.md) to check network identity and select up to eight confirmed inputs, largest first. It checks each previous transaction’s ID, output address and amount, then checks that the inputs are still unspent before signing. The fee uses a conservative size estimate at a fixed 2 sat/vB. Change under 546 sats is included in the displayed fee. This policy can be too low for current network conditions. The [Signet tests](../test/signet.test.mjs) decode locally signed transactions with intercepted submissions.

### Solana Devnet

The [Devnet module](../src/devnet.ts) builds a single native transfer in integer lamports using Solana Kit. It obtains a signature locally or from the connected wallet, checks that the signed message matches the review and verifies the signature. Kodofi checks the network again before [submitting with preflight enabled](https://solana.com/docs/rpc/http/sendtransaction). A lost response starts tracking the signed transaction without resubmitting it.

When the provider returns a confirmed or finalized record, Kodofi checks its signature, slot and execution result. Receipts show the actual fee and commitment. Payment details are shown for a direct SOL transfer or a supported USDC transfer. The [Devnet tests](../test/devnet.test.mjs) use temporary signing keys and simulated network responses. They cover altered messages, invalid signatures, expired reviews, account changes and lost responses.

### Ethereum Sepolia and BNB Smart Chain Testnet

The [transfer module](../src/sepolia.ts) uses integer wei, a gas estimate and [EIP-1559](https://eips.ethereum.org/EIPS/eip-1559) fee fields. The proposed fee cap per gas is twice the next base fee plus the suggested priority fee. The maximum total includes that cap times the gas limit. Wallet edits can change the final cost. Reviews expire after 90 seconds and can trigger only one wallet request. The account, balance and selected chain ID are checked again before the request. BNB allows a zero base fee when the priority fee is positive.

Changing accounts or leaving the page cancels the active form. Resolve any open wallet prompt in the wallet. The local signer uses the pending account nonce and rechecks the selected chain ID before broadcasting through PublicNode or BNB Chain. If the submission response is lost, Kodofi tracks the locally computed hash. If the wallet returns an error without a clear rejection or transaction hash, check wallet activity before retrying. Kodofi never resubmits automatically.

For mined Sepolia and BNB transactions, Kodofi checks the transaction against the receipt and reports the actual fee from gas used and effective gas price. A failed receipt identifies the attempted amount separately. [Tests](../test/sepolia.test.mjs) use a simulated wallet and cover account changes, rejection, duplicate clicks, quote expiry and uncertain responses.

### Sepolia swaps

The [swap module](../src/swap.ts) queries four Uniswap v3 pool fee tiers at the same block using [QuoterV2](https://github.com/Uniswap/v3-periphery/blob/main/contracts/interfaces/IQuoterV2.sol). It selects the highest quoted output before network costs. The [Sepolia contracts](https://developers.uniswap.org/docs/protocols/v3/deployments/v3-ethereum-deployments) are fixed in code. The router receives a locally encoded, single-pool swap with a minimum output and deadline. ETH uses WETH inside the router. Any unwrapping sends ETH to the connected account.

After 400 ms without an edit, Swap requests a quote for the amount and direction without sending a wallet address. Editing the amount, reversing direction or leaving Swap cancels the previous request and clears the review checkbox. On-chain permissions persist. Quotes last 60 seconds. The swap deadline is two minutes after quote expiry. Each [USDC allowance](https://eips.ethereum.org/EIPS/eip-20) change requires a separate review. Review checks the account and chain through the connected wallet. PublicNode must also report Sepolia before it receives the public address or trade details for balance, allowance, gas and simulation checks. Kodofi repeats the identity, balance, allowance and simulation checks before sending a single request to the signer. A failed review keeps the unexpired estimate visible and requires a new review. A receipt must match the reviewed account, destination, value and input data. The [swap tests](../test/swap.test.mjs) use mocked providers and intercept local broadcasts.

[Swap comparisons](../src/swap-prices.ts) use both USD prices and the selected pool's pre-trade [slot0](https://github.com/Uniswap/v3-core/blob/main/contracts/interfaces/pool/IUniswapV3PoolState.sol) at the quote block. The reference never changes the transaction. Kodofi compares the executable output with a fee-adjusted fill at the starting price. A 5% absolute difference from the market reference, 2% displayed pool impact or an unavailable comparison requires separate acknowledgement for approvals and trades. These are interface warning thresholds. The router minimum still uses 0.5% slippage.

[Receipt checks](../src/swap-receipt.ts) match the configured USDC contract, sender, transaction and block. Permission changes must emit an Approval for the router with the exact reviewed allowance. **Review swap** then fetches a new quote and rechecks the allowance without requesting a signature. ETH to USDC uses the transfer to the sender. USDC to ETH requires both the outgoing USDC and the [native ETH transfer](https://eips.ethereum.org/EIPS/eip-7708) from the router to the sender. A wrapped token withdrawal alone cannot establish the ETH credit. Swap confirmation checks the reviewed minimum output and exact input. If a receipt lacks the necessary events, use the explorer to check the result. Wallet shows verified amounts before gas in recent activity, transaction details and CSV exports. Approvals have a separate column.

## What shipped in v1.4–v1.7

| Version | What to try |
| --- | --- |
| v1.4 | [Check a transfer](wallet-guide.md#transfer-review) for excessive fees, a lookalike recipient or a failed simulation before approval. |
| v1.5 | [View charts and calculate unrealized P/L](wallet-guide.md#prices-and-holdings) with live USD prices. |
| v1.6 | [Scan tokens](wallet-guide.md#token-scanner) across three EVM networks and add contracts by address. |
| v1.7 | [Create or recover a disposable test phrase](wallet-guide.md#offline-recovery-tool), or re-encrypt an existing backup offline. |

## Scope and next steps

The next priorities are testing MetaMask, Phantom, Solflare and WalletConnect on physical Android and iOS devices, verifying funded test transfers and swaps and obtaining an independent security review. There is no mainnet transfer flow.

## License

Copyright 2026 Kodofi contributors. Kodofi’s original code is distributed under the [Apache License 2.0](../LICENSE).

The optional WalletConnect SDK has a separate [WalletConnect Community License](https://github.com/WalletConnect/walletconnect-monorepo/blob/v2.0/LICENSE.md). See the [distributed license texts](https://ezurumelijah.github.io/Kodofi/walletconnect-notices.txt) before redistributing or deploying the SDK commercially.

Portions © 2025 Reown, Inc. All Rights Reserved

The recovery file includes MIT license texts for [@scure/bip39](https://github.com/paulmillr/scure-bip39), [@scure/bip32](https://github.com/paulmillr/scure-bip32) and [micro-key-producer](https://github.com/paulmillr/micro-key-producer). The wallet build includes license texts for [uqr](https://github.com/unjs/uqr), [@scure/base](https://github.com/paulmillr/scure-base), [@noble/hashes](https://github.com/paulmillr/noble-hashes), [Solana Kit](https://github.com/anza-xyz/kit), [micro-eth-signer](https://github.com/paulmillr/micro-eth-signer), [@scure/btc-signer](https://github.com/paulmillr/scure-btc-signer), micro-packed, @noble/curves and @noble/ciphers (MIT), plus [jsQR](https://github.com/cozmo/jsQR), [Solana System Program](https://github.com/solana-program/system), [Solana Token Program](https://github.com/solana-program/token) and [Wallet Standard](https://github.com/wallet-standard/wallet-standard) (Apache 2.0).
