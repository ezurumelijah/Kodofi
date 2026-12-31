import { drawChart, sparkline } from "./chart.ts";
import { changeBps, dollars, percent, quantityText } from "./portfolio.ts";
import { intervals, marketAsset, performance, position, prices, products, type Interval, type Position, type Prices, type Product } from "./markets.ts";
import { element, find, icon } from "./ui.ts";

const positions = new Map<Product, Position>();
const form = find<HTMLFormElement>("#market-form");
const asset = find<HTMLSelectElement>("#market-product");
const amount = find<HTMLInputElement>("#market-quantity");
const cost = find<HTMLInputElement>("#market-cost");
const refresh = find<HTMLButtonElement>("#market-refresh");
const chart = find("#market-chart");
const status = find("#market-status");
const periodButtons = find("#market-periods");
const message = find("#market-message");
let selected: Product | "Holdings" = "BTC";
let period: Interval = "24H";
let quotes: Prices = new Map();
let controller: AbortController | undefined;
let timer: number | undefined;
let visible = false;

function displayName(product: Product | "Holdings") {
  return product === "Holdings" ? "Entered holdings" : marketAsset(product).name + " / USD";
}
function render() {
  const total = performance([...positions.values()], quotes);
  if (!positions.size && selected === "Holdings") selected = "BTC";
  const menu = find("#market-assets");
  menu.replaceChildren();
  find("#market-range").textContent = period + " change";
  for (const key of [...products, "Holdings"] as const) {
    if (key === "Holdings" && !positions.size) continue;
    const series = key === "Holdings" ? total?.data : quotes.get(key);
    const button = element("button");
    button.setAttribute("aria-pressed", String(selected === key));
    const info = element("span", "", key);
    info.append(element("small", "", series ? dollars(series.at(-1)!.cents) : "—"));
    button.append(key === "Holdings" ? icon("grid") : icon(key, "coin"), info);
    if (series?.length) {
      const first = series[0]!.cents;
      const last = series.at(-1)!.cents;
      const movement = element("span", "trend " + (last < first ? "loss" : "gain"),
        first ? percent(changeBps(first, last)) : "—");
      button.append(sparkline(series), movement);
    }
    button.onclick = () => {
      selected = key;
      render();
      find<HTMLButtonElement>("#market-assets [aria-pressed=true]").focus({ preventScroll: true });
      if (matchMedia("(max-width:790px)").matches) find(".market-panel").scrollIntoView({ block: "nearest" });
    };
    menu.append(button);
  }
  const series = selected === "Holdings" ? total?.data : quotes.get(selected);
  find("#market-name").textContent = displayName(selected);
  const price = find("#market-price");
  const change = find("#market-change");
  const point = series?.at(-1);
  price.textContent = point ? dollars(point.cents) : "—";
  change.textContent = "";
  if (series && point) {
    const start = series[0]!.cents;
    change.textContent = (start ? percent(changeBps(start, point.cents)) : "—") + " · " + period;
    change.classList.toggle("down", point.cents < start);
    drawChart(chart, series, period, displayName(selected));
  } else chart.replaceChildren(element("p", "", controller ? "Loading market history…" : "Price history unavailable. Refresh to retry."));
  const list = find("#market-holdings");
  list.replaceChildren();
  for (const item of positions.values()) {
    const { product, quantity, unitCost } = item;
    const row = element("div", "market-position");
    const balance = performance([item], quotes);
    const units = quantityText(quantity, marketAsset(product).decimals);
    const info = element("span", "", units + " " + product);
    info.append(element("small", "", "Avg. " + dollars(unitCost)));
    const pnl = element("span", "", balance ? dollars(balance.value) : "Unavailable");
    if (balance) pnl.append(element("small", balance.pnl < 0n ? "negative" : "positive", dollars(balance.pnl) + " P/L"));
    const remove = element("button", "", "Remove");
    remove.setAttribute("aria-label", "Remove " + product);
    remove.onclick = () => { positions.delete(product); message.textContent = ""; render(); };
    row.append(info, pnl, remove);
    list.append(row);
  }
  const summary = find("#market-total");
  summary.hidden = !positions.size;
  summary.textContent = total ? "Value " + dollars(total.value) + " · Cost " + dollars(total.cost) +
    " · Unrealized P/L " + dollars(total.pnl) + " (" + percent(total.bps) + ")" : "Waiting for all holding prices.";
}

async function update() {
  clearTimeout(timer);
  controller?.abort();
  const job = controller = new AbortController();
  const signal = AbortSignal.any([job.signal, AbortSignal.timeout(15_000)]);
  refresh.disabled = true;
  status.textContent = "Checking Coinbase Exchange…";
  const now = Date.now();
  const next: Prices = new Map();
  await Promise.all(products.map(async product => {
    try { next.set(product, await prices(product, period, signal, fetch, now)); } catch { /* Never mix in stale data. */ }
  }));
  if (controller !== job || job.signal.aborted) return;
  controller = undefined;
  refresh.disabled = false;
  quotes = next;
  const missing = products.filter(k => !next.has(k));
  status.textContent = "Coinbase Exchange · Checked " + new Date().toLocaleTimeString() +
    (missing.length ? " · Unavailable or stale " + missing.join(", ") : " · Refreshes every minute");
  render();
  timer = window.setTimeout(update, 60_000);
}

for (const key of Object.keys(intervals) as Interval[]) {
  const button = element("button", "", key);
  button.setAttribute("aria-pressed", String(period === key));
  button.onclick = () => {
    if (period === key) return;
    period = key;
    for (const item of periodButtons.querySelectorAll("button")) item.setAttribute("aria-pressed", String(item === button));
    quotes.clear();
    void update();
    render();
  };
  periodButtons.append(button);
}
form.onsubmit = e => {
  e.preventDefault();
  const product = asset.value as Product;
  try {
    const item = position(product, amount.value, cost.value);
    message.textContent = product + (positions.has(product) ? " updated." : " added.");
    positions.set(product, item);
    selected = "Holdings";
    amount.value = cost.value = "";
    render();
  } catch (e) { message.textContent = e instanceof Error ? e.message : "Check both amounts."; }
};
refresh.onclick = () => void update();

export function showMarkets(show: boolean, product?: Product) {
  visible = show;
  controller?.abort();
  controller = undefined;
  clearTimeout(timer);
  quotes.clear();
  if (product) {
    selected = product;
    if (!amount.value && !cost.value) asset.value = product;
  }
  if (show && !document.hidden) void update();
  render();
}
document.addEventListener("visibilitychange", () => { if (visible) showMarkets(true); });
window.addEventListener("pagehide", () => {
  positions.clear();
  form.reset();
  selected = "BTC";
  message.textContent = "";
  showMarkets(false);
});
