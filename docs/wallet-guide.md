# Kodofi wallet guide

[Open the wallet](https://ezurumelijah.github.io/Kodofi/) · [Development and data sources](development.md) · [Limitations](wallet-review.md)

**Test networks only.** Balances and transaction history come from Ethereum Sepolia, BNB Smart Chain Testnet, Solana Devnet and Bitcoin Signet. Base Sepolia and OP Sepolia support read-only token scans. The local wallet and recovery tool are unaudited. Never use real funds or a real wallet phrase.

| Tab | What you can do |
| --- | --- |
| [Wallet](https://ezurumelijah.github.io/Kodofi/#wallet) | See total assets, allocation and live prices, [connect](#connect-or-create-a-wallet), [send](#transfer-review), [receive](#receive-test-assets), [scan tokens](#token-scanner) or [check activity for each coin](#wallet-balances-and-activity). |
| [Swap](https://ezurumelijah.github.io/Kodofi/#swap) | [Compare quotes and exchange test ETH and USDC](#swap-eth-and-usdc) on Ethereum Sepolia. |
| [Charts](https://ezurumelijah.github.io/Kodofi/#prices) | [Compare historical prices](#prices-and-holdings) and estimate the value of quantities you enter. |

## Wallet balances and activity

Wallet shows the USD price per ETH, SOL, BTC, BNB and USDC and the change over 24 hours. Prices refresh every minute while Wallet is visible, even before you connect. Select the refresh icon beside the time for a new check. These prices describe the real market. Test tokens have no cash value.

1. Choose a network under **Wallet** and select **Connect wallet**. Balances and recent activity load automatically. **Refresh** checks them immediately. They also refresh every minute while the overview is visible.
   If the primary service times out or becomes unavailable, Wallet can retry public balance and transaction lookups with dRPC on Sepolia or a second BNB Chain endpoint on BNB Testnet. This shares the public address or transaction ID with the backup provider. Kodofi checks its network first. Signing and broadcasting stay separate.
2. Scroll to your coin’s activity or use the shortcut, such as **View ETH activity**. Select a transaction to check its status. **Back to activity** restores your filters. **Full history** opens the account in the network explorer.
3. To check a separate transfer, use [Wallet → Look up a transaction](https://ezurumelijah.github.io/Kodofi/#transaction). On a phone, tap the magnifying glass next to **Wallet overview**. Paste the transaction ID or Solana signature.

**Total assets** estimates the USD value of ETH, SOL, BTC, BNB and USDC in the selected account on each connected network. **Allocation** shows the quantities, dollar values and percentage shares. USDC on Sepolia and Devnet appears as one asset here. Select either network for its own balance. The estimate excludes custom tokens, other paired accounts and entries in Charts. Missing balances or required prices suppress the total until the next successful check.

A public lookup shows a separate estimate for that address only. While disconnected, use **Address lookup** for a read-only check. Paste validates the format on your device. **Check balance** shares the address with the named providers for balance and activity. **Try example** checks an example immediately. Neither an example nor a manually entered address becomes your receiving account.

[![Wallet overview and recent ETH activity for one public Sepolia example](balances.png)](https://ezurumelijah.github.io/Kodofi/#wallet)

[Search activity](history-live.png) by transaction ID, coin, status or action. **Export CSV** includes all matching loaded rows and UTC timestamps. **Show more** reveals loaded rows. Use **Load older** to fetch another page on Ethereum, Solana or Bitcoin. On BNB, **Scan older blocks** checks up to 32 blocks at a time. Search and export cover loaded records only. The provider can omit older activity. On Sepolia, **Swap USDC** finds verified trades in either direction. **Approval USDC** finds spending permissions. The amount on an approval is the allowance set at that time. It does not count as a payment. If the swap credit cannot be verified, the original network record stays visible. Other token transfers can appear as contract calls. Open a record to check a supported USDC receipt. See [how balances and activity are calculated](development.md#balances-and-activity).

## Swap ETH and USDC

1. Open [Swap](https://ezurumelijah.github.io/Kodofi/#swap). Choose the direction with the arrows. Enter the amount you want to pay, such as `0.01` ETH. **Sepolia estimate** updates automatically when you pause typing. You can also select **Try example** without connecting.
2. Check the estimated output, minimum received and pool fee. The quote lasts 60 seconds and allows at most 0.5% less output. Use **Refresh** beside the estimate for a new quote. **Market equivalent** compares the same amount at public ETH and USDC prices. Only the Sepolia estimate applies to the trade. **Pool price impact** estimates how much output the trade loses to price movement in that pool, excluding fees. Before you approve or swap, review the extra warning if the market difference reaches 5%, pool impact reaches 2%, or either comparison is unavailable.
3. Connect a Sepolia wallet with test ETH for gas. Select **Review swap**. PublicNode checks the balance, fee and simulation using your public address and the trade details. Verify the account, minimum received, router and maximum network fee. The output goes back to that account. If a check fails before signing, read the message beside the estimate. Use **Retry review** while the quote is valid or **Refresh** if it has expired.
4. When paying USDC, **Approve** only grants spending permission. A different nonzero allowance requires a reset first. Each step costs gas. After approval, select **Review swap** for a fresh ETH quote. If you left the app, check Activity for a completed or pending swap first. If you only approved USDC, choose USDC → ETH and enter the same amount to use the existing permission. Unused permission can remain until spent or revoked.
5. Check the amounts and fee, tick the box and confirm the swap separately in your wallet. Wait for **Swap confirmed**. The receipt shows the amount received before gas. Select **View balance in Wallet** to check both balances. If the credit is unavailable, check the transaction on Blockscout before retrying. See [how the swap is built](development.md#sepolia-swaps).

[![Sepolia quote showing the market equivalent, price gap, pool impact and minimum received](swap.png)](https://ezurumelijah.github.io/Kodofi/#swap)

## Token scanner

In [Wallet → Scan tokens](https://ezurumelijah.github.io/Kodofi/#tokens), enter a public EVM address. **Scan balances** shares the address with Ethereum Sepolia, [Base Sepolia](https://docs.base.org/get-started/connect-to-base) and [OP Sepolia](https://docs.optimism.io/op-mainnet/network-information/connecting-to-op). Each network is checked before querying its accounts. ETH, [USDC](https://developers.circle.com/stablecoins/usdc-contract-addresses) and WETH are totaled separately. Missing data marks the affected total incomplete.

Token discovery is limited. Add missing contracts by address. Kodofi excludes unverified contracts from totals even when they claim a familiar symbol. **Clear scan** forgets the list.

[![Read-only balances for three EVM test networks](tokens.png)](https://ezurumelijah.github.io/Kodofi/#tokens)

## Prices and holdings

[Charts](https://ezurumelijah.github.io/Kodofi/#prices) opens on the coin selected in Wallet. Compare BTC, ETH, SOL, BNB and AVAX over time. Charts uses Coinbase Exchange, so quotes can differ slightly from Wallet. Each coin’s chart and percentage change follow the selected time period. Test balances are separate. A missing or stale price prevents a combined estimate.

Enter your quantity and average USD cost per coin to see estimated value and unrealized P/L. Re-entering an asset replaces its position. The chart applies current quantities to historical prices over 24 hours, 7 days, 30 days or 90 days. It excludes fees, realized trades and test balances. Quantities and costs stay in tab memory until removed or reloaded. Only product and interval requests go to Coinbase.

[![A manually entered BTC holding with its estimated USD value, chart and cost](markets.png)](https://ezurumelijah.github.io/Kodofi/#prices)

## Connect or create a wallet

Choose a network and select **Connect wallet**. Switch between **Send** and **Receive** above either form. Leaving a form clears the draft. **Swap** uses Ethereum Sepolia.

With MetaMask connected on Ethereum, select **Solana**. A green dot and **Still connected · Ethereum** show that Kodofi kept the Ethereum session in this tab. Select **Connect SOL** to use a separate Solana account. Switch back to Ethereum to check the account and reload its balance and activity. A changed account or network, revoked permission or an expired session can require a new connection.

**Disconnect** applies to the selected account. Reloading ends in-memory sessions. Local test wallets lock when you change networks or open **Charts**, **Scan tokens** or a transaction.

[MetaMask on mobile](#metamask-on-mobile) · [MetaMask on desktop](#metamask-on-desktop) · [Solana wallets](#solana-wallets) · [WalletConnect](#walletconnect) · [Local wallet and backup](#local-test-wallet-and-recovery) · [Offline recovery](#offline-recovery-tool)

### Solana wallets

Open [Solana Devnet → Connect wallet](https://ezurumelijah.github.io/Kodofi/?connect=solana). Enable Devnet in your wallet and use a test account.

| Where you start | How to connect | Where to continue |
| --- | --- | --- |
| Desktop browser with an extension | Select Phantom, Solflare or another detected Wallet Standard provider. Review the account request. | The same tab |
| Phone with Phantom or Solflare | Choose **Phantom** or **Solflare** under **Open in a wallet**. In the app, tap the wallet name to request access. If the app link fails, select **Copy Kodofi link** and paste it into the wallet's browser. | The browser inside the app |
| Browser with a separate wallet that supports WalletConnect on Devnet | Choose **WalletConnect** and approve the Devnet pairing. Support for this test network varies by wallet. | The original browser tab |

The [Phantom](https://docs.phantom.com/phantom-deeplinks/other-methods/browse) and [Solflare](https://docs.solflare.com/solflare/technical/deeplinks/other-methods/browse) links open a fixed Kodofi URL. Your transfer draft stays in the original tab. The new page opens the chooser and waits for a tap before requesting access. Choose **Check again** if your wallet is still loading.

The [wallet selector](../src/wallets.ts) checks for Devnet and legacy transaction signing through Wallet Standard. **Read only** means the provider can share an address for balances and receiving. Sending requires a signing wallet. Check that the full address matches the one in your wallet before using it.

### WalletConnect

Pair a wallet from your browser on Ethereum Sepolia, BNB Smart Chain Testnet or Solana Devnet. The [public site](https://ezurumelijah.github.io/Kodofi/) is configured. A fork needs its own [Reown Project ID](development.md#configure-walletconnect).

1. Select **Ethereum**, **BNB** or **Solana**, then **Connect wallet → WalletConnect**. Scan the QR with the wallet on another device. On the same phone use **Copy pairing URI** if your wallet accepts pasted codes. Ethereum and BNB also offer shortcuts to MetaMask and Trust Wallet. Keep the pairing code private.
2. Verify the site, test network and account in the wallet, then approve and return to the **original browser tab**. Check the address. Kodofi uses the first approved account for the chosen network. You can send test ETH on Sepolia, test BNB on BNB Smart Chain Testnet, test SOL on Devnet and test USDC on either.
3. Select **Manage wallets → WalletConnect** to pair another wallet. Select a row to switch. Only the active wallet receives transfer requests. Switching clears the draft and review. Reject any obsolete requests already open in your wallet.
4. Select **Disconnect** for one wallet or **Disconnect all paired wallets** for the selected network. Other networks stay connected. Sessions in Kodofi last at most an hour. Reloading loses the tab's sessions. Check your wallet's connected sites to revoke any outstanding permissions.

### MetaMask on mobile

1. In Chrome on your phone, select **Ethereum** or **BNB**, then **Connect wallet → Open in MetaMask**. Direct links open the chooser for [Sepolia](https://link.metamask.io/dapp/ezurumelijah.github.io/Kodofi/?connect=metamask) or [BNB Smart Chain Testnet](https://link.metamask.io/dapp/ezurumelijah.github.io/Kodofi/?connect=bnb).
2. Unlock the MetaMask app. Check that the page is `ezurumelijah.github.io/Kodofi/`. If the chooser is closed, tap **Connect wallet**. Tap **MetaMask** in the chooser.
3. If prompted, switch to **Sepolia** or **BSC Testnet** as selected and approve the test account. Look for the matching public address and **Disconnect**. Wallet loads your balance and activity automatically.

**For Open in MetaMask, stay inside MetaMask to use the connection.** Chrome and MetaMask have separate browser sessions. If the app does not open, choose **Copy Kodofi link** and paste it into the browser inside MetaMask. If the wallet is slow to appear, unlock the app and tap **Check again**. Never enter a MetaMask password or recovery phrase on the site.

### MetaMask on desktop

1. Unlock MetaMask in the same browser profile. In Kodofi choose **Ethereum** or **BNB**, then **Connect wallet → MetaMask**.
2. If prompted, select **Switch to Sepolia** or **Switch to BSC Testnet** and check the network in MetaMask before approving. If your wallet lacks BNB Testnet, use [BNB Chain’s testnet settings](https://docs.bnbchain.org/bnb-smart-chain/developers/json_rpc/json-rpc-endpoint/) for chain ID 97.
3. Approve the test account in MetaMask. An authorized account can reconnect without another popup. Look for its address and the **Disconnect** button in Kodofi.

If you open **Receive** after a reload and MetaMask is the only detected Ethereum provider, Kodofi checks for an already authorized account on the selected network. A new permission request requires you to choose a wallet. Disconnecting disables this shortcut in the tab. Use **Connect wallet** to reconnect.

If the extension is missing, check its access to the site and select **Check again**. If a request is pending, open MetaMask from the browser toolbar. Kodofi [discovers providers](../src/wallets.ts) using [EIP-6963](https://eips.ethereum.org/EIPS/eip-6963) and injected providers. The [network switch](https://eips.ethereum.org/EIPS/eip-3326) runs only after you choose it. An extension keeps its own keys. Never enter your extension password or recovery phrase in Kodofi.

### Local test wallet and recovery

1. Select **Create test wallet** and choose a unique password of at least 12 characters. The Ethereum Sepolia and BNB Smart Chain Testnet accounts share one address but have separate balances and activity. Solana Devnet and Bitcoin Signet each have their own address.
2. Choose **Download encrypted backup** and keep the JSON file and password separately. **Recovery requires both.** There is no password reset. You can download the encrypted file again from **Connect wallet** while the wallet is locked.
3. Select **Use on Sepolia**, **Use on BSC Testnet**, **Use on Devnet** or **Use on Signet**. Check the address before receiving test assets. For Bitcoin signing, use the local wallet on Signet.
4. Select **Lock wallet** when done. The session locks after five minutes of inactivity, on a network change, when you open Charts, Scan tokens or a transaction, or on reload. To reconnect, select **Connect wallet → Unlock test wallet**. Each local send requires the password again.
5. Select **Connect wallet → Check or restore backup**, choose the JSON file and enter its password. Compare the three public addresses with your records. **Back to wallets** leaves storage unchanged. **Restore as new account** saves the encrypted record. If the same backup is already here, Kodofi shows the matching account number and leaves it locked.
6. Choose **Switch account → Create another account** or select an existing account and unlock it. Switching locks the previous account and clears its transfer review. The original v1.0 wallet stays available as Account 1.

**Save one encrypted backup per account.** Each account has three keys. The browser generator creates them independently. The optional offline tool derives them from one test phrase. The selected account's file contains just those keys. Account numbers are local to this browser and can differ after a restore. Match the public addresses to identify a restored account.

Clearing site data or closing a private session can remove the wallet. Test recovery before relying on a backup. See [local storage and recovery](development.md#local-storage-and-recovery).

### Offline recovery tool

Use only disposable test accounts created for this exercise. Standard accounts created inside the web wallet have no recovery words. This tool cannot recover an existing browser account without its encrypted file and password.

1. In **Connect wallet → Test phrases and backup passwords**, download the [offline tool](https://ezurumelijah.github.io/Kodofi/recovery.html) or build `dist/recovery.html` locally. Use a trusted desktop browser profile without extensions, disconnect from the internet and open the saved HTML file. The hosted page has no active inputs.
2. Create 12 or 24 English words. Write them down privately, then verify them in order. To recover, choose **Restore a test phrase**. Anyone with those words can recreate the accounts without the file or password. Never use a mainnet or third-party wallet phrase.
3. Choose and confirm a backup password. Compare the three public addresses with your records. Download the encrypted JSON and keep its password separately. Clear and close the tool before reconnecting. Use **Check or restore backup** in the wallet to inspect it before saving.
4. **Change backup password** creates a fresh encrypted copy with the same addresses. Existing copies and saved accounts keep their original passwords. Re-encrypted or regenerated files can be imported as separate accounts with the same addresses. Check the addresses before saving or sending.

## Receive test assets

1. Open [Wallet → Receive](https://ezurumelijah.github.io/Kodofi/#receive) and choose the test network. An active wallet shows its address and QR code immediately. If disconnected, select a compatible wallet. Receiving requires no signature.
2. Check the full address against the intended test account. Select **Watch for transfers** before sending and wait for the starting block or slot to appear.
3. Choose **Copy address** or **Save QR**. The PNG includes the test network name. **Verify the network and recipient in the sending wallet.** A copied address alone does not select a network.
4. Keep Receive open. Select a detected credit to look up the transaction or use **Explorer** to check the account independently. A transaction ID can also be pasted into **Wallet → Look up a transaction**.

![Solana Devnet receive screen before a public account is shared](receive.png)

Solana and Bitcoin labels cannot force a network selection. Wallet support for payment URIs varies. The [QR generator](../src/qr.ts) runs locally.

The [monitor](../src/receive.ts) checks up to ten recent records every 8 seconds on BNB and every 15 seconds on other networks for blocks or slots after the starting point. Checks pause after a match, an unavailable history request or 24 attempts. **Resume checks** keeps the same starting point. Changing accounts or networks, closing the page or leaving Receive clears the QR and ends monitoring. The connected account can receive funds independently of these checks.

Busy accounts, delayed indexing and complex transactions can cause missed credits. Use the explorer to verify any missing payment. See [QR formats and monitoring](development.md#qr-formats-and-monitoring).

## Recipients and transfer notifications

In **Send**, select **Address book**. Save a name and a public wallet address, then select the recipient. Verify the full address before signing. **Remove → Confirm** deletes the saved recipient. Names and addresses are stored unencrypted in this browser, separately for each test network. Wallet backups exclude these contacts.

The **Transfer notifications** bell holds up to 20 updates. If a wallet returns an ID, you can leave the form and reopen the transaction from the bell. After a reload in the same tab, select **Check status** to resume network checks for a pending transaction. Kodofi keeps only its network, public ID, operation and time in session storage for up to 24 hours. **Clear updates** removes saved references. Keep a separate copy of the ID in case storage is unavailable.

Reloading clears original reviews, completed notifications and incoming alerts. A restored ID cannot verify that a transaction matches your original intent. Compare the recipient and amounts with your wallet before retrying. If the wallet did not return an ID, check its activity first. Reopening a notification never resubmits a transaction.

## Transfer review

Open **Wallet → Send** to transfer [ETH](#send-test-eth-on-sepolia), [BNB](#send-test-bnb), [SOL](#send-test-sol-on-devnet), [BTC](#send-test-btc-on-signet) or [USDC](#send-test-usdc).

Kodofi checks test BNB, Sepolia ETH and Sepolia USDC with [eth_call](https://ethereum.org/en/developers/docs/apis/json-rpc/#eth_call) and checks recipient code before review and again before requesting a signature. Devnet SOL and USDC use [simulateTransaction](https://solana.com/docs/rpc/http/simulatetransaction) on the unsigned message at both steps. A failed or unavailable simulation stops the request. Bitcoin Signet checks confirmed inputs, outputs and change locally and rechecks unspent inputs before signing. A successful check cannot guarantee settlement.

[Review warnings](../src/safety.ts) require fresh acknowledgement when a recipient resembles a saved address or the sender, when a Sepolia or BNB recipient has contract code, when the fee reaches 10% of a native transfer or when the maximum spend reaches 90% of the native balance. Check the entire address and the final wallet prompt. The app caps proposed fees at 0.01 test ETH, 0.01 test BNB, 0.0005 test SOL or 2,000 satoshis. Devnet token account rent is capped separately at 0.01 SOL.

## Send test BNB

1. Select **Wallet → BNB → Send**. Connect a local wallet, MetaMask or WalletConnect on **BNB Smart Chain Testnet** (chain ID 97).
2. Enter the recipient and amount in test BNB. Choose **Estimate gas & review**. Check the network, full address, maximum fee and total before signing.
3. Keep the transaction ID. Use **Wallet → Look up a transaction** on BNB or check [BscScan Testnet](https://testnet.bscscan.com/). Only native test BNB is supported on this network.

## Send test BTC on Signet

1. Choose **Send → Bitcoin Signet** and unlock a local Kodofi account with confirmed test BTC. UniSat supports receiving and lookup only.
2. Enter a Signet recipient and at least 546 satoshis (0.00000546 BTC). Signet and other Bitcoin test networks share address formats. Confirm the network with the recipient.
3. Select **Estimate fee & review**. Check the recipient, input count, change returned to the sender, fee and total before entering the password. The review expires after 90 seconds.
4. Select **Sign & send test BTC**. Keep the transaction ID. If submission is uncertain, check the ID in Blockstream before trying again.

## Send test USDC

Kodofi supports the two [test USDC deployments listed by Circle](https://developers.circle.com/stablecoins/usdc-contract-addresses). Verify the network before using a test wallet. Never send assets to the contract or mint.

| Test network | Token identifier | Native asset for fees |
| --- | --- | --- |
| Ethereum Sepolia · [ERC-20](https://eips.ethereum.org/EIPS/eip-20) | `0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238` | Test ETH |
| Solana Devnet · [SPL Token](https://solana.com/docs/tokens/basics/transfer-tokens) | `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU` | Test SOL |

1. Choose **Wallet → Ethereum** or **Wallet → Solana**. The **USDC balance** loads automatically below the address. Use its refresh icon to retry an unavailable balance. **Try example** also works for read-only checks. Devnet uses the owner's associated token account.
2. To receive, copy your public wallet address from **Receive**. The receive QR and incoming monitor cover native assets only.
3. Choose **Send → USDC**, enter a recipient wallet and amount with up to six decimal places, then review the token amount and native fees. On Devnet, creating a missing recipient token account requires additional SOL for rent. The review lists that cost separately. Sepolia includes a 20% gas limit buffer on USDC calls.
4. Approve in Kodofi or the connected extension. Check the transaction result before retrying. The [token code](../src/usdc.ts) restricts sends to the listed deployments. Sepolia receipts check the transfer event. Devnet uses a checked transfer and verifies the associated accounts when reading the receipt.

## Send test SOL on Devnet

1. Choose **Send → Solana Devnet → SOL**. Use a local account with test SOL or connect a [Solana wallet](#solana-wallets) with test SOL and Devnet enabled. Older connections that only share a public key can check balances and show a receive address.
2. Enter another standard Solana wallet address you control and an amount in test SOL. **Estimate fee & review** checks the sender balance, recipient account, rent requirements and [network fee](https://solana.com/docs/rpc/http/getfeeformessage).
3. Check the recipient, amount, fee and total. For a local account enter the Kodofi password and select **Sign & send test SOL**. For an external account, continue to the selected wallet and verify the request again before signing. The review expires after 60 seconds or when the blockhash expires, whichever comes first.
4. Save the signature with **Copy ID**. Kodofi checks every five seconds until finalization, failure or 24 automatic retries. Paste the signature into **Wallet → Look up a transaction** to resume later. If submission is uncertain, check the signature before retrying.

## Send test ETH on Sepolia

1. Choose **Send → Ethereum Sepolia → ETH**. Connect a local account, browser wallet or WalletConnect wallet with test ETH.
2. Enter a test recipient you control and an amount. **Estimate gas & review** reads the pending balance and estimates gas through your extension or PublicNode for local and paired wallets. No signature is requested at this stage.
3. Check the full recipient, amount, estimated fee and maximum total. Select **Edit transfer** to start over. For local signing enter the Kodofi password and select **Sign & send test ETH**. For a browser or paired wallet select **Continue to wallet** and verify the details again before approving.
4. After submission, use **Copy ID** to save the transaction hash. Kodofi checks PublicNode every 15 seconds until three confirmations, a failed execution or 24 automatic retries. You can paste the hash into **Wallet → Look up a transaction** later and select **Refresh**. Three confirmations are a display threshold. They do not imply network finality.

If the wallet reports an error without a clear rejection or transaction hash, check wallet activity before retrying. Kodofi never resubmits automatically.
