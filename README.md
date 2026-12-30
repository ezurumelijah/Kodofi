# Kodofi · Multichain Crypto Wallet

[**Open Kodofi**](https://ezurumelijah.github.io/Kodofi/) · [**Try the portfolio**](https://ezurumelijah.github.io/Kodofi/#portfolio) · [Connect or create a wallet](#connect-or-create-a-wallet) · [How it works](#how-it-works) · [Receive](#receive-test-assets) · [Send BTC](#send-test-btc-on-signet) · [Send USDC](#send-test-usdc) · [Send SOL](#send-test-sol-on-devnet) · [Send ETH](#send-test-eth-on-sepolia) · [Offline demo](#offline-demo) · [Tests](test) · [Build status](https://github.com/ezurumelijah/Kodofi/actions/workflows/verify.yml)

Kodofi tracks balances and transactions across Ethereum Sepolia, Solana Devnet and Bitcoin Signet. Share a connected account’s receive address or QR and watch for incoming test ETH, SOL or BTC. Review fees and send test ETH, SOL, BTC and USDC. Save recipients by network and search or export recent portfolio activity.

**v1.3 adds [Phantom and Solflare on mobile](#solana-wallets) and [WalletConnect](#walletconnect) on Solana Devnet.** Create an encrypted test wallet in Kodofi or use a browser extension for compatible networks. You can also look up public addresses without a wallet. **Test networks only. The local wallet is unaudited. Never use it for real funds.** The separate **Demo** tab uses fictional assets and prices.

Built with **vanilla TypeScript, HTML and CSS**. The interface uses native DOM APIs and SVG. The project uses strict TypeScript, esbuild, the Node.js test runner and GitHub Actions.

[![Kodofi showing live testnet balances and recent activity filtered to confirmed transactions on three public example accounts](docs/portfolio.png)](https://ezurumelijah.github.io/Kodofi/#portfolio)

## Try it in a minute

1. Open [Portfolio](https://ezurumelijah.github.io/Kodofi/#portfolio) and select **Try public examples**. Kodofi reads three public accounts. No extension or signature is required.
2. In **Recent activity**, filter by network or status and select a row. **Wallet** opens the full transaction lookup. Compare it with **Open explorer**. Select **Back to portfolio** to return to your filters.
3. To follow your own account, open **Wallet**, select a network, paste a public address or connect a wallet, then choose **Check balance → Track in portfolio**.

## Connect or create a wallet

Open [Wallet](https://ezurumelijah.github.io/Kodofi/#testnets) and select **Connect wallet** on the Balance, Receive or Send screen.

### Solana wallets

Open [Solana Devnet → Connect wallet](https://ezurumelijah.github.io/Kodofi/?connect=solana). Enable Devnet in your wallet and use a test account.

| Where you start | How to connect | Where to continue |
| --- | --- | --- |
| Desktop browser with an extension | Select Phantom, Solflare or another detected Wallet Standard provider. Review the account request. | The same tab |
| Phone with Phantom or Solflare | Choose **Phantom** or **Solflare** under **Open in a wallet**. In the app, tap the wallet name to request access. If the app link fails, select **Copy Kodofi link** and paste it into the wallet's browser. | The browser inside the app |
| Browser with a separate wallet that supports WalletConnect on Devnet | Choose **WalletConnect** and approve the Devnet pairing. Support for this test network varies by wallet. | The original browser tab |

<p>
  <img src="docs/solana-mobile.png" width="315" alt="Mobile Chrome showing WalletConnect and links for Phantom and Solflare">
  <img src="docs/solana-choices.png" width="315" alt="Two simulated Devnet providers available to send and receive">
</p>

The [Phantom](https://docs.phantom.com/phantom-deeplinks/other-methods/browse) and [Solflare](https://docs.solflare.com/solflare/technical/deeplinks/other-methods/browse) links open a fixed Kodofi URL. Your transfer draft stays in the original tab. The new page opens the chooser and waits for a tap before requesting access. Choose **Check again** if your wallet is still loading.

The [wallet selector](src/wallets.ts) checks for Devnet and legacy transaction signing through Wallet Standard. **Read only** means the provider can share an address for balances and receiving. Sending requires a signing wallet. Check that the full address matches the one in your wallet before using it.

### WalletConnect

Pair a wallet from your browser on Ethereum Sepolia or Solana Devnet. The [public site](https://ezurumelijah.github.io/Kodofi/) is configured. A fork needs its own [Reown Project ID](#configure-walletconnect).

1. Select **Ethereum Sepolia** or **Solana Devnet**, then **Connect wallet → WalletConnect**. Scan the QR with the wallet on another device. On the same phone use **Copy pairing URI** if your wallet accepts pasted codes. Sepolia also offers shortcuts to MetaMask and Trust Wallet. Keep the pairing code private.
2. Verify the site, test network and account in the wallet, then approve and return to the **original browser tab**. Check the address. Kodofi uses the first approved account for the chosen network. You can send test ETH on Sepolia, test SOL on Devnet and test USDC on either.
3. Select **Manage wallets → WalletConnect** to pair another wallet. Select a row to switch. Only the active wallet receives transfer requests. Switching clears the draft and review. Reject any obsolete requests already open in your wallet.
4. Select **Disconnect** for one wallet or **Disconnect all paired wallets**. Changing networks, opening Transaction or leaving Wallet disconnects paired wallets. Sessions in Kodofi last at most an hour. Reloading loses the tab's sessions. Check your wallet's connected sites to revoke any outstanding permissions.

<img src="docs/walletconnect.png" width="315" alt="Two disposable WalletConnect clients paired on Sepolia with the second one active">

The [connection module](src/walletconnect.ts) uses [WalletConnect Sign Client](https://docs.reown.com/advanced/api/sign/dapp-usage). Pairing contacts WalletConnect services and shares app metadata with the wallet. The SDK loads on demand and keeps its session store in memory. Each pairing requests a single method on one network. On Sepolia, `eth_sendTransaction` asks the wallet to approve and submit. On Devnet, `solana_signTransaction` asks for a signature. Kodofi verifies the signature and reviewed message before submitting to Devnet. The [Devnet tests](test/devnet.test.mjs) cover both signed transaction and detached signature replies.

### MetaMask on mobile

1. In Chrome on your phone, choose **Ethereum Sepolia → Connect wallet → Open in MetaMask**. You can also [open Kodofi in MetaMask directly](https://link.metamask.io/dapp/ezurumelijah.github.io/Kodofi/?connect=metamask).
2. Unlock the MetaMask app. Check that the page is `ezurumelijah.github.io/Kodofi/`. If the chooser is closed, tap **Connect wallet**. Tap **MetaMask** in the chooser.
3. If prompted, switch to **Sepolia** and approve the test account. Look for the matching public address and **Disconnect**. Use **Check balance** to make a read-only lookup.

**For Open in MetaMask, stay inside MetaMask to use the connection.** Chrome and MetaMask have separate browser sessions. If the app does not open, choose **Copy Kodofi link** and paste it into the browser inside MetaMask. If the wallet is slow to appear, unlock the app and tap **Check again**. Never enter a MetaMask password or recovery phrase on the site.

Kodofi uses [MetaMask’s mobile app link](https://docs.metamask.com/metamask-connect/evm/guides/metamask-exclusive/use-deeplinks/). The link always opens the public deployment on the Balance screen. Enter transfer details inside the app. Local passwords, accounts and payment drafts stay in the original browser.

<img src="docs/metamask-mobile.png" width="315" alt="Mobile Chrome emulation showing Open in MetaMask and Copy Kodofi link">

### MetaMask on desktop

![Kodofi wallet chooser with a simulated MetaMask provider and local wallet options](docs/connect.png)

1. Unlock MetaMask in the same browser profile. Select **Ethereum Sepolia → Connect wallet → MetaMask** in Kodofi.
2. If prompted, select **Switch to Sepolia** and review the network change in MetaMask. You can also select Sepolia manually in the extension.
3. Approve the test account in MetaMask. An authorized account can reconnect without another popup. Look for its address and the **Disconnect** button in Kodofi.

If the extension is missing, check its access to the site and select **Check again**. If a request is pending, open MetaMask from the browser toolbar. Kodofi [discovers providers](src/wallets.ts) using [EIP-6963](https://eips.ethereum.org/EIPS/eip-6963) and injected providers. The [network switch](https://eips.ethereum.org/EIPS/eip-3326) runs only after you choose it. An extension keeps its own keys. Never enter your extension password or recovery phrase in Kodofi.

### Local test wallet and recovery

1. Select **Create test wallet** and choose a unique password of at least 12 characters. Kodofi generates fresh test accounts for Ethereum Sepolia, Solana Devnet and Bitcoin Signet. They start without funds.
2. Choose **Download encrypted backup** and keep the JSON file and password separately. **Recovery requires both.** There is no password reset. You can download the encrypted file again from **Connect wallet** while the wallet is locked.
3. Select **Use on Sepolia**, **Use on Devnet** or **Use on Signet**. Check the address before receiving test assets. For Bitcoin signing, use the local wallet on Signet.
4. Select **Lock wallet** when done. The session locks after five minutes of inactivity, when changing networks, opening Transaction, leaving Wallet or reloading. To reconnect, select **Connect wallet → Unlock test wallet**. Each local send requires the password again.
5. Select **Connect wallet → Check or restore backup**, choose the JSON file and enter its password. Compare the three public addresses with your records. **Back to wallets** leaves storage unchanged. **Restore as new account** saves the encrypted record. If the same backup is already here, Kodofi shows the matching account number and leaves it locked.
6. Choose **Switch account → Create another account** or select an existing account and unlock it. Switching locks the previous account and clears its transfer review. The original v1.0 wallet stays available as Account 1.

<img src="docs/recovery.png" width="315" alt="A disposable backup showing the Sepolia, Devnet and Signet addresses before saving">

**Save one encrypted backup per account.** Each account has three independent keys. The selected account's file contains just those keys. Account numbers are local to this browser and can differ after a restore. Match the public addresses to identify a restored account.

The [vault](src/vault.ts) saves an encrypted record in IndexedDB. The backup contains the same versioned record. Web Crypto uses [PBKDF2-HMAC-SHA-256](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) with 600,000 iterations and a random 16-byte salt to derive an AES-256 key. [AES-GCM](https://developer.mozilla.org/en-US/docs/Web/API/AesGcmParams) uses a fresh 12-byte IV. Kodofi accepts only its encrypted backup format. It has no seed phrase or raw private key import.

The [local signer](src/local-wallet.ts) decrypts keys for one approval and clears its temporary byte buffer before submission. JavaScript cannot guarantee complete memory erasure. This design relies on the browser, extensions and code served from the same origin. Other pages on the same origin share access to browser storage. Clearing site data or closing a private session can remove the wallet. Keep a backup and test recovery before relying on it. The [vault tests](test/vault.test.mjs) cover recovery, tampering, lock expiry and local signing with intercepted submissions.

## Live portfolio and account history

The portfolio tracks one public address per network. **Refresh all** requests fresh balances and up to ten recent transactions per account. Each card shows the exact native balance and the local time of the check. The three assets have separate totals. A failed request shows an error and leaves the other results available.

Search by full or partial transaction ID, network, native asset, status or activity. Combine search with network and status filters. **Export CSV** downloads all matching loaded rows, including those beyond the current page, with UTC timestamps and exact native amounts where available. The export includes public transaction IDs. Token transfers can appear as contract calls or generic transactions. Open the record to check a supported USDC receipt.

The [activity reader](src/activity.ts) checks each provider's network before sharing the address. It puts pending entries first and orders dated activity from newest to oldest. This is a recent snapshot. It can differ from an explorer's complete history.

| Network | What the activity row means |
| --- | --- |
| Ethereum Sepolia | [Blockscout](https://docs.blockscout.com/api-reference/get-address-transactions) lists transactions involving the address. Successful transfers show the ETH value before gas. Failed and pending rows have no settled amount. |
| Solana Devnet | [Solana RPC](https://solana.com/docs/rpc/http/getsignaturesforaddress) lists signatures referencing the account. Open a row to check execution, fees and any supported direct SOL or USDC transfer. |
| Bitcoin Signet | [Blockstream](https://github.com/Blockstream/esplora/blob/master/API.md) returns inputs and outputs. The net change equals outputs to the tracked address minus inputs spent from it. A pending change is excluded from the confirmed balance. |

Tracking is watch-only. Moving to **Portfolio** releases the wallet connection and keeps the chosen public address in memory. The portfolio stays available while you switch between **Wallet** and **Portfolio**. Use **Remove** for one address or **Clear portfolio** for all three. Reloading, leaving the app or opening **Demo**, **Demo history** or **Simulator** clears the portfolio. The [activity tests](test/activity.test.mjs) cover network checks, integer amounts, failed transfers and unavailable history.

## How it works

[![A finalized Solana Devnet transaction, its slot, actual fee and downloadable receipt](docs/testnets.png)](https://ezurumelijah.github.io/Kodofi/)

| Network | Optional browser wallet | Balance and transaction data | Explorer |
| --- | --- | --- | --- |
| Ethereum Sepolia | Injected [EIP-1193](https://eips.ethereum.org/EIPS/eip-1193) wallet set to Sepolia or [WalletConnect](#walletconnect) | [PublicNode](https://ethereum-sepolia.publicnode.com) for wei, receipt outcome and block confirmations | [Blockscout](https://eth-sepolia.blockscout.com/) |
| Solana Devnet | [Solana Wallet Standard](#solana-wallets) or [WalletConnect](#walletconnect) with Devnet signing | [Devnet RPC](https://solana.com/docs/references/clusters) for balances, fees and [signature status](https://solana.com/docs/rpc/http/getsignaturestatuses) | [Solana Explorer](https://explorer.solana.com/?cluster=devnet) |
| Bitcoin Signet | [UniSat](https://docs.unisat.io/developer-support/open-api-documentation/unisat-wallet/supported-chains) set to Signet | [Blockstream Esplora](https://github.com/Blockstream/esplora/blob/master/API.md) for confirmed satoshis and block confirmations | [Blockstream](https://blockstream.info/signet/) |

**Connect wallet** opens the chooser. Selecting an extension requests a public account. Creating or unlocking a local wallet works without an extension. **Check balance** starts the lookup. You can also paste a public address or transaction identifier. The [reader](src/testnets.ts) checks the endpoint's chain ID or genesis hash before sending the identifier to the provider. Signet shares its address format with other Bitcoin test networks. Solana public keys also work across clusters. Always check the selected network.

Results are snapshots. The larger balance rounds to six decimal places when needed, with the exact base units beneath it. A confirmed transaction can still have failed execution. A missing result can mean the provider lacks that history. Public endpoints may rate-limit requests and test networks may reset.

Testnet queries require internet access. For WalletConnect and local ETH, SOL and USDC transfers, fee checks share transaction details with PublicNode or Solana Devnet. Signet requests the sender’s outputs and previous transactions from Blockstream and submits the signed transfer there. The selected provider receives the public identifier and connection metadata. Opening an explorer includes that identifier in its URL. Kodofi keeps public lookups out of persistent storage and demo receipts. The encrypted local wallet stays in IndexedDB. Changing networks or leaving Wallet cancels its pending lookup and clears the active connection. Accounts explicitly added to Portfolio follow the tracking rules above. **Disconnect** releases Kodofi's local connection. Manage lasting site permissions in the extension. Never paste private keys or recovery phrases.

The [network tests](test/testnets.test.mjs) and [wallet tests](test/wallets.test.mjs) use deterministic responses and simulated providers so CI runs without internet access to blockchains, extensions or secrets.

## Receive test assets

1. Open [Wallet](https://ezurumelijah.github.io/Kodofi/), choose the test network and select **Receive**. Use the local wallet or connect a compatible Ethereum, Solana or UniSat wallet. Receiving requires no signature.
2. Check the full address against the intended test account. Select **Watch for transfers** before sending and wait for the starting block or slot to appear.
3. Choose **Copy address** or **Save QR**. The PNG includes the test network name. **Verify the network and recipient in the sending wallet.** A copied address alone does not select a network.
4. Keep Receive open. Select a detected credit to look up the transaction or use **Explorer** to check the account independently. A transaction ID can also be pasted into **Wallet → Transaction**.

![Solana Devnet receive screen before a public account is shared](docs/receive.png)

| Network | QR format | What the monitor checks |
| --- | --- | --- |
| Ethereum Sepolia | [ERC-681](https://eips.ethereum.org/EIPS/eip-681) with chain ID `11155111` | A successful incoming ETH transfer with matching recipient, amount and block across Blockscout and PublicNode. |
| Solana Devnet | [Solana Pay](https://solana.com/developers/docs/tools/solana-pay/quickstart/transfer-requests) with a Devnet label | A confirmed or finalized transaction with one direct native SOL transfer to the account. |
| Bitcoin Signet | [Bitcoin URI](https://bips.dev/321/) with a Signet label | A confirmed net increase for the connected address after subtracting its spent inputs. |

Solana and Bitcoin labels cannot force a network selection. Wallet support for payment URIs varies. The [QR generator](src/qr.ts) runs locally and keeps these requests separate from the fictional addresses in **Demo**.

The [monitor](src/receive.ts) checks up to ten recent records every 15 seconds for blocks or slots after the starting point. Checks pause after a match, an unavailable history request or 24 attempts. **Resume checks** keeps the same starting point. Changing accounts or networks, closing the page or leaving Receive clears the QR and ends monitoring. The connected account can receive funds independently of these checks.

Busy accounts, delayed indexing and complex transactions can cause missed credits. Use the explorer to verify any missing payment. The [tests](test/receive.test.mjs) decode QR images and check failed, unrelated, duplicate and older transactions using offline fixtures.

## Recipients and transfer updates

In **Wallet → Send**, select **Address book**. Save a name and a public wallet address, then select the recipient. Verify the full address before signing. **Remove → Confirm** deletes the saved recipient. Names and addresses are stored unencrypted in this browser, separately for each test network. Wallet backups exclude these contacts.

**Wallet → Updates** shows the latest status for up to 20 transfers in this tab. It records submissions, updates from the open transaction tracker and incoming native transfers detected while **Watch for transfers** is running. Select a row to check its transaction again. If you leave Send during a wallet prompt, check Updates for a late ID. Kodofi keeps the original review in tab memory with that update. **Review mismatch** or **Receipt unavailable** means you should check the explorer before retrying. **Clear updates**, reloading or visiting Demo clears the list. Monitoring stops when you leave the relevant screen. No push notification permission is required.

## Send test BTC on Signet

1. Choose **Bitcoin Signet → Send** and unlock a local Kodofi account with confirmed test BTC. UniSat supports receiving and lookup only.
2. Enter a Signet recipient and at least 546 satoshis (0.00000546 BTC). Signet and other Bitcoin test networks share address formats. Confirm the network with the recipient.
3. Select **Estimate fee & review**. Check the recipient, input count, change returned to the sender, fee and total before entering the password. The review expires after 90 seconds.
4. Select **Sign & send test BTC**. Keep the transaction ID. If submission is uncertain, check the ID in Blockstream before trying again.

The [Signet module](src/signet.ts) uses [Esplora](https://github.com/Blockstream/esplora/blob/master/API.md) to check network identity and select up to eight confirmed inputs, largest first. It checks each previous transaction’s ID, output address and amount, then checks that the inputs are still unspent before signing. The fee uses a conservative size estimate at a fixed 2 sat/vB. Change under 546 sats is included in the displayed fee. This policy can be too low for current network conditions. The [Signet tests](test/signet.test.mjs) decode locally signed transactions with intercepted submissions.

## Send test USDC

Kodofi supports the two [test USDC deployments listed by Circle](https://developers.circle.com/stablecoins/usdc-contract-addresses). Verify the network before using a test wallet. Never send assets to the contract or mint.

| Test network | Token identifier | Native asset for fees |
| --- | --- | --- |
| Ethereum Sepolia · [ERC-20](https://eips.ethereum.org/EIPS/eip-20) | `0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238` | Test ETH |
| Solana Devnet · [SPL Token](https://solana.com/docs/tokens/basics/transfer-tokens) | `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU` | Test SOL |

1. Choose **Balance → Check balance → Check USDC** to read the token balance. **Try example** also works for read-only checks. Devnet uses the owner's associated token account.
2. To receive, copy your public wallet address from **Receive**. The receive QR and incoming monitor cover native assets only.
3. Choose **Send → USDC**, enter a recipient wallet and amount with up to six decimal places, then review the token amount and native fees. On Devnet, creating a missing recipient token account requires additional SOL for rent. The review lists that cost separately. Sepolia includes a 20% gas limit buffer on USDC calls.
4. Approve in Kodofi or the connected extension. Check the transaction result before retrying. The [token code](src/usdc.ts) restricts sends to the listed deployments. Sepolia receipts check the transfer event. Devnet uses a checked transfer and verifies the associated accounts when reading the receipt.

![Test USDC review on Sepolia with an ephemeral local wallet and simulated network responses](docs/usdc-review.png)

## Send test SOL on Devnet

1. Choose **Solana Devnet → Send → SOL** in [Wallet](https://ezurumelijah.github.io/Kodofi/). Use a local account with test SOL or connect a [Solana wallet](#solana-wallets) with test SOL and Devnet enabled. Older connections that only share a public key can check balances and show a receive address.
2. Enter another standard Solana wallet address you control and an amount in test SOL. **Estimate fee & review** checks the sender balance, recipient account, rent requirements and [network fee](https://solana.com/docs/rpc/http/getfeeformessage).
3. Check the recipient, amount, fee and total. For a local account enter the Kodofi password and select **Sign & send test SOL**. For an external account, continue to the selected wallet and verify the request again before signing. The review expires after 60 seconds or when the blockhash expires, whichever comes first.
4. Save the signature with **Copy ID**. Kodofi checks every five seconds until finalization, failure or 24 automatic retries. Paste the signature into **Transaction** to resume later. If submission is uncertain, check the signature before retrying.

![SOL transfer review with an offline mock of Phantom and illustrative accounts](docs/devnet-review.png)

This review screenshot uses a mock extension. The [Devnet module](src/devnet.ts) builds a single native transfer in integer lamports using Solana Kit. It obtains a signature locally or from the connected wallet, checks that the signed message matches the review and verifies the signature. Kodofi checks the network again before [submitting with preflight enabled](https://solana.com/docs/rpc/http/sendtransaction). A lost response starts tracking the signed transaction without resubmitting it.

When the provider returns a confirmed or finalized record, Kodofi checks its signature, slot and execution result. Receipts show the actual fee and commitment. Payment details are shown for a direct SOL transfer or a supported USDC transfer. The [Devnet tests](test/devnet.test.mjs) use temporary signing keys and simulated network responses. They cover altered messages, invalid signatures, expired reviews, account changes and lost responses.

## Send test ETH on Sepolia

1. Choose **Ethereum Sepolia → Send → ETH** in [Wallet](https://ezurumelijah.github.io/Kodofi/#testnets). Connect a local account, browser wallet or WalletConnect wallet with test ETH.
2. Enter a test recipient you control and an amount. **Estimate gas & review** reads the pending balance and estimates gas through your extension or PublicNode for local and paired wallets. No signature is requested at this stage.
3. Check the full recipient, amount, estimated fee and maximum total. Select **Edit transfer** to start over. For local signing enter the Kodofi password and select **Sign & send test ETH**. For a browser or paired wallet select **Continue to wallet** and verify the details again before approving.
4. After submission, use **Copy ID** to save the transaction hash. Kodofi checks PublicNode every 15 seconds until three confirmations, a failed execution or 24 automatic retries. You can paste the hash into **Transaction** later and select **Refresh**. Three confirmations are a display threshold. They do not imply network finality.

![Sepolia transfer review using a mock wallet with illustrative addresses and fees](docs/sepolia-review.png)

The screenshot uses a mock extension. The [transfer module](src/sepolia.ts) uses integer wei, a gas estimate and [EIP-1559](https://eips.ethereum.org/EIPS/eip-1559) fee fields. The proposed fee cap per gas is twice the next base fee plus the suggested priority fee. The maximum total includes that cap times the gas limit. Wallet edits can change the final cost. Reviews expire after 90 seconds and can trigger only one wallet request. The account, balance and Sepolia chain ID are checked again before the request.

Changing accounts or leaving the page cancels the active form. Resolve any open wallet prompt in the wallet. The local signer uses the pending account nonce and rechecks the Sepolia chain ID before broadcasting through PublicNode. If the submission response is lost, Kodofi tracks the locally computed hash. If the wallet returns an error without a clear rejection or transaction hash, check wallet activity before retrying. Kodofi never resubmits automatically.

For mined Sepolia transactions, Kodofi checks the transaction against the receipt and reports the actual fee from gas used and effective gas price. A failed receipt identifies the attempted amount separately. [Tests](test/sepolia.test.mjs) use a simulated wallet and cover account changes, rejection, duplicate clicks, quote expiry and uncertain responses.

## Offline demo

[**Demo**](https://ezurumelijah.github.io/Kodofi/#overview), [**Demo history**](https://ezurumelijah.github.io/Kodofi/#history) and [**Simulator**](https://ezurumelijah.github.io/Kodofi/#transfers) share a local portfolio. All balances, transfers, prices and fees in these tabs are simulated. A testnet transaction never appears in demo history.

[![Demo portfolio with a 30-day balance chart, allocation ring, five holdings and a pending USDC deposit](preview.png)](https://ezurumelijah.github.io/Kodofi/#overview)

1. Select **Send**, choose USDC on Ethereum, select **Use sample** and enter **12.50**. Review the recipient, amount and fee before confirming.
2. The simulation deducts **12.50 USDC** and **0.00065 ETH**. Open **Demo history**, filter by **Sent**, then select the row and **Save receipt**. Reload the page to see the same balances.
3. Select **Receive** in **Demo**. Choose an asset and network, enter an optional amount and save the QR image. Select **Try this QR in a temporary wallet**. In that tab, choose **Send** and **Load QR image** to fill in the request.

<p align="center">
  <img src="docs/qr.png" width="30%" alt="Create a demo request for 12.50 USDC on Ethereum">
  <img src="docs/review.png" width="30%" alt="Review the recipient, amount, fee and new balance">
  <img src="docs/receipt.png" width="30%" alt="Inspect the matching simulated receipt">
</p>

A QR shares a request. Confirming a send updates only the sender's demo wallet. Use **Simulate deposit** in the receiving tab to model a credit separately. A [temporary wallet](https://ezurumelijah.github.io/Kodofi/?guest=1) starts fresh on every reload.

### Demo history

[![History showing simulated transfers, shortened recipients and a deposit awaiting confirmations](docs/history.png)](https://ezurumelijah.github.io/Kodofi/#history)

Search by network, ticker, receipt ID or the visible part of a recipient. Combine asset, type, status and inclusive local dates. **Export CSV** includes every matching row, even beyond the first page. Individual text receipts and CSV files use UTC timestamps and identify the simulation. The simulator has one live row that changes as you step through events.

The [storage module](src/storage.ts) saves demo inputs in this browser's local storage. Reloading reconstructs balances from those inputs. A receipt retains the USDC available when it was confirmed, so replaying the simulator later leaves historical totals intact. Public recipients are shortened to their first eight and last six characters before recording. Demo addresses stay intact.

Use **Reset transfers** to remove saved sends, receipts and fees. The simulator keeps its current step. Normal tabs share saved data. If another tab changes the wallet, reload before continuing. Blocked storage or unreadable data triggers a warning and a temporary session. Browser storage is editable and clearing site data removes it.

### Replay a deposit

1. Switch the chart from **30D** to **24H**. Drag across the chart or use the arrow keys to inspect a point. Select an asset to see its price, quantity, share and daily range.
2. Open **Pending · 125.00 USDC**. Choose **Chain reorg**, then **Next event**. The pending amount disappears when block A is removed. The available portfolio stays at **$24,936.08**.
3. Step forward until the transfer settles in block B. Return to **Demo**. The portfolio is now **$25,061.08**. Stepping back in the simulator reverses the change. The earlier chart points stay the same.

Use the pencil in the simulator to change the deposit. The figures above assume the default deposit and no other transfers. The eye button masks portfolio and history amounts and disables downloads of transaction data. Prices, percentage shares, amounts you enter and the simulator's example amounts remain visible. **Offline copy** saves the app as a single HTML file without your activity.

| Scenario | What to watch for |
| --- | --- |
| Duplicate event | A repeated receipt arrives both before and after settlement. Only one credit appears. |
| Chain reorg | The wallet drops a provisional credit, counts confirmations on the replacement block and ignores the old receipt. |
| Network outage | The wallet marks its last balance as stale. Only a fresh snapshot clears the warning. |

### How the demo works

The [payment model](src/payments.ts) supports BTC, ETH, SOL and AVAX on their corresponding simulated networks. USDC can use Solana, Ethereum or Avalanche C-Chain. These routes share one demo USDC balance. Fees are fixed examples paid in the selected network's native asset. **Max** reserves that fee for native transfers. A token transfer checks the fee balance separately.

The [QR reader](src/qr.ts) accepts local PNG, JPEG and WebP images up to 8 MB. Kodofi requests such as `KODO-USDC-ETH-ACED8220?amount=12.50` include the route and an optional amount. For a plain public address, select the asset and network first. Clipboard input and QR import use the same [address checks](src/addresses.ts).

| Route | Accepted public format for simulated sends |
| --- | --- |
| Ethereum and Avalanche C-Chain | 20-byte hex with a `0x` prefix. Mixed case must pass [ERC-55](https://eips.ethereum.org/EIPS/eip-55). Both networks use the same format. |
| Solana | Base58 encoding of a [32-byte address](https://solana.com/docs/core/accounts). |
| Bitcoin mainnet | Legacy P2PKH and P2SH with Base58Check, SegWit v0 with Bech32 and Taproot v1 with [Bech32m](https://bips.dev/350/). |

The checks only validate syntax and applicable checksums. They cannot establish account ownership, activity or token support. **Use sample** supplies public documentation examples. Never send funds to these examples or enter a private key or seed phrase. **Receive** always generates a fictional Kodofi address and QR. The demo has no signing keys.

The demo rejects sends to its own Kodofi address, unsupported asset and network combinations, overprecision and overspending. It rechecks the balance on confirmation and ignores a repeated confirmation of the same entry. A simulated deposit is limited to $1,000,000. Transfers pause when the simulator shows stale data. Rewinding a deposit is blocked if the resulting USDC balance would be negative.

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

Open `dist/index.html` in a browser. The simulator works offline. For browser extensions and consistent local wallet storage, use the [HTTPS deployment](https://ezurumelijah.github.io/Kodofi/#testnets) or serve the build locally with `python3 -m http.server 8080 --bind 127.0.0.1 --directory dist` and open [localhost](http://127.0.0.1:8080/#testnets). Only the optional WalletConnect connection needs a public [Reown Project ID](#configure-walletconnect). Run `npm test` to run the offline test suite. The [workflow](.github/workflows/verify.yml) type-checks, tests and builds pull requests. Successful builds on the original repository's main branch publish Kodofi to GitHub Pages.

After building, run `npm run test:browser` with Google Chrome installed. Playwright Core opens isolated Chrome profiles and serves the built page from a test fixture. The [mobile tests](test/mobile.browser.mjs) simulate providers and wallet approvals. The [recovery tests](test/recovery.browser.mjs) use disposable accounts in separate profiles. GitHub Actions also runs recovery across Chrome, Firefox and WebKit before publishing. See the [wallet review and phone checklist](docs/wallet-review.md) for what still requires a physical device.

### Configure WalletConnect

1. Create a project in the [Reown dashboard](https://dashboard.reown.com/). Add the deployment origin to the [relay allowlist](https://docs.reown.com/cloud/relay). For this repository use `https://ezurumelijah.github.io` without the repository path. The public Project ID is visible in the browser. Never put a secret key in this setting.
2. In **Settings → Secrets and variables → Actions → Variables**, add the repository variable `WALLETCONNECT_PROJECT_ID` with the 32-character hex Project ID. Run **Actions → Verify and publish → Run workflow** on `main`. The next successful deployment uses this ID automatically.
3. For a local build, run `WALLETCONNECT_PROJECT_ID=your_public_project_id npm run build` and serve the full `dist` directory on localhost. WalletConnect requires HTTPS or localhost and internet access. On an unconfigured deployment you can also supply the ID from the WalletConnect panel for the current tab. Reload to clear it.

To repeat the cross-browser recovery checks locally with Chrome already installed, run `./node_modules/.bin/playwright-core install firefox webkit` followed by `KODOFI_RECOVERY_BROWSERS=chrome,firefox,webkit npm run test:browser`.

## Scope and next steps

The next priorities are testing Phantom, Solflare and WalletConnect on physical Android and iOS devices, verifying funded test transfers and obtaining an independent security review. There is no mainnet transfer flow.

The offline simulator illustrates a three-confirmation policy on a fictional network. It models one deposit at a time and assumes an upstream service orders the observations. It does not provide a production ledger.

## License

Copyright 2026 Kodofi contributors. Kodofi’s original code is distributed under the [Apache License 2.0](LICENSE).

The optional WalletConnect SDK has a separate [WalletConnect Community License](https://github.com/WalletConnect/walletconnect-monorepo/blob/v2.0/LICENSE.md). See the [distributed license texts](https://ezurumelijah.github.io/Kodofi/walletconnect-notices.txt) before redistributing or deploying the SDK commercially.

Portions © 2025 Reown, Inc. All Rights Reserved

The single-file build includes license texts for [uqr](https://github.com/unjs/uqr), [@scure/base](https://github.com/paulmillr/scure-base), [@noble/hashes](https://github.com/paulmillr/noble-hashes), [Solana Kit](https://github.com/anza-xyz/kit), [micro-eth-signer](https://github.com/paulmillr/micro-eth-signer), [@scure/btc-signer](https://github.com/paulmillr/scure-btc-signer), micro-packed, @noble/curves and @noble/ciphers (MIT), plus [jsQR](https://github.com/cozmo/jsQR), [Solana System Program](https://github.com/solana-program/system), [Solana Token Program](https://github.com/solana-program/token) and [Wallet Standard](https://github.com/wallet-standard/wallet-standard) (Apache 2.0).
