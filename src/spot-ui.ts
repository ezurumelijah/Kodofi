import { walletPrices, type Spot, type SpotAsset } from "./spot.ts";
import { chains, type Chain } from "./testnets.ts";
import { element, find } from "./ui.ts";
import { setPrices } from "./holdings-ui.ts";

const status = find("#spot-status");
const refresh = find<HTMLButtonElement>("#spot-refresh");
const bar = find("#wallet-prices");
const labels = new Map<SpotAsset, HTMLElement>();
for (const button of document.querySelectorAll<HTMLButtonElement>("[data-chain]")) {
  labels.set(chains[button.dataset.chain as Chain].asset, button.querySelector<HTMLElement>(".network-quote")!);
}
labels.set("USDC", find("#stable-price .network-quote"));
let pending: AbortController | undefined;
let timer: number | undefined;

function display(symbol: SpotAsset, host: HTMLElement, price: Spot | undefined) {
  host.replaceChildren();
  host.title = "";
  if (!price) {
    host.textContent = pending ? "Loading…" : "Unavailable";
    return;
  }
  const digits = symbol === "USDC" || price.usd < 0.01 ? 4 : 2;
  const usd = price.usd.toLocaleString("en-US", { style: "currency", currency: "USD",
    minimumFractionDigits: digits, maximumFractionDigits: digits });
  host.append(element("strong", "", usd));
  if (price.change !== null) {
    const movement = price.change.toLocaleString("en-US", { signDisplay: "exceptZero",
      minimumFractionDigits: 2, maximumFractionDigits: 2 });
    host.append(element("span", price.change < 0 ? "loss" : price.change > 0 ? "gain" : "", movement + "%"));
  }
  host.title = symbol + " / USD · " + price.source + " · " + new Date(price.time).toLocaleTimeString();
}

async function update() {
  if (bar.hidden || document.hidden || pending) return;
  clearTimeout(timer);
  const job = pending = new AbortController();
  refresh.disabled = true;
  status.textContent = "Checking USD prices…";
  const quotes = await walletPrices(job.signal).catch(() => new Map<SpotAsset, Spot>());
  if (pending !== job || job.signal.aborted) return;
  pending = undefined;
  refresh.disabled = false;
  for (const [symbol, host] of labels) display(symbol, host, quotes.get(symbol));
  setPrices(quotes);
  const sources = [...new Set(Array.from(quotes.values(), q => q.source))].join(" + ");
  const time = new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  status.textContent = quotes.size ? sources + " · Checked " + time : "Prices unavailable";
  timer = window.setTimeout(update, 60_000);
}

function visibility() {
  pending?.abort();
  setPrices();
  pending = undefined;
  clearTimeout(timer);
  if (bar.hidden || document.hidden) return;
  void update();
  for (const [symbol, host] of labels) display(symbol, host, undefined);
}

export function showWalletPrices(visible: boolean) {
  bar.hidden = !visible;
  visibility();
}
refresh.onclick = () => void update();
document.addEventListener("visibilitychange", visibility);
window.addEventListener("pagehide", () => showWalletPrices(false));
