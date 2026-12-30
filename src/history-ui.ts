import { activity, csv, filterRows, receiptText, type Activity } from "./history.ts";
import { openReceipt } from "./payment-ui.ts";
import { assets } from "./portfolio.ts";
import type { Wallet } from "./storage.ts";
import type { Balance } from "./transfer.ts";
import { downloadText, element, find, icon } from "./ui.ts";

const form = find<HTMLFormElement>("#history-filters");
const query = find<HTMLInputElement>("#history-query");
const asset = find<HTMLSelectElement>("#history-asset");
const type = find<HTMLSelectElement>("#history-type");
const status = find<HTMLSelectElement>("#history-status");
const from = find<HTMLInputElement>("#history-from");
const to = find<HTMLInputElement>("#history-to");
const more = find<HTMLButtonElement>("#history-more");
const download = find<HTMLButtonElement>("#export-history");
const privacy = find<HTMLButtonElement>("#history-privacy");
const saveDeposit = find<HTMLButtonElement>("#save-deposit");
const date = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
const time = new Intl.DateTimeFormat(undefined, { timeStyle: "short" });
const pageSize = 25;
let limit = pageSize;
let rows: Activity[] = [];
let masked = false;

function rowElement(row: Activity) {
  const item = element("li");
  const entry = row.entry;
  const control = entry ? element("button") : element("a");
  if (control instanceof HTMLButtonElement && entry) {
    control.setAttribute("aria-haspopup", "dialog");
    control.onclick = () => openReceipt(entry);
  } else {
    control.setAttribute("href", "#transfers");
  }
  control.className = "history-grid";
  const label = element("span", "", row.type + " " + row.symbol);
  label.append(element("small", "", entry ? row.network + " · " + row.id : row.id));
  const identity = element("span", "flex");
  identity.append(icon(row.symbol, "coin"), label);
  const when = element("time", "", date.format(row.time));
  when.dateTime = new Date(row.time).toISOString();
  when.append(element("small", "", time.format(row.time)));
  const sent = row.type === "Sent";
  const credited = row.status === "Completed" || row.status === "Settled";
  const sign = sent ? "−" : credited ? "+" : "";
  const amount = element("span", "history-value" + (!sent && credited ? " gain" : ""),
    masked ? "••••••" : sign + row.amount + " " + row.symbol);
  control.append(identity, when, element("span", "history-destination", row.recipient || row.network),
    element("span", "status " + row.status, row.status), amount, icon("chevron"));
  item.append(control);
  return item;
}

function draw() {
  const invalid = !!from.value && !!to.value && from.value > to.value;
  const matches = filterRows(rows, {
    search: query.value, asset: asset.value, type: type.value, status: status.value,
    from: from.value, to: to.value,
  });
  find("#history-count").textContent = matches.length + " of " + rows.length +
    (rows.length === 1 ? " transaction" : " transactions");
  find("#history-list").replaceChildren(...matches.slice(0, limit).map(rowElement));
  const empty = find("#history-empty");
  empty.hidden = matches.length !== 0;
  empty.textContent = invalid ? "Choose a start date on or before the end date."
    : "No matching transactions. Try changing your filters.";
  download.disabled = !matches.length || masked;
  download.onclick = download.disabled ? null : () => downloadText("Kodofi-demo.csv", csv(matches), "text/csv");
  more.hidden = matches.length <= limit;
  more.textContent = "Show more (" + Math.max(0, matches.length - limit) + " left)";
  saveDeposit.hidden = masked;
  find("#history-hint").textContent = masked ? "Show balances to download receipts or export CSV."
    : "Demo activity stays in this browser. Public addresses are shortened.";
}

export function updateHistory(wallet: Wallet, view: Balance) {
  rows = activity(wallet, view);
  const simulator = rows.find(row => !row.entry)!;
  saveDeposit.onclick = () => downloadText("Kodofi-demo-deposit.txt", receiptText(simulator));
  find("#history-reset").hidden = !wallet.session.entries.length;
  find("#history-tip").hidden = !!wallet.session.entries.length;
  draw();
}

export function maskHistory(hidden: boolean) {
  masked = hidden;
  privacy.setAttribute("aria-label", masked ? "Show portfolio balances" : "Hide portfolio balances");
  privacy.replaceChildren(icon(masked ? "eye-off" : "eye"));
  draw();
}

for (const { symbol } of assets) asset.add(new Option(symbol, symbol));
privacy.onclick = () => find("#privacy").click();
form.onsubmit = event => event.preventDefault();
form.oninput = () => {
  limit = pageSize;
  draw();
};
more.onclick = () => {
  limit += pageSize;
  draw();
};
find("#clear-filters").onclick = () => {
  form.reset();
  limit = pageSize;
  draw();
  query.focus();
};
