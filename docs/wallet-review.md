# Kodofi wallet review · v1.3

**Use test accounts only.** The code and browser checks cover Kodofi’s public web app. Native app routing, approval in a real wallet and transfers of funded test assets still need device testing. The local signer has not had an independent security audit.

## Solana and WalletConnect

The [Solana chooser](../src/connect-ui.ts) lists compatible Wallet Standard providers and separates address-only connections from signing accounts. The [mobile checks](../test/mobile.browser.mjs) simulate wallet registration after page load, rejected requests, return from the background and a selected account disappearing. The [transfer tests](../test/devnet.test.mjs) use temporary signers and intercepted Devnet responses.

For a physical device check, use a separate test account on each device.

1. In Android Chrome and iOS Chrome, choose **Solana Devnet → Connect wallet**. Open Phantom, repeat with Solflare and check that the app shows the public Kodofi URL, Devnet and a blank form. Verify the copy fallback. Access should require a wallet selection.
2. In a wallet with Devnet support over WalletConnect, scan the code from a second screen or paste the private pairing URI. Return to the original tab and compare addresses. Switch between two paired wallets, disconnect one, then change networks. Confirm the old address and amount are cleared.
3. With test assets, reject a request, then check a separately approved test SOL transfer and a test USDC transfer against the Devnet explorer. Record the device, browser and wallet versions and the transaction results. Keep pairing codes, credentials and backup files private.

## Direct MetaMask connection

In mobile Chrome, the earlier chooser relied on a provider already present on the page. Installing the MetaMask app alone did not give that page a provider in our reproduction. Kodofi now uses [MetaMask’s app link](https://docs.metamask.com/metamask-connect/evm/guides/metamask-exclusive/use-deeplinks/) to open the public site in MetaMask’s browser. A copyable URL covers devices that open an intermediate page or block app links.

The [chooser](../src/connect-ui.ts) sends a fixed public destination with a chooser flag. It excludes the referring URL, original query, fragment, recipient, amount and local wallet data. The link service receives the request to open Kodofi. A fork should set and test its own destination before distribution. **Chrome stays disconnected.** This implementation creates no remote session, and the transfer form starts empty in the app.

## Findings and changes

| Finding | Change | Automated check |
| --- | --- | --- |
| Chrome offered no route to the installed app. | Added **Open in MetaMask** and **Copy Kodofi link** for mobile Sepolia. A blocked clipboard reveals selectable text. | [Browser tests](../test/mobile.browser.mjs) check the exact link, absence of a referrer, narrow layouts and network scope. |
| Wallet injection can be delayed or fail alongside another extension. | Listen for [EIP-6963](https://eips.ethereum.org/EIPS/eip-6963) announcements and initialisation, probe briefly and allow manual refresh. Provider names render as text. | The chooser handles delayed injection, broken getters and independent announcements. |
| A slow preflight could prompt after dismissal. Account changes can occur during consent or backgrounding. | Cancel obsolete checks. Verify the selected account and Sepolia after consent, on return and before submission using [EIP-1193](https://eips.ethereum.org/EIPS/eip-1193) requests. Release listeners and clear the active form and QR on invalidation. | [Provider tests](../test/wallets.test.mjs) and browser tests cover cancellation, rejected or pending requests, identical events and lost permission. |
| A suspended page can delay an idle timer. | Check deadlines directly on form and review actions. Clear local password fields when hidden. | A browser test advances the clock without firing the timer. [Vault tests](../test/vault.test.mjs) cover recovery and approval expiry. |
| Leaving Send during a prompt could lose the transaction ID. | Keep a late ID under its original network in Updates. Flag ambiguous submission. Clearing Updates or opening Demo invalidates pending records. | Browser tests check navigation and clearing. [Signet](../test/signet.test.mjs) and [Devnet](../test/devnet.test.mjs) tests interrupt a simulated submission and check that only one attempt occurred. |
| A confirmed hash could describe a different transfer. | Compare the receipt to the retained review on Sepolia and Devnet. Surface a mismatch in the result and Updates and suppress receipt download. Recheck token account creation rent before signing on Devnet. | A browser fixture returns the wrong recipient for a mined hash. The Devnet suite changes rent after review. |

## What the checks cover

Run these from the repository root with Node.js 22.19 or recent Node.js 24 and Google Chrome installed.

```sh
npm ci --ignore-scripts
npm run verify
npm run test:browser
npm audit --audit-level=moderate
```

- **Build and tests.** The v1.3 checks include type checking, 122 unit tests, 13 Chrome wallet checks and cross-browser backup recovery. Chrome uses Android and iPhone viewport, touch and user-agent settings. Both layouts run in Chromium. The test harness intercepts app links and network traffic.
- **Additional browser checks.** Disposable profiles covered desktop provider discovery, local account creation, backup download and restore, wrong passwords, duplicate backups, account switching and idle lock. Transfer checks exercised test ETH, SOL, BTC and USDC with intercepted submissions. Other checks covered QR downloads and decoding, activity filters, CSV export, address book removal, demo reset and stale tabs.
- **Dependencies and release.** Playwright Core is a development dependency. The offline demo builds to one HTML file. WalletConnect loads a separate SDK bundle on demand. The lockfile audit reported zero known vulnerabilities at review time. A local secret scan passed. These checks cannot establish that every dependency or deployment is safe.

## Phone acceptance checklist

Use a disposable MetaMask test account with Sepolia enabled. No funds or signatures are needed for these steps.

1. Open [Kodofi](https://ezurumelijah.github.io/Kodofi/) in Chrome on Android and iOS separately. Choose **Ethereum Sepolia → Connect wallet → Open in MetaMask**. Verify the origin and path inside the app. If the link opens a web page, paste the copied Kodofi URL into the in-app browser.
2. Wait for **MetaMask** to appear. Verify that the landing page alone leaves account access untouched. Tap the wallet name and decline once. Retry and approve. If switching fails, select Sepolia inside MetaMask and retry. Already authorised accounts may reconnect silently.
3. Compare the full public address in both apps and choose **Check balance**. No signing prompt should appear. Open **Receive**, switch accounts or revoke permission in MetaMask, then return. The previous account and QR should disappear when access changes.
4. Disconnect. Verify the Chrome tab remains separate. Repeat with the phone locked during approval and with app links disabled. Record OS, browser and app versions, the last visible step and any redacted error. Never collect recovery phrases, passwords, keys or backup files.

## Remaining limits and priorities

1. **Device coverage.** Test the native handoff on physical Android and iOS devices and real desktop extensions. Provider names and flags are self-reported. Verify the site and selected wallet in the wallet’s own prompt.
2. **Signing and custody.** Before any production use, isolate the app on its own origin, review the deployment supply chain and obtain an independent wallet security audit. GitHub Pages projects under the same host share browser storage. Encrypted JSON backups are per account and require the original password. Contacts are stored unencrypted.
3. **Submission and recovery.** Test funded transfers with dedicated testnet accounts under controlled conditions. A wallet can keep a prompt open after navigation or omit a hash. Check wallet activity before retrying. Updates retain only 20 entries in this tab and disappear on reload, clearing or opening Demo. A confirmed status alone cannot verify the intended payment.
4. **Availability and privacy.** Lookups send public identifiers to network providers. History can be partial and rate limits can interrupt polling. The app does not run a background monitoring service. The offline demo has separate fictional balances and no authority over testnet accounts.
