import type { Entry } from "./activity.ts";
import { quantityText } from "./portfolio.ts";
import { chains } from "./testnets.ts";

export function searchActivity(rows: Entry[], query: string) {
  const words = query.trim().toLowerCase().split(/\s+/);
  return rows.filter(row => {
    const net = chains[row.chain];
    const text = [row.id, row.action, row.status, net.asset, net.label, net.name, row.usdcReceived ? "USDC" : ""].join(" ").toLowerCase();
    return words.every(word => text.includes(word));
  });
}

export function exportActivity(rows: Entry[]) {
  const fields = ["Network", "Transaction ID", "Time (UTC)", "Activity", "Status", "Height or slot", "Native asset", "Native amount", "USDC received"];
  const values = rows.map(row => {
    const net = chains[row.chain];
    return [net.label, row.id, row.time === null ? "" : new Date(row.time).toISOString(), row.action,
      row.status, String(row.height ?? ""), net.asset,
      row.amount === undefined ? "" : quantityText(row.amount, net.decimals).replaceAll(",", ""),
      row.usdcReceived === undefined ? "" : quantityText(row.usdcReceived, 6).replaceAll(",", "")];
  });
  return [fields, ...values].map(line => line.map(value => '"' + value.replaceAll('"', '""') + '"').join(",")).join("\r\n") + "\r\n";
}
