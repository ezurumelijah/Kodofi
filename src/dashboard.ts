import { drawChart, ringSegment, sparkline } from "./chart.ts";
import {
  balanceHistory, changeBps, dollars, history, OPENING_USDC, percent, periods, portfolio, quantityText,
  quote, type Holding, type Period,
} from "./portfolio.ts";
import { format, type Balance } from "./transfer.ts";
import { direction, element, find, icon, ranges } from "./ui.ts";

const filter = find<HTMLInputElement>("#filter");
const sort = find<HTMLSelectElement>("#sort");
const privacy = find<HTMLButtonElement>("#privacy");
let period: Period = "30D";
let masked = false;
let receipt: Balance;
let positions: Holding[];

const amount = (text: string) => masked ? "••••••" : text;

function drawSummary() {
  const points = balanceHistory(period, receipt);
  const start = points[0]!.cents;
  const end = points.at(-1)!.cents;
  const change = end - start;
  find("#total-label").textContent = receipt.stale ? "Last known balance" : "Total balance";
  find("#total").textContent = amount(dollars(end));
  const delta = element("strong", direction(change), percent(changeBps(start, end)));
  const deltaValue = amount((change > 0n ? "+" : "") + dollars(change));
  const duration = "Past " + periods[period].label + (receipt.status === "Settled" ? " · Includes deposit" : "");
  find("#delta").replaceChildren(delta, element("span", "", deltaValue), element("span", "duration", duration));
  drawChart(find("#trend"), points, period, "Portfolio value", masked);
}

function drawAllocation() {
  const legend = find("#legend");
  const ring = find("#ring");
  legend.replaceChildren();
  ring.replaceChildren();
  find("#asset-count").textContent = String(positions.length);
  let offset = 0;
  for (const { asset, share } of positions) {
    ring.append(ringSegment(offset, share, asset.color));
    offset += share;
    const swatch = element("span", "swatch");
    swatch.style.background = asset.color;
    const row = element("li");
    row.append(swatch, asset.symbol, element("strong", "", (share / 10).toFixed(1) + "%"));
    legend.append(row);
  }
}

function drawPositions() {
  const tbody = find("#positions");
  const query = filter.value.trim().toLowerCase();
  const rows = positions.filter(({ asset }) =>
    (asset.symbol + " " + asset.name).toLowerCase().includes(query));
  rows.sort((a, b) => {
    switch (sort.value) {
      case "name": return a.asset.name.localeCompare(b.asset.name);
      case "gainers": return Number(b.dayChange - a.dayChange);
      case "losers": return Number(a.dayChange - b.dayChange);
      default: return Number(b.value - a.value);
    }
  });
  tbody.replaceChildren();
  for (const { asset, quantity, dayChange, value } of rows) {
    const tr = element("tr");
    const name = element("th");
    name.scope = "row";
    const identity = element("div", "identity");
    identity.append(icon(asset.symbol, "coin"), asset.name, element("span", "", asset.symbol));
    name.append(identity);
    const graph = element("td");
    graph.append(sparkline(history("7D", ago => quote(asset, ago))));
    tr.append(name,
      element("td", "unit-price", dollars(asset.price)),
      element("td", direction(dayChange), percent(dayChange)),
      graph,
      element("td", "amount", amount(quantityText(quantity, asset.decimals) + " " + asset.symbol)),
      element("td", "usd-value", amount(dollars(value))));
    tbody.append(tr);
  }
  find("#no-match").hidden = rows.length !== 0;
  find("#matches").textContent = rows.length + (rows.length === 1 ? " asset" : " assets");
}

function drawReceipt() {
  const state = receipt.stale ? "Last known balance" : receipt.status === "Settled" ? "Received"
    : receipt.status === "Rechecking" ? "Rechecking deposit" : "Pending";
  const showAmount = !masked && !receipt.stale && (receipt.pending > 0n || receipt.status === "Settled");
  const deposit = receipt.pending || (receipt.available - OPENING_USDC);
  find("#deposit-state").textContent = state + (showAmount ? " · " + format(deposit) + " USDC" : " · USDC");
}

export function showBalance(balance: Balance) {
  receipt = balance;
  positions = portfolio(receipt).holdings;
  drawReceipt();
  drawSummary();
  drawAllocation();
  drawPositions();
}

ranges(find("#periods"), period, value => {
  period = value;
  drawSummary();
});
filter.addEventListener("input", drawPositions);
sort.addEventListener("change", drawPositions);
find("#no-match button").addEventListener("click", () => {
  filter.value = "";
  drawPositions();
  filter.focus();
});
privacy.addEventListener("click", () => {
  masked = !masked;
  privacy.setAttribute("aria-label", masked ? "Show portfolio balances" : "Hide portfolio balances");
  privacy.replaceChildren(icon(masked ? "eye-off" : "eye"));
  drawReceipt();
  drawSummary();
  drawPositions();
});
