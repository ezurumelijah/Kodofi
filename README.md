# Kodofi · Multichain crypto wallet

[**Open Kodofi**](https://ezurumelijah.github.io/Kodofi/) · [Wallet guide](docs/wallet-guide.md) · [Development](docs/development.md) · [Security review and limitations](docs/wallet-review.md)

Kodofi is a browser wallet for sending and receiving crypto, checking balances and reviewing transactions. Wallet shows test balances, live prices, total estimated value and allocation by asset. Swap test ETH and USDC on Sepolia. Connect MetaMask, Phantom, Solflare or WalletConnect, or create an encrypted local wallet.

**Test networks only.** Kodofi supports Ethereum Sepolia, BNB Smart Chain Testnet, Solana Devnet and Bitcoin Signet. Never use real funds or an existing recovery phrase. The local wallet is unaudited.

## Try it without connecting

1. Open **Wallet** and select **Try example** to see a public account’s ETH, USDC and allocation.
2. Select **View ETH activity** and choose a transaction to verify it.
3. In [**Swap**](https://ezurumelijah.github.io/Kodofi/#swap), select **Try example** for a live quote without signing.

[![Kodofi showing total assets, allocation and balances for a public Sepolia account](docs/wallet-home.png)](https://ezurumelijah.github.io/Kodofi/#wallet)

## Built with

Vanilla TypeScript, HTML, CSS, Web Crypto and IndexedDB. The wallet checks recipients and fees before signing. Playwright tests cover mobile navigation, wallet connections and encrypted backup recovery.

## Run locally

Run these commands from the repository root with Node.js 22.19 or 24.

```sh
npm ci --ignore-scripts
npm run verify
```

Open `dist/index.html`. See [local setup](docs/development.md#run-locally) for browser extensions, WalletConnect and browser tests.

## License

[Apache 2.0](LICENSE) for Kodofi. The optional WalletConnect SDK has [separate terms](docs/development.md#license).

Portions © 2025 Reown, Inc. All Rights Reserved
