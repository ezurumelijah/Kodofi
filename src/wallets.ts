import { chains, publicId, sepoliaId, type Chain } from "./testnets.ts";
import type { BitcoinSigner } from "./signet.ts";
import { getWallets } from "@wallet-standard/app";
import type { StandardConnectFeature, StandardEventsFeature } from "@wallet-standard/features";
import type { SolanaSignTransactionFeature } from "@solana/wallet-standard-features";

type Events = {
  on(event: string, callback: () => void): void;
  removeListener(event: string, callback: () => void): void;
};

export type Ethereum = Events & {
  isMetaMask?: boolean;
  request(options: {
    method: "eth_chainId" | "eth_requestAccounts" | "eth_accounts" | "eth_getBalance" | "eth_estimateGas"
      | "eth_feeHistory" | "eth_maxPriorityFeePerGas" | "eth_sendTransaction" | "wallet_switchEthereumChain" | "eth_call";
    params?: unknown[];
  }): Promise<unknown>;
};

export type Providers = {
  ethereum?: Ethereum & { providers?: Ethereum[] };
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
export type LocalApproval = {
  approve<T>(password: string, signal: AbortSignal, expires: number, submit: () => Promise<T>): Promise<T>;
};
export type Connection = {
  address: string; release(): void; ethereum?: Ethereum; solana?: SolanaSigner; bitcoin?: BitcoinSigner;
  local?: LocalApproval; account?: number;
  paired?: { name: string; expiry: number };
};

type StandardWallet = ReturnType<ReturnType<typeof getWallets>["get"]>[number];
const devnet = "solana:devnet";
const signing = "solana:signTransaction";

export type Choice = { name: string; providers: Providers };

// A competing extension can expose a throwing getter on window.ethereum
// or one of its fields. Keep independent discovery and local wallets usable.
function optional<T>(read: () => T) {
  try { return read(); } catch { return undefined; }
}

export function isMetaMask(choice: Choice) {
  return choice.name === "MetaMask" || optional(() => choice.providers.ethereum?.isMetaMask) === true;
}

export function discoverEthereum(target: EventTarget, onNew?: () => void) {
  const announced = new Map<Ethereum, string>();
  target.addEventListener("eip6963:announceProvider", event => {
    const data = optional(() => (event as CustomEvent).detail);
    const name = optional(() => data?.info?.name);
    const provider = optional(() => data?.provider);
    if (typeof name !== "string" || !name.trim() || typeof optional(() => provider?.request) !== "function" ||
      /[\p{Cc}\p{Cf}]/u.test(name)) return;
    // Only use the wallet's plain text name. Never load an announced icon or URL.
    if (announced.size < 30 && !announced.has(provider)) {
      announced.set(provider, name.trim().slice(0, 60));
      onNew?.();
    }
  });
  return (injected?: Providers["ethereum"], announce = true): Choice[] => {
    if (announce) target.dispatchEvent(new Event("eip6963:requestProvider"));
    const available = new Map(announced);
    const providers = optional(() => injected?.providers);
    const legacy = Array.isArray(providers) && providers.length ? providers.slice(0, 30) : [injected];
    for (const provider of legacy) {
      if (provider && typeof optional(() => provider.request) === "function" && !available.has(provider)) {
        const name = optional(() => provider.isMetaMask) ? "MetaMask" : "Browser wallet" + (available.size ? " " + (available.size + 1) : "");
        available.set(provider, name);
      }
    }
    return Array.from(available, ([ethereum, name]) => ({ name, providers: { ethereum } }));
  };
}

export function extensionChoices(chain: Chain, source: Providers, discover: ReturnType<typeof discoverEthereum>,
  announce = true): Choice[] {
  if (chain === "sepolia") return discover(optional(() => source.ethereum), announce);
  if (chain === "signet") return optional(() => source.unisat?.requestAccounts) ? [{ name: "UniSat", providers: source }] : [];
  const phantom = optional(() => source.phantom?.solana?.connect) || getWallets().get().some(wallet => wallet.name === "Phantom");
  return phantom ? [{ name: "Phantom", providers: source }] : [];
}

export class WrongNetwork extends Error {}

export class AccountChanged extends Error {}

function matchesAccount(accounts: unknown, address: string) {
  return Array.isArray(accounts) && typeof accounts[0] === "string" &&
    accounts[0].toLowerCase() === address.toLowerCase();
}

// Recheck permission without opening a prompt. A mobile webview can suspend
// event delivery while the user changes accounts in the native app.
export async function checkEthereum(ethereum: Ethereum, address: string, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const authorized = await ethereum.request({ method: "eth_accounts" });
  signal?.throwIfAborted();
  if (!matchesAccount(authorized, address)) throw new AccountChanged();
  if (await ethereum.request({ method: "eth_chainId" }) !== sepoliaId) throw new WrongNetwork("Select Sepolia in your wallet.");
  signal?.throwIfAborted();
}

export async function switchToSepolia(ethereum: Ethereum) {
  await ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId: sepoliaId }] });
  if (await ethereum.request({ method: "eth_chainId" }) !== sepoliaId) {
    throw new WrongNetwork("Select Sepolia in your wallet, then reconnect.");
  }
}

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

// Only a wallet selection may request an account. Switching is a separate action.
export async function connect(chain: Chain, providers: Providers, changed: () => void, signal?: AbortSignal): Promise<Connection> {
  signal?.throwIfAborted();
  const { label, wallet } = chains[chain];
  const missing = new Error("No " + wallet + " detected. Use a compatible browser extension or paste a public address.");
  const wrongChain = new WrongNetwork("Select " + label + " in your wallet, then reconnect.");
  let provider: Events;
  let ethereum: Ethereum | undefined;
  let events: string[];
  let account: string;
  if (chain === "sepolia") {
    const eth = providers.ethereum;
    if (!eth?.request) throw missing;
    if (await eth.request({ method: "eth_chainId" }) !== sepoliaId) throw wrongChain;
    signal?.throwIfAborted();
    account = first(await eth.request({ method: "eth_requestAccounts" }));
    signal?.throwIfAborted();
    provider = eth;
    ethereum = eth;
    events = ["accountsChanged", "chainChanged", "disconnect"];
  } else if (chain === "signet") {
    const btc = providers.unisat;
    if (!btc?.requestAccounts || !btc.getChain) throw missing;
    account = first(await btc.requestAccounts());
    signal?.throwIfAborted();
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
  signal?.throwIfAborted();
  const address = publicId(chain, "address", account);
  if (ethereum && /^0x0{40}$/i.test(address)) throw new AccountChanged();
  if (!provider.on || !provider.removeListener) throw missing;
  let active = true;
  let ready = false;
  // Some wallets echo the permission just granted once the webview resumes.
  const subscriptions = events.map(event => {
    const listener = (value?: unknown) => {
      if (ethereum && event === "accountsChanged" && matchesAccount(value, address)) return;
      if (ethereum && event === "chainChanged" && value === sepoliaId) return;
      invalidate();
    };
    return { event, listener };
  });
  function release() {
    if (!active) return;
    active = false;
    for (const { event, listener } of subscriptions) {
      try { provider.removeListener(event, listener); } catch { /* The provider may already be gone. */ }
    }
  }
  function invalidate() {
    if (!active) return;
    release();
    if (ready) changed();
  }
  signal?.addEventListener("abort", release, { once: true });
  try {
    for (const { event, listener } of subscriptions) {
      if (!active) throw new AccountChanged();
      provider.on(event, listener);
    }
    if (ethereum) await checkEthereum(ethereum, address, signal);
    if (!active) throw new AccountChanged();
    ready = true;
  } catch (error) {
    release();
    throw error;
  } finally {
    signal?.removeEventListener("abort", release);
  }
  return { address, release, ...(ethereum ? { ethereum } : {}) };
}

export function connectionMessage(reason: unknown) {
  if (typeof reason === "object" && reason !== null && "code" in reason && reason.code === 4001) {
    return "Connection declined. You can still use a public example.";
  }
  return reason instanceof Error && /^(Select |No |Enter a valid )/.test(reason.message)
    ? reason.message : "Wallet connection failed. Check your extension or use a public address.";
}
