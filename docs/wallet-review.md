# Kodofi wallet review

**Use test accounts only.** The code and browser checks cover Kodofi’s public web app. Native app routing, approval in a real wallet and transfers of funded test assets still need device testing. The local signer has not had an independent security audit.

## Navigation, balances and activity

The [three tabs](wallet-guide.md) are Wallet, Swap and Charts. Switching networks keeps external accounts separate and clears drafts. Kodofi checks the saved account before restoring it. Browser tests exercise switching between simulated MetaMask and Phantom accounts, cancelled checks, permission changes and clearing WalletConnect pairings for just one network. Local wallets lock on network changes and when opening Charts, the token scanner or transaction details. Browser tests check navigation, responsive layout, address retention and draft removal. The clipboard button reads only on request. Tests cover blocked access, invalid input and a delayed result after switching networks.

Wallet requests native balances and supported USDC balances from the providers named in the chooser. Allocation includes one account per connected network. Recent activity belongs to the selected network. Polling runs once a minute while the overview is visible. Changing networks or disconnecting clears the data and cancels pending requests. An example or pasted address is read-only. The offline payment example has a separate build.

[Browser checks](../test/mobile.browser.mjs) verify automatic refresh, filtered activity, late results after an account change and clearing on disconnect. Desktop tests simulate a connected MetaMask extension and the case where the extension has permission after a reload. They also check the QR fallback and the Send and Receive switch. Separate checks verify that a token using the name USDC cannot enter USDC totals, that a wrong network does not receive the address and that a missing price prevents a combined P/L estimate. Holdings are manually entered and never sent to Coinbase. [Price tests](../test/spot.test.mjs) cover stale or mismatched data, fallback requests, outages and cancellation.

## BNB and swap checks

- [BNB tests](../test/bnb.test.mjs) check chain ID 97, reject mainnet and Sepolia, and match recent blocks to receipts. [Local signing tests](../test/vault.test.mjs) decode a signed BNB transfer with submission intercepted. A 32-block scan can miss activity. Scan older blocks or check BscScan Testnet.
- [Swap tests](../test/swap.test.mjs) cover both directions, minimum output, approval amounts, account changes, expiry, rejection, form cancellation and mismatched receipts. [WalletConnect tests](../test/walletconnect.test.mjs) reject copied swap requests and replays. Browser tests cover automatic estimates, delayed replies, fee failures, retries and expiry. A simulated extension can review a trade by providing only its account and network. The mobile browser suite exercises the quote through confirmation with mocked responses. It distinguishes the quote from the actual USDC credit and the total wallet balance. It checks the same credit in the activity row and transaction details. For USDC to ETH, the approval stops at a fresh review. The browser test checks that the second transaction requires new consent and both sides of the trade appear in Wallet.
- Live checks used public data for quotes and unsigned simulations. On a local Anvil fork of Sepolia, a disposable account with 0.05 test ETH swapped 0.01 ETH. The browser reported a confirmed receipt and the account’s USDC increase matched the quote. A second local fork test verified that approving 100 USDC only charged gas and that a separate swap returned ETH. The resulting balances matched both transfers and fees. These tests did not broadcast to public Sepolia. A wallet can change a request and a permission can outlive the quote. Check the final prompt and verify any unused USDC allowance in your wallet.

## Transfer checks and recovery

- [Review rules](../src/safety.ts) limit proposed fees and flag similar addresses, contract recipients and disproportionate costs. ETH, BNB, SOL and token sends require a successful unsigned simulation at review and before submission. Signet uses local transaction checks. Public data providers and the signing wallet can still disagree.
- [Offline recovery](../src/recovery.ts) is active only on a top-level local file with Web Crypto. Its network policy, separate bundle and lack of storage limit accidental disclosure. A modified download, malicious extension, compromised host or screen recording can still expose secrets. Use only disposable Kodofi test words. Password changes affect only the exported copy.
- [Recovery checks](../test/recovery.browser.mjs) confirm that hosted pages have no active phrase fields, that different valid words fail confirmation and that the same three addresses survive recovery and a password change. Chrome runs this file test offline. The cross-browser tests cover the encrypted JSON import path.

## Solana and WalletConnect

The [Solana chooser](../src/connect-ui.ts) lists compatible Wallet Standard providers and separates address-only connections from signing accounts. The [mobile checks](../test/mobile.browser.mjs) simulate wallet registration after page load, rejected requests, return from the background and a selected account disappearing. The [transfer tests](../test/devnet.test.mjs) use temporary signers and intercepted Devnet responses.

For a physical device check, use a separate test account on each device.

1. In Android Chrome and iOS Chrome, choose **Solana Devnet → Connect wallet**. Open Phantom, repeat with Solflare and check that the app shows the public Kodofi URL, Devnet and a blank form. Verify the copy fallback. Access should require a wallet selection.
2. In a wallet with Devnet support over WalletConnect, scan the code from a second screen or paste the private pairing URI. Return to the original tab and compare addresses. Switch between two paired wallets, disconnect one, then change networks. Confirm the old address and amount are cleared from the new network. Switch back and confirm the previous address returns with a blank draft.
3. With test assets, reject a request, then check a separately approved test SOL transfer and a test USDC transfer against the Devnet explorer. Record the device, browser and wallet versions and the transaction results. Keep pairing codes, credentials and backup files private.

## Direct MetaMask connection

In mobile Chrome, the earlier chooser relied on a provider already present on the page. Installing the MetaMask app alone did not give that page a provider in our reproduction. Kodofi now uses [MetaMask’s app link](https://docs.metamask.com/metamask-connect/evm/guides/metamask-exclusive/use-deeplinks/) to open the public site in MetaMask’s browser. A copyable URL covers devices that open an intermediate page or block app links.

The [chooser](../src/connect-ui.ts) sends a fixed public destination with a chooser flag. It excludes the referring URL, original query, fragment, recipient, amount and local wallet data. The link service receives the request to open Kodofi. A fork should set and test its own destination before distribution. **Chrome stays disconnected.** This implementation creates no remote session, and the transfer form starts empty in the app.

## Findings and changes

| Finding | Change | Automated check |
| --- | --- | --- |
| Chrome offered no route to the installed app. | Added **Open in MetaMask** and **Copy Kodofi link** for Sepolia and BNB Testnet on mobile. A blocked clipboard reveals selectable text. | [Browser tests](../test/mobile.browser.mjs) check the exact link, absence of a referrer, narrow layouts and network scope. |
| Wallet injection can be delayed or fail alongside another extension. | Listen for [EIP-6963](https://eips.ethereum.org/EIPS/eip-6963) announcements and initialisation, probe briefly and allow manual refresh. Provider names render as text. | The chooser handles delayed injection, broken getters and independent announcements. |
| A slow preflight could prompt after dismissal. Account changes can occur during consent or backgrounding. | Cancel obsolete checks. Verify the selected account and selected test network after consent, on return and before submission using [EIP-1193](https://eips.ethereum.org/EIPS/eip-1193) requests. Release listeners and clear the active form and QR on invalidation. | [Provider tests](../test/wallets.test.mjs) and browser tests cover cancellation, rejected or pending requests, identical events and lost permission. |
| A suspended page can delay an idle timer. | Check deadlines directly on form and review actions. Clear local password fields when hidden. | A browser test advances the clock without firing the timer. [Vault tests](../test/vault.test.mjs) cover recovery and approval expiry. |
| Leaving Send during a prompt could lose the transaction ID. | Keep a late ID under its original network in the notification list. Flag ambiguous submission. Clearing notifications invalidates pending records. Wallet activity only shows records returned by network providers. | Browser tests check late results and navigation. [Signet](../test/signet.test.mjs) and [Devnet](../test/devnet.test.mjs) tests interrupt a simulated submission and check that only one attempt occurred. |
| A confirmed hash could describe a different transfer. | Compare the receipt to the retained review on Sepolia, BNB and Devnet. Surface a mismatch in the result and notification list and suppress receipt download. Recheck token account creation rent before signing on Devnet. | A browser fixture returns the wrong recipient for a mined hash. The Devnet suite changes rent after review. |

## What the checks cover

Run these from the repository root with Node.js 22.19 or recent Node.js 24 and Google Chrome installed.

```sh
npm ci --ignore-scripts
npm run verify
npm run test:browser
npm audit --audit-level=moderate
```

- **Browser restrictions.** Chrome checks that the built wallet loads, refuses an extra inline script, skips startup in an iframe and blocks a modified WalletConnect download. The browser tests use the real SDK file with a simulated session API. A compromised host could replace the page and its policy together. A dedicated production host should also enforce `frame-ancestors 'none'` through an HTTP response header.
- **Build and tests.** The workflow checks types, runs unit and browser tests, then verifies encrypted backup recovery across Chrome, Firefox and WebKit. Chrome uses Android and iPhone viewport, touch and user-agent settings. Both layouts run in Chromium. The test harness intercepts app links and network traffic.
- **Additional browser checks.** Disposable profiles covered desktop provider discovery, local account creation, backup download and restore, wrong passwords, duplicate backups, account switching and idle lock. Transfer checks exercised test ETH, SOL, BTC and USDC with intercepted submissions. Other checks covered QR downloads and decoding, activity filters, CSV export, address book removal, stale tabs and clearing wallet activity.
- **Dependencies and release.** Playwright Core is a development dependency. The offline payment example has its own build outside the published directory. WalletConnect loads a separate SDK bundle on demand. The lockfile audit reported zero known vulnerabilities at review time. A local secret scan passed. These checks cannot establish that every dependency or deployment is safe.

## Phone acceptance checklist

Use a disposable MetaMask test account with Sepolia enabled. No funds or signatures are needed for these steps.

1. Open [Kodofi](https://ezurumelijah.github.io/Kodofi/) in Chrome on Android and iOS separately. Choose **Ethereum Sepolia → Connect wallet → Open in MetaMask**. Verify the origin and path inside the app. If the link opens a web page, paste the copied Kodofi URL into the in-app browser. Repeat with BNB Testnet and verify chain ID 97.
2. Wait for **MetaMask** to appear. Verify that the landing page alone leaves account access untouched. Tap the wallet name and decline once. Retry and approve. If switching fails, select the chosen test network inside MetaMask and retry. Already authorised accounts may reconnect silently.
3. Compare the full public address in both apps and check that the balance and activity load. No signing prompt should appear. Open **Receive**, switch accounts or revoke permission in MetaMask, then return. The previous account and QR should disappear when access changes.
4. Disconnect. Verify the Chrome tab remains separate. Repeat with the phone locked during approval and with app links disabled. Record OS, browser and app versions, the last visible step and any redacted error. Never collect recovery phrases, passwords, keys or backup files.

## Remaining limits and priorities

1. **Device coverage.** Test the native handoff on physical Android and iOS devices and real desktop extensions. Provider names and flags are self-reported. Verify the site and selected wallet in the wallet’s own prompt.
2. **Signing and custody.** Before any production use, isolate the app on its own origin, review the deployment supply chain and obtain an independent wallet security audit. GitHub Pages projects under the same host share browser storage. Encrypted JSON backups are per account and require the original password. Contacts are stored unencrypted.
3. **Submission and recovery.** Test funded transfers with dedicated testnet accounts under controlled conditions. A wallet can keep a prompt open after navigation or omit a hash. Check wallet activity before retrying. The bell holds 20 updates. Pending public IDs can survive a reload in the same tab for up to 24 hours. Clear updates on a shared device. Restoring an ID never restores the original transfer review. A confirmed status alone cannot verify the intended payment.
4. **Availability and privacy.** Lookups send public identifiers to network providers. History can be partial and rate limits can interrupt polling. The app does not run a background monitoring service. The offline demo has separate fictional balances and no authority over testnet accounts.
