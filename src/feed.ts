import type { Entry } from "./activity.ts";
import { quantityText } from "./portfolio.ts";
import { chains } from "./testnets.ts";

export function searchActivity(rows: Entry[], query: string) {
  const words = query.trim().toLowerCase().split(/\s+/);
  return rows.filter(row => {
    const net = chains[row.chain];
    const text = [row.id, row.action, row.status, net.asset, net.label, net.name,
      row.usdcReceived || row.reverseSwap || row.usdcApproved !== undefined ? "USDC" : ""].join(" ").toLowerCase();
    return words.every(word => text.includes(word));
  });
}

export function exportActivity(rows: Entry[]) {
  const fields = ["Network", "Transaction ID", "Time (UTC)", "Activity", "Status", "Height or slot", "Native asset", "Native amount",
    "USDC received", "USDC approved", "USDC paid", "ETH received before gas"];
  const units = (amount: bigint | undefined, decimals: number) =>
    amount === undefined ? "" : quantityText(amount, decimals).replaceAll(",", "");
  const values = rows.map(row => {
    const net = chains[row.chain];
    return [net.label, row.id, row.time === null ? "" : new Date(row.time).toISOString(), row.action,
      row.status, String(row.height ?? ""), net.asset,
      units(row.amount, net.decimals), units(row.usdcReceived, 6), units(row.usdcApproved, 6),
      units(row.reverseSwap?.usdcPaid, 6), units(row.reverseSwap?.ethReceived, 18)];
  });
  return [fields, ...values].map(line => line.map(value => '"' + value.replaceAll('"', '""') + '"').join(",")).join("\r\n") + "\r\n";
}
