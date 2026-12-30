import { assetFor, networks, type Entry } from "./payments.ts";
import { quantityText, type Ticker } from "./portfolio.ts";
import { scenarios } from "./scenarios.ts";
import type { Wallet } from "./storage.ts";
import { TARGET, type Balance } from "./transfer.ts";

export type Activity = Readonly<{
  id: string;
  time: number;
  type: "Sent" | "Received" | "Deposit";
  symbol: Ticker;
  amount: string;
  network: string;
  recipient: string;
  status: string;
  fee: string;
  feeAsset: Ticker;
  detail: string;
  entry?: Entry;
}>;

export function paymentRow(entry: Entry): Activity {
  const { id, time, amount, draft, fee, remaining } = entry;
  const { symbol, network, recipient } = draft;
  const asset = assetFor(symbol);
  return {
    id: "#" + id, time, type: draft.direction === "send" ? "Sent" : "Received",
    symbol, amount: quantityText(amount, asset.decimals), network: networks[network].label,
    recipient, status: "Completed", fee: quantityText(fee, assetFor(network).decimals),
    feeAsset: network, detail: "Balance after transfer  " + quantityText(remaining, asset.decimals) + " " + symbol,
    entry,
  };
}

// A replay changes one deposit in place. Do not append a new credit on each step.
export function activity({ replay, session }: Wallet, balance: Balance) {
  const simulator: Activity = {
    id: "Simulator", time: replay.time, type: "Deposit", symbol: "USDC",
    amount: quantityText(replay.amount, assetFor("USDC").decimals),
    network: scenarios[replay.active]!.name, recipient: "", status: balance.stale ? "Stale" : balance.status,
    fee: "0", feeAsset: "USDC", detail: balance.confirmations + " of " + TARGET + " confirmations",
  };
  return [...session.entries.map(paymentRow).reverse(), simulator].sort((a, b) => b.time - a.time);
}

export type Filters = { search: string; asset: string; status: string; type: string; from: string; to: string };

export function filterRows(rows: Activity[], filters: Filters) {
  const { asset, status, type, from, to } = filters;
  const terms = filters.search.trim().toLowerCase().split(/\s+/);
  return rows.filter(row => {
    if (asset && row.symbol !== asset || status && row.status !== status || type && row.type !== type) return false;
    const date = new Date(row.time);
    const local = [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(n => String(n).padStart(2, "0")).join("-");
    if (from && local < from || to && local > to) return false;
    const haystack = [row.id, row.type, row.symbol, assetFor(row.symbol).name, row.network,
      row.recipient, row.status].join(" ").toLowerCase();
    return terms.every(term => haystack.includes(term));
  });
}

export function csv(rows: Activity[]) {
  const header = ["Mode", "ID", "Updated (UTC)", "Type", "Asset", "Amount", "Network or scenario",
    "Recipient (public addresses shortened)", "Status", "Fee", "Fee asset"];
  const data = rows.map(row => ["Simulation", row.id, new Date(row.time).toISOString(), row.type, row.symbol,
    row.amount.replaceAll(",", ""), row.network, row.recipient, row.status,
    row.fee.replaceAll(",", ""), row.fee === "0" ? "" : row.feeAsset]);
  return [header, ...data].map(fields => fields.map(field =>
    '"' + field.replaceAll('"', '""') + '"').join(",")).join("\r\n") + "\r\n";
}

export function receiptText(row: Activity) {
  return [
    "KODOFI   /   DEMO RECEIPT   /   " + row.id,
    "Simulation only. No blockchain transaction or real payment occurred.",
    "", "Updated (UTC)  " + new Date(row.time).toISOString(),
    row.type + "  " + row.amount + " " + row.symbol,
    "Status  " + row.status,
    (row.entry ? "Network  " : "Scenario  ") + row.network,
    ...(row.recipient ? ["Recipient  " + row.recipient] : []),
    "Fee  " + (row.fee === "0" ? "None" : row.fee + " " + row.feeAsset),
    row.detail, "",
  ].join("\n");
}
