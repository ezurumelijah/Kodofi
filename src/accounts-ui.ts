import { activityLimit, newestFirst, providers, recentActivity, swapActivity, type Entry } from "./activity.ts";
import { usdcText } from "./usdc.ts";
import { quantityText } from "./portfolio.ts";
import { chains, explorerLink, networkName, type Chain } from "./testnets.ts";
import { downloadText, element, find, icon } from "./ui.ts";
import { exportActivity, searchActivity } from "./feed.ts";

const statusFilter = find<HTMLSelectElement>("#feed-status");
const search = find<HTMLInputElement>("#feed-search");
const download = find<HTMLButtonElement>("#feed-export");
const explorer = find<HTMLAnchorElement>("#activity-explorer");
const more = find<HTMLButtonElement>("#feed-more");
const shortcut = find<HTMLButtonElement>("#view-activity");
const pageSize = 6;
let visible = pageSize;
let openWallet: (chain: Chain, transaction: string) => void;
let current: { chain: Chain; address: string; source: string } | undefined;
let pending: AbortController | undefined;
let entries: Entry[] = [];
let issue = "";

function short(id: string) {
  return id.slice(0, 7) + "…" + id.slice(-5);
}

const date = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
function renderEntry(entry: Entry) {
  const { chain, id, action, amount, time, status } = entry;
  const net = chains[chain];
  const row = element("button", "feed-line");
  row.title = "Check transaction " + id;
  const network = element("span", "flex", net.label);
  network.prepend(icon(net.asset, "coin"));
  const type = element("span", "feed-action", action);
  type.append(element("small", "", short(id)));
  const positive = action === "Received" || action === "Net credit";
  const sign = positive ? "+" : action === "Sent" || action === "Net debit" || action === "Swap" ? "−" : "";
  const quantity = entry.usdcApproved !== undefined ? usdcText(entry.usdcApproved) :
    entry.reverseSwap ? "−" + usdcText(entry.reverseSwap.usdcPaid) :
    amount === undefined ? "View details" : sign + quantityText(amount, net.decimals) + " " + net.asset;
  const value = element("span", "feed-amount", quantity);
  if (entry.usdcApproved !== undefined) value.append(element("small", "", "Permission only"));
  if (entry.reverseSwap) value.append(element("span", "swap-credit", "+" + quantityText(entry.reverseSwap.ethReceived, 18) + " ETH"));
  if (entry.usdcReceived) value.append(element("span", "swap-credit", "+" + usdcText(entry.usdcReceived)));
  if (positive && status !== "Pending") value.classList.add("credit");
  row.append(network, type, element("span", "feed-state state-" + status.toLowerCase(), status),
    element("span", "feed-time", time !== null ? date.format(time) : status === "Pending" ? "Awaiting block" : "Time unknown"),
    value, icon("chevron"));
  row.onclick = () => openWallet(chain, id);
  return row;
}

function renderFeed() {
  const all = searchActivity(entries, search.value).filter(e => !statusFilter.value || statusFilter.value === e.status);
  download.disabled = !all.length;
  download.onclick = all.length ? () => downloadText("Kodofi-testnet-history.csv", exportActivity(all), "text/csv") : null;
  const shown = all.slice(0, visible);
  find("#feed-entries").replaceChildren(...shown.map(renderEntry));
  find(".feed-columns").hidden = !shown.length;
  find(".feed-bottom").hidden = !shown.length;
  more.hidden = all.length <= visible;
  find("#feed-count").textContent = "Showing " + shown.length + " of " + all.length;
  let note = issue;
  if (pending) note = entries.length ? "Refreshing activity…" : "Loading activity…";
  if (!note && shown.length) note = "Up to " + activityLimit + " recent transactions.";
  if (!note) note = statusFilter.value || search.value ? "No transactions match this filter." : "No recent transactions on this network.";
  if (current?.chain === "bnb") note += " BNB covers the last 32 blocks. See BscScan for older activity.";
  find("#feed-note").textContent = current ? note : "";
}

export function pauseActivity() {
  pending?.abort();
  pending = undefined;
}

export function clearActivity() {
  pauseActivity();
  current = undefined;
  entries = [];
  issue = "";
  statusFilter.value = search.value = "";
  visible = pageSize;
  find("#accounts-content").hidden = shortcut.hidden = true;
  find("#activity-owner").textContent = find("#activity-source").textContent = "";
  explorer.removeAttribute("href");
  renderFeed();
}

export function activityAddress() {
  return current?.address;
}

// One activity feed belongs to the address shown in the balance panel.
// A response from an old network, account or lookup must never replace it.
export async function loadActivity(chain: Chain, address: string, source: string) {
  if (current?.chain !== chain || current.address !== address || current.source !== source) clearActivity();
  pauseActivity();
  current = { chain, address, source };
  const request = pending = new AbortController();
  const net = chains[chain];
  find("#feed-title").textContent = net.asset + " activity";
  find("#activity-owner").textContent = source + " · " + short(address) + " · " + networkName(chain);
  find("#activity-source").textContent = "Activity from " + providers[chain] + ".";
  explorer.href = explorerLink(chain, "address", address);
  find("#view-activity span").textContent = "View " + net.asset + " activity";
  find("#accounts-content").hidden = shortcut.hidden = false;
  issue = "";
  renderFeed();
  try {
    const rows = await recentActivity(chain, address, AbortSignal.any([request.signal, AbortSignal.timeout(20_000)]));
    if (pending !== request) return;
    entries = rows.sort(newestFirst);
    if (rows.some(row => row.swapContract)) {
      renderFeed();
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(6000)]);
      const enriched = await swapActivity(rows, address, signal).catch(() => rows);
      if (pending === request) entries = enriched;
    }
  } catch {
    if (pending !== request) return;
    entries = [];
    issue = "Activity unavailable. Refresh or open the full history.";
  } finally {
    if (pending === request) {
      pending = undefined;
      renderFeed();
    }
  }
}

export function setupAccounts(open: typeof openWallet) {
  openWallet = open;
  shortcut.onclick = () => {
    find("#feed-title").focus({ preventScroll: true });
    find("#account-feed").scrollIntoView({ block: "start" });
  };
  search.oninput = statusFilter.onchange = () => { visible = pageSize; renderFeed(); };
  more.onclick = () => { visible += pageSize; renderFeed(); };
  clearActivity();
}
