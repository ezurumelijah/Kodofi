import { chains, publicId, sepoliaId, type Chain } from "./testnets.ts";
import { getWallets } from "@wallet-standard/app";
import type { StandardConnectFeature, StandardEventsFeature } from "@wallet-standard/features";
import type { SolanaSignTransactionFeature } from "@solana/wallet-standard-features";

type Events = {
  on(event: string, callback: () => void): void;
  removeListener(event: string, callback: () => void): void;
};

export type Ethereum = Events & {
  request(options: {
    method: "eth_chainId" | "eth_requestAccounts" | "eth_accounts" | "eth_getBalance" | "eth_estimateGas"
      | "eth_feeHistory" | "eth_maxPriorityFeePerGas" | "eth_sendTransaction";
    params?: unknown[];
  }): Promise<unknown>;
};

export type Providers = {
  ethereum?: Ethereum;
  phantom?: { solana?: Events & {
    connect(): Promise<{ publicKey: { toString(): string } }>;
  } };
  unisat?: Events & {
    requestAccounts(): Promise<unknown>;
    getChain(): Promise<{ enum: string }>;
  };
};

export type SolanaSigner = {
  active(): boolean;
  sign(bytes: Uint8Array): Promise<Uint8Array>;
};
export type Connection = { address: string; release(): void; ethereum?: Ethereum; solana?: SolanaSigner };

type StandardWallet = ReturnType<ReturnType<typeof getWallets>["get"]>[number];
const devnet = "solana:devnet";
const signing = "solana:signTransaction";

export async function connectPhantom(wallet: StandardWallet, changed: () => void): Promise<Connection> {
  const features = wallet.features as Partial<StandardConnectFeature & StandardEventsFeature & SolanaSignTransactionFeature>;
  const signer = features[signing];
  const events = features["standard:events"];
  const adapter = features["standard:connect"];
  if (!adapter || !events || !signer?.supportedTransactionVersions.includes("legacy") || !wallet.chains.includes(devnet)) {
    throw new Error("Select Devnet in Phantom and enable transaction signing.");
  }
  const [account] = (await adapter.connect()).accounts;
  if (!account?.chains.includes(devnet) || !account.features.includes(signing)) {
    throw new Error("Select a Phantom account that supports Devnet transfers.");
  }
  const address = publicId("devnet", "address", account.address);
  let released = false;
  const unsubscribe = events.on("change", event => {
    if (!released && (event.accounts || event.chains || event.features)) {
      release();
      changed();
    }
  });
  function release() {
    if (!released) {
      released = true;
      unsubscribe();
    }
  }
  const active = () => !released && wallet.chains.includes(devnet) && wallet.accounts.some(a =>
    a.address === address && a.chains.includes(devnet) && a.features.includes(signing));
  return { address, release, solana: {
    active,
    async sign(transaction) {
      if (!active()) throw new Error("Reconnect Phantom.");
      const results = await signer.signTransaction({ account, chain: devnet, transaction });
      if (results.length !== 1 || !results[0]?.signedTransaction) throw new Error("Invalid wallet response.");
      return results[0].signedTransaction;
    },
  } };
}

function first(accounts: unknown): string {
  if (!Array.isArray(accounts) || typeof accounts[0] !== "string") {
    throw new Error("No public account was shared. Unlock your wallet and try again.");
  }
  return accounts[0];
}

// Every call is initiated by the user. No switch, sign, send or key import.
export async function connect(chain: Chain, providers: Providers, changed: () => void): Promise<Connection> {
  const { label, wallet } = chains[chain];
  const missing = new Error("No " + wallet + " detected. Use a compatible browser extension or paste a public address.");
  const wrongChain = new Error("Select " + label + " in your wallet, then reconnect.");
  let provider: Events;
  let ethereum: Ethereum | undefined;
  let events: string[];
  let account: string;
  if (chain === "sepolia") {
    const eth = providers.ethereum;
    if (!eth?.request) throw missing;
    if (await eth.request({ method: "eth_chainId" }) !== sepoliaId) throw wrongChain;
    account = first(await eth.request({ method: "eth_requestAccounts" }));
    if (await eth.request({ method: "eth_chainId" }) !== sepoliaId) throw wrongChain;
    provider = eth;
    ethereum = eth;
    events = ["accountsChanged", "chainChanged", "disconnect"];
  } else if (chain === "signet") {
    const btc = providers.unisat;
    if (!btc?.requestAccounts || !btc.getChain) throw missing;
    account = first(await btc.requestAccounts());
    if ((await btc.getChain()).enum !== "BITCOIN_SIGNET") throw wrongChain;
    provider = btc;
    events = ["accountsChanged", "networkChanged"];
  } else {
    const standard = getWallets().get().find(wallet => wallet.name === "Phantom" && signing in wallet.features);
    if (standard) return connectPhantom(standard, changed);
    // Older injected providers can still expose a public key for reads.
    const sol = providers.phantom?.solana;
    if (!sol?.connect) throw missing;
    account = (await sol.connect()).publicKey.toString();
    provider = sol;
    events = ["accountChanged", "disconnect"];
  }
  const address = publicId(chain, "address", account);
  if (!provider.on || !provider.removeListener) throw missing;
  let active = true;
  function release() {
    if (!active) return;
    active = false;
    for (const event of events) provider.removeListener(event, invalidate);
  }
  function invalidate() {
    if (!active) return;
    release();
    changed();
  }
  for (const event of events) provider.on(event, invalidate);
  return { address, release, ...(ethereum ? { ethereum } : {}) };
}

export function connectionMessage(reason: unknown) {
  if (typeof reason === "object" && reason !== null && "code" in reason && reason.code === 4001) {
    return "Connection declined. You can still use a public example.";
  }
  return reason instanceof Error && /^(Select |No |Enter a valid )/.test(reason.message)
    ? reason.message : "Wallet connection failed. Check your extension or use a public address.";
}
