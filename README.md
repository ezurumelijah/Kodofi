# Kodofi · Multichain Crypto Wallet

[**Open wallet**](https://ezurumelijah.github.io/Kodofi/) · [Balances](https://ezurumelijah.github.io/Kodofi/#balances) · [History](https://ezurumelijah.github.io/Kodofi/#history) · [Markets](https://ezurumelijah.github.io/Kodofi/#markets) · [Run locally](#run-locally) · [Wallet review](docs/wallet-review.md)

Kodofi is a multichain crypto wallet built with **vanilla TypeScript, HTML and CSS**. Connect through [WalletConnect](#walletconnect), MetaMask, Phantom or Solflare, or create an encrypted local test wallet. Receive assets by QR, review network fees and send test ETH, SOL, BTC and USDC. Follow public addresses without connecting a signer.

**Test networks only.** Balances and transaction history come from Ethereum Sepolia, Solana Devnet and Bitcoin Signet. Base Sepolia and OP Sepolia support read-only token scans. The local wallet and recovery tool are unaudited. Never use real funds or a real wallet phrase.

[![Live balances and recent activity for three public test addresses](docs/balances.png)](https://ezurumelijah.github.io/Kodofi/#balances)

## Try it in a minute

1. Open [Balances](https://ezurumelijah.github.io/Kodofi/#balances) and select **Explore public addresses** to read three public accounts. The displayed balances belong to those addresses.
2. Select **View history**, filter by network or status, then open a transaction. Compare the details with **Open explorer** and use **Back to history** to return to your filters.
3. To follow your own address, open **Wallet** and choose a network. Connect a wallet, or paste a public address and select **Check balance**. Choose **View balances & history** to follow that address in this tab.
4. For USD prices, open **Markets**. You can enter quantities and average costs to estimate unrealized profit or loss. These figures stay separate from account balances.

### What shipped in v1.4–v1.7

| Version | What to try |
| --- | --- |
| v1.4 | [Check a transfer](#transfer-review) for excessive fees, a lookalike recipient or a failed simulation before approval. |
| v1.5 | [View charts and calculate unrealized P/L](#markets-and-holdings) with live USD prices. |
| v1.6 | [Scan tokens](#token-scanner) across three EVM networks and add contracts by address. |
| v1.7 | [Create or recover a disposable test phrase](#offline-recovery-tool), or re-encrypt an existing backup offline. |

## Connect or create a wallet

Open [Wallet](https://ezurumelijah.github.io/Kodofi/#testnets) and select **Connect wallet** on the Address, Receive or Send screen.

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

Kodofi uses [MetaMask’s mobile app link](https://docs.metamask.com/metamask-connect/evm/guides/metamask-exclusive/use-deeplinks/). The link always opens the public deployment on the Address screen. Enter transfer details inside the app. Local passwords, accounts and payment drafts stay in the original browser.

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

**Save one encrypted backup per account.** Each account has three keys. The browser generator creates them independently. The optional offline tool derives them from one test phrase. The selected account's file contains just those keys. Account numbers are local to this browser and can differ after a restore. Match the public addresses to identify a restored account.

The [vault](src/vault.ts) saves an encrypted record in IndexedDB. The backup contains the same versioned record. Web Crypto uses [PBKDF2-HMAC-SHA-256](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) with 600,000 iterations and a random 16-byte salt to derive an AES-256 key. [AES-GCM](https://developer.mozilla.org/en-US/docs/Web/API/AesGcmParams) uses a fresh 12-byte IV. The hosted wallet imports only encrypted Kodofi JSON files. It has no phrase or private key field.

The [local signer](src/local-wallet.ts) decrypts keys for one approval and clears its temporary byte buffer before submission. JavaScript cannot guarantee complete memory erasure. This design relies on the browser, extensions and code served from the same origin. Other pages on the same origin share access to browser storage. Clearing site data or closing a private session can remove the wallet. Keep a backup and test recovery before relying on it. The [vault tests](test/vault.test.mjs) cover recovery, tampering, lock expiry and local signing with intercepted submissions.

### Offline recovery tool

Use only disposable test accounts created for this exercise. Standard accounts created inside the web wallet have no recovery words. This tool cannot recover an existing browser account without its encrypted file and password.

1. In **Connect wallet → Test phrases and backup passwords**, download the [offline tool](https://ezurumelijah.github.io/Kodofi/recovery.html) or build `dist/recovery.html` locally. Use a trusted desktop browser profile without extensions, disconnect from the internet and open the saved HTML file. The hosted page has no active inputs.
2. Create 12 or 24 English words. Write them down privately, then verify them in order. To recover, choose **Restore a test phrase**. Anyone with those words can recreate the accounts without the file or password. Never use a mainnet or third-party wallet phrase.
3. Choose and confirm a backup password. Compare the three public addresses with your records. Download the encrypted JSON and keep its password separately. Clear and close the tool before reconnecting. Use **Check or restore backup** in the wallet to inspect it before saving.
4. **Change backup password** creates a fresh encrypted copy with the same addresses. Existing copies and saved accounts keep their original passwords. Re-encrypted or regenerated files can be imported as separate accounts with the same addresses. Check the addresses before saving or sending.

The [offline implementation](src/mnemonic.ts) supports one [BIP39](https://bips.dev/39/) account without an additional passphrase. It uses `m/44'/60'/0'/0/0` for Ethereum, `m/44'/501'/0'/0'` for Solana with SLIP-0010 and [BIP84](https://bips.dev/84/) `m/84'/1'/0'/0/0` for Bitcoin Signet. The file contains the encrypted keys only. The page clears inputs on hiding or after five minutes of inactivity. A content security policy blocks network requests. JavaScript cannot guarantee complete memory erasure.

## Balances and history

[Balances](https://ezurumelijah.github.io/Kodofi/#balances) shows the native balance of each followed address, the time checked and the three most recent transactions across accounts. [History](https://ezurumelijah.github.io/Kodofi/#history) shows up to ten recent records per network. Both views refresh every minute while visible. **Refresh all** or **Refresh** requests an immediate update. Failed requests are marked unavailable. Follow the address links for older records.

[![History filtered to live Sepolia contract interactions for a public example address](docs/history-live.png)](https://ezurumelijah.github.io/Kodofi/#history)

Search by full or partial transaction ID, network, native asset, status or activity. Combine search with network and status filters. **Export CSV** downloads all matching loaded rows, including those beyond the current page, with UTC timestamps and exact native amounts where available. The export includes public transaction IDs. Token transfers can appear as contract calls or generic transactions. Open the record to check a supported USDC receipt.

The [activity reader](src/activity.ts) checks each provider's network before sharing the address. It puts pending entries first and orders dated activity from newest to oldest. This is a recent snapshot. It can differ from an explorer's complete history.

| Network | What the activity row means |
| --- | --- |
| Ethereum Sepolia | [Blockscout](https://docs.blockscout.com/api-reference/get-address-transactions) lists transactions involving the address. Successful transfers show the ETH value before gas. Failed and pending rows have no settled amount. |
| Solana Devnet | [Solana RPC](https://solana.com/docs/rpc/http/getsignaturesforaddress) lists signatures referencing the account. Open a row to check execution, fees and any supported direct SOL or USDC transfer. |
| Bitcoin Signet | [Blockstream](https://github.com/Blockstream/esplora/blob/master/API.md) returns inputs and outputs. The net change equals outputs to the tracked address minus inputs spent from it. A pending change is excluded from the confirmed balance. |

Following an address is read-only. Leaving **Wallet** releases the active connection. Only the public address you selected stays in memory, one per network. **Remove** stops following one account. **Clear accounts** clears the list and its activity. Reloading or leaving the app clears tracked addresses, scans and manual holdings. The [activity tests](test/activity.test.mjs) cover chain identity checks, integer amounts, failed transfers and unavailable history.

### Token scanner

In [Balances → Token scanner](https://ezurumelijah.github.io/Kodofi/#tokens), enter a public EVM address. **Scan balances** shares the address with Ethereum Sepolia, [Base Sepolia](https://docs.base.org/get-started/connect-to-base) and [OP Sepolia](https://docs.optimism.io/op-mainnet/network-information/connecting-to-op). Each network is checked before querying its accounts. ETH, [USDC](https://developers.circle.com/stablecoins/usdc-contract-addresses) and WETH are totaled separately. Missing data marks the affected total incomplete.

The [scanner](src/tokens.ts) uses listed contract addresses and up to 12 contracts you add for this tab. Base and OP also check up to 100 inbound transfer logs in the latest 200 blocks for up to five other contracts each. Ethereum Sepolia requires a contract filter at the configured provider. This limited search can miss tokens. Unverified contracts are excluded from totals regardless of the symbol they claim. Scanning cannot request a signature or enable transfers on these networks. Use **Clear scan** to forget this list.

[![Read-only balances for three EVM test networks](docs/tokens.png)](https://ezurumelijah.github.io/Kodofi/#tokens)

### Markets and holdings

[Markets](https://ezurumelijah.github.io/Kodofi/#markets) requests [tickers](https://docs.cdp.coinbase.com/api-reference/exchange-api/rest-api/products/get-product-ticker) and [candles](https://docs.cdp.coinbase.com/api-reference/exchange-api/rest-api/products/get-product-candles) from Coinbase Exchange for BTC, ETH, SOL and AVAX while the page is visible. The [price reader](src/markets.ts) checks timestamps and coverage. A missing or stale price for a holding prevents a combined estimate.

Enter your quantity and average USD cost per coin to see estimated value and unrealized P/L. Re-entering an asset replaces its position. The chart applies current quantities to historical prices over 24 hours, 7 days, 30 days or 90 days. It excludes fees, realized trades and test balances. Quantities and costs stay in tab memory until removed or reloaded. Only product and interval requests go to Coinbase.

[![A manually entered BTC holding with its estimated USD value, chart and cost](docs/markets.png)](https://ezurumelijah.github.io/Kodofi/#markets)

## How it works

[![A finalized Solana Devnet transaction, its slot, actual fee and downloadable receipt](docs/testnets.png)](https://ezurumelijah.github.io/Kodofi/)

| Network | Optional browser wallet | Balance and transaction data | Explorer |
| --- | --- | --- | --- |
| Ethereum Sepolia | Injected [EIP-1193](https://eips.ethereum.org/EIPS/eip-1193) wallet set to Sepolia or [WalletConnect](#walletconnect) | [PublicNode](https://ethereum-sepolia.publicnode.com) for wei, receipt outcome and block confirmations | [Blockscout](https://eth-sepolia.blockscout.com/) |
| Solana Devnet | [Solana Wallet Standard](#solana-wallets) or [WalletConnect](#walletconnect) with Devnet signing | [Devnet RPC](https://solana.com/docs/references/clusters) for balances, fees and [signature status](https://solana.com/docs/rpc/http/getsignaturestatuses) | [Solana Explorer](https://explorer.solana.com/?cluster=devnet) |
| Bitcoin Signet | [UniSat](https://docs.unisat.io/developer-support/open-api-documentation/unisat-wallet/supported-chains) set to Signet | [Blockstream Esplora](https://github.com/Blockstream/esplora/blob/master/API.md) for confirmed satoshis and block confirmations | [Blockstream](https://blockstream.info/signet/) |

**Connect wallet** opens the chooser. Selecting an extension requests a public account. Creating or unlocking a local wallet works without an extension. **Check balance** starts the lookup. You can also paste a public address or transaction identifier. The [reader](src/testnets.ts) checks the endpoint's chain ID or genesis hash before sending the identifier to the provider. Signet shares its address format with other Bitcoin test networks. Solana public keys also work across clusters. Always check the selected network.

Results are snapshots. The larger balance rounds to six decimal places when needed, with the exact base units beneath it. A confirmed transaction can still have failed execution. A missing result can mean the provider lacks that history. Public endpoints may rate-limit requests and test networks may reset.

Testnet queries require internet access. For WalletConnect and local ETH, SOL and USDC transfers, fee checks and simulations share transaction details with PublicNode or Solana Devnet. Signet requests the sender’s outputs and previous transactions from Blockstream and submits the signed transfer there. The selected provider receives the public identifier and connection metadata. Opening an explorer includes that identifier in its URL. Kodofi keeps public lookups out of persistent storage. The encrypted local wallet stays in IndexedDB. Changing networks or leaving Wallet cancels its pending lookup and clears the active connection. Accounts explicitly added to Balances follow the tracking rules above. **Disconnect** releases Kodofi's local connection. Manage lasting site permissions in the extension. Never paste private keys or recovery phrases.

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

Solana and Bitcoin labels cannot force a network selection. Wallet support for payment URIs varies. The [QR generator](src/qr.ts) runs locally.

The [monitor](src/receive.ts) checks up to ten recent records every 15 seconds for blocks or slots after the starting point. Checks pause after a match, an unavailable history request or 24 attempts. **Resume checks** keeps the same starting point. Changing accounts or networks, closing the page or leaving Receive clears the QR and ends monitoring. The connected account can receive funds independently of these checks.

Busy accounts, delayed indexing and complex transactions can cause missed credits. Use the explorer to verify any missing payment. The [tests](test/receive.test.mjs) decode QR images and check failed, unrelated, duplicate and older transactions using offline fixtures.

## Recipients and transfer updates

In **Wallet → Send**, select **Address book**. Save a name and a public wallet address, then select the recipient. Verify the full address before signing. **Remove → Confirm** deletes the saved recipient. Names and addresses are stored unencrypted in this browser, separately for each test network. Wallet backups exclude these contacts.

**Wallet → Updates** shows the latest status for up to 20 transfers in this tab. It records submissions, updates from the open transaction tracker and incoming native transfers detected while **Watch for transfers** is running. Select a row to check its transaction again. If you leave Send during a wallet prompt, check Updates for a late ID. Kodofi keeps the original review in tab memory with that update. **Review mismatch** or **Receipt unavailable** means you should check the explorer before retrying. Select **Clear updates** or reload to clear the list. Monitoring stops when you leave the relevant screen. No push notification permission is required.

## Transfer review

Kodofi checks Sepolia ETH and USDC with [eth_call](https://ethereum.org/en/developers/docs/apis/json-rpc/#eth_call) and checks recipient code before review and again before requesting a signature. Devnet SOL and USDC use [simulateTransaction](https://solana.com/docs/rpc/http/simulatetransaction) on the unsigned message at both steps. A failed or unavailable simulation stops the request. Bitcoin Signet checks confirmed inputs, outputs and change locally and rechecks unspent inputs before signing. A successful check cannot guarantee settlement.

[Review warnings](src/safety.ts) require fresh acknowledgement when a recipient resembles a saved address or the sender, when a Sepolia recipient has contract code, when the fee reaches 10% of a native transfer or when the maximum spend reaches 90% of the native balance. Check the entire address and the final wallet prompt. The app caps proposed fees at 0.01 test ETH, 0.0005 test SOL or 2,000 satoshis. Devnet token account rent is capped separately at 0.01 SOL.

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

## Offline development example

The original [offline payment example](docs/offline-example.md) is available separately with `npm run example:offline`. It writes to `offline/` and is excluded from GitHub Pages. The public wallet does not read simulated balances or receipts.

## Run locally

Use Node.js 22.19 or a recent Node.js 24 release. The only build tools are TypeScript and esbuild.

```sh
git clone https://github.com/ezurumelijah/Kodofi.git
cd Kodofi
npm ci --ignore-scripts
npm run verify
```

Open `dist/index.html` in a browser. Live network data requires internet access. Open the separate recovery tool directly from disk for offline use. For browser extensions and consistent local wallet storage, use the [HTTPS deployment](https://ezurumelijah.github.io/Kodofi/#testnets) or serve the build locally with `python3 -m http.server 8080 --bind 127.0.0.1 --directory dist` and open [localhost](http://127.0.0.1:8080/#testnets). Only the optional WalletConnect connection needs a public [Reown Project ID](#configure-walletconnect). Run `npm test` to run the offline test suite. The [workflow](.github/workflows/verify.yml) type-checks, tests and builds pull requests. Successful builds on the original repository's main branch publish Kodofi to GitHub Pages.

After building, run `npm run test:browser` with Google Chrome installed. Playwright Core opens isolated Chrome profiles and serves the built page from a test fixture. The [mobile tests](test/mobile.browser.mjs) simulate providers and wallet approvals. The [recovery tests](test/recovery.browser.mjs) use disposable accounts in separate profiles. GitHub Actions also runs recovery across Chrome, Firefox and WebKit before publishing. See the [wallet review and phone checklist](docs/wallet-review.md) for what still requires a physical device.

### Configure WalletConnect

1. Create a project in the [Reown dashboard](https://dashboard.reown.com/). Add the deployment origin to the [relay allowlist](https://docs.reown.com/cloud/relay). For this repository use `https://ezurumelijah.github.io` without the repository path. The public Project ID is visible in the browser. Never put a secret key in this setting.
2. In **Settings → Secrets and variables → Actions → Variables**, add the repository variable `WALLETCONNECT_PROJECT_ID` with the 32-character hex Project ID. Run **Actions → Verify and publish → Run workflow** on `main`. The next successful deployment uses this ID automatically.
3. For a local build, run `WALLETCONNECT_PROJECT_ID=your_public_project_id npm run build` and serve the full `dist` directory on localhost. WalletConnect requires HTTPS or localhost and internet access. On an unconfigured deployment you can also supply the ID from the WalletConnect panel for the current tab. Reload to clear it.

To repeat the cross-browser recovery checks locally with Chrome already installed, run `./node_modules/.bin/playwright-core install firefox webkit` followed by `KODOFI_RECOVERY_BROWSERS=chrome,firefox,webkit npm run test:browser`.

## Scope and next steps

The next priorities are testing Phantom, Solflare and WalletConnect on physical Android and iOS devices, verifying funded test transfers and obtaining an independent security review. There is no mainnet transfer flow.

## License

Copyright 2026 Kodofi contributors. Kodofi’s original code is distributed under the [Apache License 2.0](LICENSE).

The optional WalletConnect SDK has a separate [WalletConnect Community License](https://github.com/WalletConnect/walletconnect-monorepo/blob/v2.0/LICENSE.md). See the [distributed license texts](https://ezurumelijah.github.io/Kodofi/walletconnect-notices.txt) before redistributing or deploying the SDK commercially.

Portions © 2025 Reown, Inc. All Rights Reserved

The recovery file includes MIT license texts for [@scure/bip39](https://github.com/paulmillr/scure-bip39), [@scure/bip32](https://github.com/paulmillr/scure-bip32) and [micro-key-producer](https://github.com/paulmillr/micro-key-producer). The wallet build includes license texts for [uqr](https://github.com/unjs/uqr), [@scure/base](https://github.com/paulmillr/scure-base), [@noble/hashes](https://github.com/paulmillr/noble-hashes), [Solana Kit](https://github.com/anza-xyz/kit), [micro-eth-signer](https://github.com/paulmillr/micro-eth-signer), [@scure/btc-signer](https://github.com/paulmillr/scure-btc-signer), micro-packed, @noble/curves and @noble/ciphers (MIT), plus [jsQR](https://github.com/cozmo/jsQR), [Solana System Program](https://github.com/solana-program/system), [Solana Token Program](https://github.com/solana-program/token) and [Wallet Standard](https://github.com/wallet-standard/wallet-standard) (Apache 2.0).
