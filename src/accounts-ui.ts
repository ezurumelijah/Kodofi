import { activityPage, newestFirst, providers, swapActivity, type Cursor, type Entry } from "./activity.ts";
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
let cursor: Cursor | undefined;
let loadingOlder = false;
let expanded = false;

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

function matches() {
  return searchActivity(entries, search.value).filter(e => !statusFilter.value || statusFilter.value === e.status);
}

function renderFeed() {
  const all = matches();
  download.disabled = !all.length;
  download.onclick = all.length ? () => downloadText("Kodofi-testnet-history.csv", exportActivity(all), "text/csv") : null;
  const shown = all.slice(0, visible);
  find("#feed-entries").replaceChildren(...shown.map(renderEntry));
  find(".feed-columns").hidden = !shown.length;
  const local = all.length > visible;
  find(".feed-bottom").hidden = !shown.length && !cursor;
  more.hidden = !local && !cursor;
  more.disabled = !!pending && !local;
  more.textContent = local ? "Show more" : loadingOlder ? "Loading…" : cursor?.chain === "bnb" ? "Scan older blocks" : "Load older";
  find("#feed-count").textContent = "Showing " + shown.length + " of " + all.length;
  let note = issue;
  if (pending) note = loadingOlder ? "Loading older activity…" : entries.length ? "Refreshing activity…" : "Loading activity…";
  if (!note && shown.length) note = entries.length + (entries.length === 1 ? " transaction loaded." : " transactions loaded.");
  if (!note) note = statusFilter.value || search.value ? "No matches in loaded activity." : "No recent transactions on this network.";
  if (current?.chain === "bnb") note += " Each scan checks up to 32 blocks. See BscScan for full history.";
  find("#feed-note").textContent = current ? note : "";
}

export function pauseActivity() {
  pending?.abort();
  pending = undefined;
  loadingOlder = false;
}

export function clearActivity() {
  pauseActivity();
  current = undefined;
  entries = [];
  cursor = undefined;
  expanded = false;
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
  if (loadingOlder) return;
  pauseActivity();
  current = { chain, address, source };
  const net = chains[chain];
  find("#feed-title").textContent = net.asset + " activity";
  find("#activity-owner").textContent = source + " · " + short(address) + " · " + networkName(chain);
  find("#activity-source").textContent = "Activity from " + providers[chain] + ".";
  explorer.href = explorerLink(chain, "address", address);
  find("#view-activity span").textContent = "View " + net.asset + " activity";
  find("#accounts-content").hidden = shortcut.hidden = false;
  await fetchPage();
}

// Keep a contiguous history across refreshes. If a busy account no longer
// overlaps the loaded window, restart from its current head rather than skip rows.
function mergePage(rows: Entry[], next: Cursor | undefined, older: boolean) {
  if (older) {
    const seen = new Set(entries.map(row => row.id));
    entries.push(...rows.filter(row => !seen.has(row.id)));
    visible += pageSize;
    cursor = next;
    expanded = true;
  } else {
    const last = rows.at(-1);
    const boundary = last ? entries.findIndex(e => e.id === last.id) : -1;
    if (expanded && boundary >= 0 && last && last.height !== null && entries[boundary]?.height === last.height) {
      const fresh = new Set(rows.map(row => row.id));
      entries = rows.concat(entries.slice(boundary + 1).filter(e => !fresh.has(e.id) && e.status !== "Pending"));
    } else {
      if (expanded) issue = "Recent activity changed. Load older history again to avoid gaps.";
      expanded = false;
      entries = rows;
      cursor = next;
    }
  }
  entries.sort(newestFirst);
}

async function fetchPage(older = false) {
  if (!current || pending || (older && !cursor)) return;
  const { chain, address } = current;
  const request = pending = new AbortController();
  loadingOlder = older;
  issue = "";
  renderFeed();
  try {
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(20_000)]);
    const page = await activityPage(chain, address, signal, older ? cursor : undefined);
    if (pending !== request) return;
    mergePage(page.rows, page.next, older);
    if (page.rows.some(row => row.swapContract)) {
      renderFeed();
      const receipts = AbortSignal.any([request.signal, AbortSignal.timeout(8000)]);
      const enriched = await swapActivity(page.rows, address, receipts).catch(() => page.rows);
      const byId = new Map(enriched.map(row => [row.id, row]));
      if (pending === request) entries = entries.map(row => byId.get(row.id) ?? row);
    }
  } catch {
    if (pending !== request) return;
    issue = older ? "Older activity unavailable. Try again or open the full history." :
      entries.length ? "Refresh failed. Showing previously loaded activity." : "Activity unavailable. Refresh or open the full history.";
  } finally {
    if (pending === request) {
      pending = undefined;
      loadingOlder = false;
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
  more.onclick = () => {
    if (visible >= matches().length) void fetchPage(true);
    else { visible += pageSize; renderFeed(); }
  };
  clearActivity();
}
