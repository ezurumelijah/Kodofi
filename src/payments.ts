import { assets, quantityOf, valueInCents, type Asset, type Changes, type Ticker } from "./portfolio.ts";
import type { Balance } from "./transfer.ts";
import { matchesNetwork } from "./addresses.ts";

export const networks = {
  BTC: { label: "Bitcoin", fee: 1200n },
  ETH: { label: "Ethereum", fee: 650_000_000_000_000n },
  SOL: { label: "Solana", fee: 5000n },
  AVAX: { label: "Avalanche C-Chain", fee: 1_000_000_000_000_000n },
} as const;
export type Network = keyof typeof networks;
export const routes: Record<Ticker, readonly Network[]> = {
  BTC: ["BTC"], ETH: ["ETH"], SOL: ["SOL"], AVAX: ["AVAX"], USDC: ["SOL", "ETH", "AVAX"],
};

export function assetFor(symbol: string): Asset {
  const asset = assets.find(a => a.symbol === symbol);
  if (!asset) throw new Error("Choose an asset in this wallet.");
  return asset;
}

export function parseAmount(input: string, asset: { symbol: string; decimals: number }): bigint {
  const text = input.trim();
  if (text.length > 40 || !/^(0|[1-9]\d*)(\.\d+)?$/.test(text)) {
    throw new Error("Enter a decimal amount without commas.");
  }
  const [whole, fraction = ""] = text.split(".");
  if (fraction.length > asset.decimals) {
    throw new Error(asset.symbol + " supports up to " + asset.decimals + " decimal places.");
  }
  const units = BigInt(whole + fraction.padEnd(asset.decimals, "0"));
  if (units === 0n) throw new Error("Enter an amount greater than zero.");
  return units;
}

// Receive requests are always fictional. A public address is allowed only
// for simulated sends on an explicitly selected asset and network.
export function address(asset: Asset, network: Network, account: string) {
  if (!routes[asset.symbol].includes(network)) throw new Error("Choose a supported network.");
  if (!/^[A-F0-9]{8}$/.test(account)) throw new Error("Invalid demo account.");
  return ["KODO", asset.symbol, network, account].join("-");
}

export type Route = Pick<Draft, "symbol" | "network">;
export function readRequest(text: string, selected?: Route) {
  const raw = text.trim();
  if (selected && !raw.startsWith("KODO-")) {
    const { symbol, network } = selected;
    const asset = assetFor(symbol);
    if (!routes[symbol].includes(network)) throw new Error("Choose a supported network.");
    if (!matchesNetwork(raw, network)) {
      const label = network === "BTC" ? "Bitcoin mainnet" : networks[network].label;
      throw new Error("Enter a " + label + " public address or use the sample.");
    }
    return { asset, network, recipient: raw, amount: "" };
  }
  const match = /^KODO-([A-Z]+)-([A-Z]+)-([0-9A-F]{8})(?:\?amount=([0-9.]+))?$/.exec(text.trim());
  if (!match) throw new Error("Use a Kodofi demo address or choose the sample recipient.");
  const asset = assetFor(match[1]!);
  const network = match[2] as Network;
  const recipient = address(asset, network, match[3]!);
  const amount = match[4] ?? "";
  if (amount) parseAmount(amount, asset);
  return { asset, network, recipient, amount };
}

export type Draft = Readonly<{
  direction: "send" | "receive";
  symbol: Ticker;
  network: Network;
  recipient: string;
  amount: string;
}>;

export type Payment = Readonly<{
  id: number;
  draft: Draft;
  amount: bigint;
  fee: bigint;
  remaining: bigint;
  usd: bigint;
  feeUsd: bigint;
}>;

export type Entry = Payment & Readonly<{ time: number; opening: bigint }>;

export type Session = Readonly<{
  account: string;
  changes: Changes;
  entries: readonly Entry[];
}>;

export function startSession(account: string): Session {
  return { account, changes: {}, entries: [] };
}

export function spendable(asset: Asset, network: Network, session: Session, receipt: Balance) {
  const available = quantityOf(asset, { available: receipt.available, changes: session.changes });
  const max = available - (asset.symbol === network ? networks[network].fee : 0n);
  return max < 0n ? 0n : max;
}

export function review(draft: Draft, session: Session, receipt: Balance): Payment {
  const { symbol, network, direction } = draft;
  const asset = assetFor(symbol);
  const mine = address(asset, network, session.account);
  const request = readRequest(draft.recipient, direction === "send" ? draft : undefined);
  if (symbol !== request.asset.symbol) throw new Error("The address is for a different asset.");
  if (network !== request.network) throw new Error("The address is for " + networks[request.network].label + ".");
  if (direction === "send" && request.recipient === mine) throw new Error("This is your own demo address.");
  if (direction === "receive" && request.recipient !== mine) throw new Error("Use your own receive address.");
  if (request.amount && parseAmount(request.amount, asset) !== parseAmount(draft.amount, asset)) {
    throw new Error("The requested amount differs from your entry.");
  }
  return quote({ ...draft, amount: draft.amount.trim(), recipient: request.recipient }, session, receipt);
}

function quote(draft: Draft, session: Session, receipt: Balance): Payment {
  if (receipt.stale || receipt.status === "Review") {
    throw new Error("Resume the transfer simulator until balances are current.");
  }
  const { symbol, network, direction } = draft;
  const asset = assetFor(symbol);
  const amount = parseAmount(draft.amount, asset);
  if (direction === "receive" && valueInCents(amount, asset.decimals, asset.price) > 100_000_000n) {
    throw new Error("Keep each simulated deposit within $1,000,000.");
  }
  const fee = direction === "send" ? networks[network].fee : 0n;
  const wallet = { available: receipt.available, changes: session.changes };
  const available = quantityOf(asset, wallet);
  const native = assetFor(network);
  const remaining = direction === "receive" ? available + amount
    : available - amount - (symbol === network ? fee : 0n);
  if (remaining < 0n) throw new Error("Insufficient " + symbol + " after fees. Try Max or a smaller amount.");
  if (fee > quantityOf(native, wallet)) throw new Error("Insufficient " + network + " for the fee. Choose another network.");
  return {
    id: session.entries.length + 1, draft,
    amount, fee, remaining, usd: valueInCents(amount, asset.decimals, asset.price),
    feeUsd: valueInCents(fee, native.decimals, native.price),
  };
}

export function confirm(payment: Payment, session: Session, receipt: Balance, time = Date.now()): Session {
  // Confirm only the next reviewed entry. A repeat click cannot post it again.
  if (payment.id <= session.entries.length) return session;
  const current = review(payment.draft, session, receipt);
  if (payment.id !== current.id || payment.remaining !== current.remaining ||
      payment.fee !== current.fee || payment.amount !== current.amount) {
    throw new Error("Balances changed. Review this transfer again.");
  }
  const raw = current.draft.recipient;
  const recipient = raw.startsWith("KODO-") ? raw : raw.slice(0, 8) + "…" + raw.slice(-6);
  return post({ ...current, draft: { ...current.draft, recipient }, time, opening: receipt.available }, session);
}

// A shortened recipient is a display label. Only replay can accept one.
export function restoreEntry(draft: Draft, session: Session, receipt: Balance, time: number): Session {
  if (draft.direction === "send" && /^[A-Za-z0-9]{8}…[A-Za-z0-9]{6}$/.test(draft.recipient)) {
    address(assetFor(draft.symbol), draft.network, session.account);
    return post({ ...quote(draft, session, receipt), time, opening: receipt.available }, session);
  }
  if (!draft.recipient.startsWith("KODO-") || draft.recipient.includes("?")) throw new Error("Invalid receipt");
  return post({ ...review(draft, session, receipt), time, opening: receipt.available }, session);
}

function post(current: Entry, session: Session): Session {
  const { symbol, direction, network } = current.draft;
  const changes = { ...session.changes };
  changes[symbol] = (changes[symbol] ?? 0n) + (direction === "send" ? -current.amount : current.amount);
  if (current.fee) changes[network] = (changes[network] ?? 0n) - current.fee;
  return { ...session, changes, entries: [...session.entries, current] };
}

export function canReplay(session: Session, next: Balance) {
  return next.available + (session.changes.USDC ?? 0n) >= 0n;
}
