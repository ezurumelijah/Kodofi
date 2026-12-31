import { holdings, type Balances } from "./holdings.ts";
import { balanceText, dollars, quantityText } from "./portfolio.ts";
import type { Spot, SpotAsset } from "./spot.ts";
import type { Chain } from "./testnets.ts";
import { element, find, icon } from "./ui.ts";

const colors = { BTC: "#f59a24", ETH: "#687fed", SOL: "#009b78", USDC: "#2074bc", BNB: "#e8b515" };
const summary = find("#wallet-summary");
const total = find("#assets-total");
const ring = find("#allocation-ring");
const list = find("#allocation-list");
const label = find("#assets-scope");
let prices: ReadonlyMap<SpotAsset, Spot> | undefined;
let balances = new Map<Chain, Balances>();

export function setPrices(next?: ReadonlyMap<SpotAsset, Spot>) {
  prices = next;
  render();
}

export function setBalances(next: Map<Chain, Balances>, scope: string) {
  balances = next;
  label.textContent = scope;
  render();
}

function render() {
  summary.hidden = !balances.size;
  list.replaceChildren();
  total.textContent = "";
  ring.hidden = true;
  ring.replaceChildren();
  ring.style.background = "";
  if (summary.hidden) return;
  const result = holdings(balances, prices);
  if (result.total === undefined) {
    total.textContent = "—";
    list.append(element("p", "", result.missing.length ? "Unavailable · " + result.missing.join(", ") : "Checking balances and prices…"));
    return;
  }
  const assets = result.assets;
  total.textContent = !result.total && assets.length ? "< $0.01" : dollars(result.total);
  if (!result.total) {
    list.append(element("p", "", assets.length ? "Allocation starts at one cent." : "No assets on these networks yet."));
    return;
  }
  const stops: string[] = [];
  let start = 0;
  for (const { symbol, units, decimals, cents, share } of assets) {
    stops.push(colors[symbol] + " " + start / 10 + "% " + (start + share) / 10 + "%");
    start += share;
    const row = element("div", "allocation-item");
    const dot = element("span", "allocation-dot");
    dot.style.background = colors[symbol];
    const token = element("strong", "flex", symbol);
    token.prepend(icon(symbol, "coin"));
    const quantity = element("span", "allocation-units", balanceText(units, decimals));
    quantity.title = quantityText(units, decimals) + " " + symbol;
    row.append(dot, token, quantity, element("strong", "", cents ? dollars(cents) : "< $0.01"),
      element("span", "allocation-share", (share / 10).toFixed(1) + "%"));
    list.append(row);
  }
  ring.hidden = false;
  ring.style.background = "conic-gradient(" + stops.join(", ") + ")";
  const count = element("span", "", assets.length === 1 ? "Asset" : "Assets");
  count.prepend(element("strong", "", String(assets.length)));
  ring.append(count);
}
