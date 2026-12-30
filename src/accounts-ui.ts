import { activityLimit, newestFirst, providers, recentActivity, type Entry } from "./activity.ts";
import { balanceText, quantityText } from "./portfolio.ts";
import { chains, explorerLink, isEvm, lookup, type Chain, type Reading } from "./testnets.ts";
import { downloadText, element, find, icon } from "./ui.ts";
import { exportActivity, searchActivity } from "./feed.ts";

type Balance = Extract<Reading, { kind: "address" }>;
type Selection = { chain: Chain; address: string; balance?: Balance };
type Account = Selection & {
  request: AbortController;
  checked?: Date;
  balanceError?: string;
  entries?: Entry[];
  activityError?: string;
  requested: number;
};
const networks = Object.keys(chains) as Chain[];
const accounts = new Map<Chain, Account>();
const networkFilter = find<HTMLSelectElement>("#feed-chain");
const statusFilter = find<HTMLSelectElement>("#feed-status");
const cards = find("#account-cards");
const refresh = find<HTMLButtonElement>("#accounts-refresh");
const more = find<HTMLButtonElement>("#feed-more");
let checkedAddress: Required<Selection> | undefined;
let connected: Selection | undefined;
let checked: Date | undefined;
const refreshPeriod = 60_000;
let currentPage = "";
let timer: number | undefined;
const pageSize = 6;
const search = find<HTMLInputElement>("#feed-search");
const download = find<HTMLButtonElement>("#feed-export");
let visible = pageSize;
let openWallet: (chain: Chain, transaction: string) => void;
let balanceChanged: (network: Chain) => void;

function matches(account: Selection, address: string) {
  return isEvm(account.chain) ? account.address.toLowerCase() === address.toLowerCase() : account.address === address;
}

export function followedBalance(network: Chain, address: string) {
  const account = accounts.get(network);
  if (account?.balance && account.checked && matches(account, address)) {
    return { balance: account.balance, checked: account.checked };
  }
}

function short(id: string) {
  return id.slice(0, 7) + "…" + id.slice(-5);
}

function resetFilters() {
  networkFilter.value = statusFilter.value = search.value = "";
  visible = pageSize;
}

function offer(track: HTMLButtonElement, description: HTMLElement, selection?: Selection) {
  track.onclick = null;
  description.textContent = "";
  if (!selection) return;
  const { chain, address } = selection;
  const previous = accounts.get(chain);
  const same = previous && matches(previous, address);
  track.textContent = same ? "View followed account" : previous ? "Replace followed address" : "Follow this address";
  description.textContent = (previous && !same ? "Replaces " + short(previous.address) + ". " : "")
    + "Show balances and activity for " + short(address) + " using " + [...new Set([chains[chain].service, providers[chain]])].join(" and ") + " in this tab.";
  track.onclick = () => {
    resetFilters();
    networkFilter.value = chain;
    if (same) renderFeed();
    if (!same) watch(selection, selection.balance ? checked : undefined);
    const heading = find("#accounts-title");
    heading.focus({ preventScroll: true });
    heading.scrollIntoView({ block: "start" });
  };
}

function updateOffers() {
  find("#net-track").hidden = !checkedAddress || !!connected;
  find("#connected-watch").hidden = !connected;
  offer(find<HTMLButtonElement>("#track-account"), find("#track-description"), checkedAddress);
  const wallet = connected && checkedAddress?.chain === connected.chain && matches(checkedAddress, connected.address)
    ? checkedAddress : connected;
  offer(find<HTMLButtonElement>("#watch-connected"), find("#watch-description"), wallet);
}

export function offerTracking(account?: Required<Selection>, time = new Date()) {
  checkedAddress = account;
  checked = account ? time : undefined;
  const followed = account && accounts.get(account.chain);
  if (account && followed && matches(followed, account.address) && followed.balance !== account.balance) {
    followed.balance = account.balance;
    followed.checked = time;
    delete followed.balanceError;
    render();
  } else updateOffers();
}

export function offerConnected(account?: Selection) {
  connected = account;
  updateOffers();
}

function issue(reason: unknown) {
  if (reason instanceof Error && reason.message.includes("limit reached")) return "Rate limited. Try again in a minute.";
  return "Unavailable. Try refreshing.";
}

// Each update owns its own controller. A removed or replaced account can never
// be restored by a late provider response, even when the provider ignores abort.
function watch(selection: Selection, checked?: Date) {
  const { chain, address, balance } = selection;
  accounts.get(chain)?.request.abort();
  const account: Account = { chain, address, request: new AbortController(), requested: checked?.getTime() ?? Date.now(),
    ...(balance && checked ? { balance, checked } : {}) };
  accounts.set(chain, account);
  const signal = AbortSignal.any([account.request.signal, AbortSignal.timeout(20_000)]);
  const renderIfCurrent = () => {
    if (accounts.get(chain) === account) render();
  };
  if (!balance) {
    void lookup(chain, "address", address, signal).then(result => {
      if (result.kind !== "address") throw new Error("Unexpected balance");
      // A manual lookup can finish while this request is still in flight.
      if (accounts.get(chain) !== account || account.balance) return;
      account.balance = result;
      account.checked = new Date();
      balanceChanged(chain);
    }).catch(reason => { if (!account.balance) account.balanceError = issue(reason); }).finally(renderIfCurrent);
  }
  void recentActivity(chain, address, signal).then(entries => {
    account.entries = entries;
  }).catch(reason => { account.activityError = issue(reason); }).finally(renderIfCurrent);
  render();
}

function renderCard(account: Account) {
  const { chain } = account;
  const net = chains[chain];
  const card = element("article", "account-card surface");
  const top = element("div", "flex");
  const label = element("div");
  label.append(element("h2", "", net.name), element("span", "", net.label));
  top.append(icon(net.asset, "coin"), label);
  card.append(top);
  const { balance, address, checked, balanceError, activityError } = account;
  const remove = element("button", "account-remove", "Remove");
  remove.setAttribute("aria-label", "Remove " + net.label + " account");
  remove.onclick = () => {
    account.request.abort();
    accounts.delete(chain);
    resetFilters();
    render();
  };
  top.append(remove);
  const value = element("strong", "account-amount", balance ? balanceText(balance.units, net.decimals) + " " + net.asset
    : balanceError ? "Unavailable" : "Checking…");
  if (balance) {
    const exact = quantityText(balance.units, net.decimals) + " " + net.asset;
    value.title = exact + " · " + balance.basis;
    value.setAttribute("aria-label", exact);
  }
  const bottom = element("div", "row");
  const link = element("a", "", short(address));
  link.href = explorerLink(chain, "address", address);
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.title = address;
  link.setAttribute("aria-label", "Open " + net.label + " account " + address + " in explorer");
  link.append(icon("arrow"));
  bottom.append(link, element("span", "", matches(account, net.address) ? "Example" : "Watch only"));
  card.append(value, element("p", "", checked && balance ? "Checked " + checked.toLocaleTimeString()
    : balanceError ?? "Reading balance…"), bottom);
  const activity = element("button", "coin-activity", net.asset + " activity");
  activity.dataset.network = chain;
  activity.append(icon("arrow"));
  activity.setAttribute("aria-controls", "account-feed");
  activity.onclick = () => {
    resetFilters();
    networkFilter.value = chain;
    renderFeed();
    find("#feed-title").focus({ preventScroll: true });
    find("#account-feed").scrollIntoView({ block: "start" });
  };
  card.append(activity);
  if (activityError) card.append(element("p", "account-issue", activityError));
  return card;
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
  const sign = positive ? "+" : action === "Sent" || action === "Net debit" ? "−" : "";
  const quantity = amount === undefined ? "View details" : sign + quantityText(amount, net.decimals) + " " + net.asset;
  const value = element("span", "feed-amount", quantity);
  if (positive && status !== "Pending") value.classList.add("credit");
  row.append(network, type, element("span", "feed-state state-" + status.toLowerCase(), status),
    element("span", "feed-time", time !== null ? date.format(time) : status === "Pending" ? "Awaiting block" : "Time unknown"),
    value, icon("chevron"));
  row.onclick = () => openWallet(chain, id);
  return row;
}

function renderFeed() {
  const selected = [...accounts.values()].filter(a => !networkFilter.value || networkFilter.value === a.chain);
  const coin = networkFilter.value as Chain | "";
  for (const button of cards.querySelectorAll<HTMLButtonElement>(".coin-activity")) {
    button.setAttribute("aria-pressed", String(button.dataset.network === coin));
  }
  find("#feed-title").textContent = coin ? chains[coin].asset + " activity" : "Activity";
  const all = searchActivity(selected.flatMap(a => a.entries ?? []), search.value).filter(e => !statusFilter.value || statusFilter.value === e.status)
    .sort(newestFirst);
  download.disabled = !all.length;
  download.onclick = () => downloadText("Kodofi-testnet-history.csv", exportActivity(all), "text/csv");
  const issues = selected.filter(a => a.activityError).map(a => chains[a.chain].label);
  const loading = selected.some(a => !a.entries && !a.activityError);
  const shown = all.slice(0, visible);
  find("#feed-entries").replaceChildren(...shown.map(renderEntry));
  find(".feed-columns").hidden = !shown.length;
  find(".feed-bottom").hidden = !shown.length;
  more.hidden = all.length <= visible;
  find("#feed-count").textContent = "Showing " + shown.length + " of " + all.length;
  const notes = [];
  if (loading) notes.push("Loading activity…");
  if (issues.length) notes.push("Activity unavailable for " + issues.join(", ") + ".");
  if (shown.length) notes.push("Up to " + activityLimit + " recent transactions per account.");
  else if (!loading && !issues.length) notes.push(statusFilter.value || search.value ? "No recent transactions match this filter." : "No recent activity returned.");
  if (selected.some(a => a.chain === "bnb")) notes.push("BNB covers the last 32 blocks. Open the address on BscScan for older activity.");
  find("#feed-note").textContent = notes.join(" ");
}

function render() {
  const empty = accounts.size === 0;
  const followed = [...accounts.values()];
  updateOffers();
  find("#accounts-content").hidden = empty;
  refresh.hidden = empty;
  find("#accounts-welcome").hidden = !empty;
  refresh.disabled = followed.some(a => (!a.balance && !a.balanceError) || (!a.entries && !a.activityError));
  for (const option of networkFilter.options) option.disabled = !!option.value && !accounts.has(option.value as Chain);
  cards.replaceChildren(...followed.map(renderCard));
  renderFeed();
  scheduleRefresh();
}

function scheduleRefresh() {
  clearTimeout(timer);
  if (!accounts.size || document.hidden || currentPage !== "#wallet") return;
  const earliest = Math.min(...[...accounts.values()].map(a => a.requested));
  timer = window.setTimeout(() => {
    if (document.hidden) return;
    for (const { chain, address, requested } of [...accounts.values()]) {
      if (Date.now() - requested >= refreshPeriod) watch({ chain, address });
    }
    scheduleRefresh();
  }, Math.max(0, earliest + refreshPeriod - Date.now()));
}

export function showAccounts(page: string) {
  currentPage = page;
  scheduleRefresh();
}

function clearAccounts() {
  for (const account of accounts.values()) account.request.abort();
  accounts.clear();
  resetFilters();
  render();
}

export function setupAccounts(open: typeof openWallet, onBalance: typeof balanceChanged) {
  openWallet = open;
  balanceChanged = onBalance;
  find("#accounts-examples").onclick = () => {
    for (const chain of networks) watch({ chain, address: chains[chain].address });
    find("#accounts-title").focus({ preventScroll: true });
    find("#accounts-title").scrollIntoView({ block: "start" });
  };
  refresh.onclick = () => {
    for (const { chain, address } of accounts.values()) watch({ chain, address });
  };
  find("#accounts-clear").onclick = clearAccounts;
  search.oninput = networkFilter.onchange = statusFilter.onchange = () => { visible = pageSize; renderFeed(); };
  more.onclick = () => { visible += pageSize; renderFeed(); };
  window.addEventListener("pagehide", clearAccounts);
  document.addEventListener("visibilitychange", scheduleRefresh);
  render();
}
