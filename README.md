# Kodofi · Multichain crypto wallet

[**Open Kodofi**](https://ezurumelijah.github.io/Kodofi/) · [Wallet guide](docs/wallet-guide.md) · [Development](docs/development.md) · [Security review and limitations](docs/wallet-review.md)

Kodofi is a browser wallet for checking balances, sending and receiving crypto, and verifying transfers across Ethereum, Solana and Bitcoin. Connect MetaMask, Phantom, Solflare or WalletConnect, or create an encrypted local wallet.

**Test networks only.** Kodofi uses Ethereum Sepolia, Solana Devnet and Bitcoin Signet. Never use real funds or an existing recovery phrase. The local wallet is unaudited.

## Try it without connecting

1. Open **Wallet** and select **Try example** to check a public Sepolia balance.
2. Select **Follow this address**, then open **History** and choose a transaction to verify it on the network.

[![Kodofi showing a public Sepolia account and its live balance](docs/wallet-home.png)](https://ezurumelijah.github.io/Kodofi/#wallet)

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
