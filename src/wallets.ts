import { chains, publicId, evmIds, isEvm, type EvmChain, type Chain } from "./testnets.ts";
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
      | "eth_feeHistory" | "eth_maxPriorityFeePerGas" | "eth_sendTransaction" | "wallet_switchEthereumChain" | "eth_call" | "eth_getCode";
    params?: unknown[];
  }): Promise<unknown>;
};

type PublicKey = { toString(): string };
type LegacySolana = Events & {
  connect(): Promise<{ publicKey: PublicKey } | void | boolean>;
  publicKey?: PublicKey | null;
};
export type Providers = {
  ethereum?: Ethereum & { providers?: Ethereum[] };
  phantom?: { solana?: LegacySolana };
  solflare?: LegacySolana;
  standard?: StandardWallet;
  unisat?: Events & {
    requestAccounts(): Promise<unknown>;
    getAccounts?(): Promise<unknown>;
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
  checkReadOnly?(): Promise<boolean>;
  local?: LocalApproval; account?: number;
  walletName?: string;
  paired?: { name: string; expiry: number; chain: EvmChain | "devnet"; active(): boolean };
};

type StandardWallet = ReturnType<ReturnType<typeof getWallets>["get"]>[number];
const devnet = "solana:devnet";
const signing = "solana:signTransaction";

export type Choice = { name: string; providers: Providers; readOnly?: boolean };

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
  if (isEvm(chain)) return discover(optional(() => source.ethereum), announce);
  if (chain === "signet") return optional(() => source.unisat?.requestAccounts) ? [{ name: "UniSat", providers: source }] : [];
  const options: Choice[] = [];
  for (const standard of getWallets().get()) {
    const name = optional(() => standard.name.trim());
    if (!name || name.length > 60 || /[\p{Cc}\p{Cf}]/u.test(name) || !optional(() => supportsDevnet(standard))) continue;
    options.push({ name, providers: { standard } });
    if (options.length === 30) break;
  }
  const phantom = optional(() => source.phantom?.solana);
  const solflare = optional(() => source.solflare);
  if (typeof optional(() => phantom?.connect) === "function" && phantom && !options.some(w => w.name === "Phantom")) {
    options.push({ name: "Phantom", providers: { phantom: { solana: phantom } }, readOnly: true });
  }
  if (typeof optional(() => solflare?.connect) === "function" && solflare && !options.some(w => w.name === "Solflare")) {
    options.push({ name: "Solflare", providers: { solflare }, readOnly: true });
  }
  return options;
}

export function watchSolana(refresh: () => void, signal: AbortSignal) {
  const registry = getWallets();
  for (const event of ["register", "unregister"] as const) {
    const off = registry.on(event, refresh);
    signal.addEventListener("abort", off, { once: true });
  }
}

function supportsDevnet(wallet: StandardWallet) {
  const features = wallet.features as Partial<StandardConnectFeature & StandardEventsFeature & SolanaSignTransactionFeature>;
  return wallet.chains.includes(devnet) && typeof features["standard:connect"]?.connect === "function" &&
    typeof features["standard:events"]?.on === "function" && typeof features[signing]?.signTransaction === "function" &&
    features[signing].supportedTransactionVersions.includes("legacy");
}

export class WrongNetwork extends Error {}

export class AccountChanged extends Error {}

function matchesAccount(accounts: unknown, address: string) {
  return Array.isArray(accounts) && typeof accounts[0] === "string" &&
    accounts[0].toLowerCase() === address.toLowerCase();
}

// Recheck permission without opening a prompt. A mobile webview can suspend
// event delivery while the user changes accounts in the native app.
export async function checkEthereum(ethereum: Ethereum, address: string, signal?: AbortSignal, chain: EvmChain = "sepolia") {
  signal?.throwIfAborted();
  const authorized = await ethereum.request({ method: "eth_accounts" });
  signal?.throwIfAborted();
  if (!matchesAccount(authorized, address)) throw new AccountChanged();
  if (await ethereum.request({ method: "eth_chainId" }) !== evmIds[chain]) throw new WrongNetwork("Select " + chains[chain].label + " in your wallet.");
  signal?.throwIfAborted();
}

export async function switchEvmNetwork(ethereum: Ethereum, chain: EvmChain = "sepolia") {
  await ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId: evmIds[chain] }] });
  if (await ethereum.request({ method: "eth_chainId" }) !== evmIds[chain]) {
    throw new WrongNetwork("Select " + chains[chain].label + " in your wallet, then reconnect.");
  }
}

export async function connectStandard(wallet: StandardWallet, changed: () => void, signal?: AbortSignal): Promise<Connection> {
  signal?.throwIfAborted();
  if (!supportsDevnet(wallet)) throw new WrongNetwork("Select a wallet that supports Devnet transaction signing.");
  const registry = getWallets();
  const registered = registry.get().includes(wallet);
  const name = wallet.name;
  const features = wallet.features as Partial<StandardConnectFeature & StandardEventsFeature & SolanaSignTransactionFeature>;
  const signer = features[signing]!;
  const events = features["standard:events"]!;
  const adapter = features["standard:connect"]!;
  const [account] = (await adapter.connect()).accounts;
  signal?.throwIfAborted();
  if (!account?.chains.includes(devnet) || !account.features.includes(signing)) {
    throw new WrongNetwork("Select an account with Devnet signing enabled.");
  }
  const address = publicId("devnet", "address", account.address);
  let released = false;
  let unsubscribe: (() => void) | undefined;
  let off: (() => void) | undefined;
  function release() {
    if (released) return;
    released = true;
    off?.();
    optional(() => unsubscribe?.());
  }
  function invalidate() {
    if (released) return;
    release();
    changed();
  }
  const active = () => !released && optional(() => supportsDevnet(wallet) && (!registered || registry.get().includes(wallet)) &&
    wallet.accounts.some(a => a.address === address && a.chains.includes(devnet) && a.features.includes(signing))) === true;
  if (!active()) throw new AccountChanged();
  unsubscribe = events.on("change", event => {
    if (event.accounts || event.chains || event.features) invalidate();
  });
  if (released) { optional(unsubscribe); throw new AccountChanged(); }
  if (registered) off = registry.on("unregister", (...removed) => { if (removed.includes(wallet)) invalidate(); });
  return { address, release, walletName: name, solana: {
    active,
    async sign(transaction) {
      if (!active()) throw new AccountChanged();
      const results = await signer.signTransaction({ account, chain: devnet, transaction });
      if (!active()) throw new AccountChanged();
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
export async function connect(chain: Chain, providers: Providers, changed: () => void, signal?: AbortSignal,
  mode: "request" | "authorized" = "request"): Promise<Connection> {
  if (mode === "authorized" && !isEvm(chain)) throw new AccountChanged();
  signal?.throwIfAborted();
  const { label, wallet } = chains[chain];
  const missing = new Error("No " + wallet + " detected. Use a compatible browser extension or paste a public address.");
  const wrongChain = new WrongNetwork("Select " + label + " in your wallet, then reconnect.");
  let provider: Events;
  let ethereum: Ethereum | undefined;
  let checkReadOnly: Connection["checkReadOnly"];
  let events: string[];
  let account: string;
  if (isEvm(chain)) {
    const eth = providers.ethereum;
    if (!eth?.request) throw missing;
    if (await eth.request({ method: "eth_chainId" }) !== evmIds[chain]) throw wrongChain;
    signal?.throwIfAborted();
    account = first(await eth.request({ method: mode === "authorized" ? "eth_accounts" : "eth_requestAccounts" }));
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
    checkReadOnly = async () => (await btc.getChain()).enum === "BITCOIN_SIGNET" &&
      !!btc.getAccounts && first(await btc.getAccounts()) === account;
    provider = btc;
    events = ["accountsChanged", "networkChanged"];
  } else {
    if (providers.standard) {
      if (!getWallets().get().includes(providers.standard)) throw new AccountChanged();
      return connectStandard(providers.standard, changed, signal);
    }
    // Older injected providers can still expose a public key for reads.
    const sol = providers.phantom?.solana ?? providers.solflare;
    if (!sol?.connect) throw missing;
    const result = await sol.connect();
    signal?.throwIfAborted();
    const key = result && typeof result === "object" ? result.publicKey : sol.publicKey;
    if (result === false || !key) throw new AccountChanged();
    account = key.toString();
    checkReadOnly = async () => sol.publicKey?.toString() === account;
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
      if (ethereum && event === "chainChanged" && isEvm(chain) && value === evmIds[chain]) return;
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
    if (ethereum && isEvm(chain)) await checkEthereum(ethereum, address, signal, chain);
    if (!active) throw new AccountChanged();
    ready = true;
  } catch (error) {
    release();
    throw error;
  } finally {
    signal?.removeEventListener("abort", release);
  }
  return { address, release, ...(ethereum ? { ethereum } : {}),
    ...(checkReadOnly ? { checkReadOnly } : {}),
    ...(chain === "devnet" ? { walletName: providers.solflare ? "Solflare" : "Phantom" } : {}) };
}

export function connectionMessage(reason: unknown) {
  if (typeof reason === "object" && reason !== null && "code" in reason && reason.code === 4001) {
    return "Connection declined. You can still use a public example.";
  }
  return reason instanceof Error && /^(Select |No |Enter a valid )/.test(reason.message)
    ? reason.message : "Wallet connection failed. Check your extension or use a public address.";
}
