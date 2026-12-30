import { dollars, quantityOf, quantityText, valueInCents, type Asset } from "./portfolio.ts";
import {
  address, assetFor, confirm, networks, parseAmount, readRequest, review, routes, spendable,
  startSession, type Draft, type Entry, type Network, type Payment, type Session,
} from "./payments.ts";
import { drawRequest, scanFile } from "./qr.ts";
import { examples } from "./addresses.ts";
import type { Balance } from "./transfer.ts";
import { downloadText, element, find, icon } from "./ui.ts";
import { paymentRow, receiptText } from "./history.ts";

const dialog = find<HTMLDialogElement>("#payment-dialog");
const form = find<HTMLFormElement>("#payment-form");
const assetSelect = find<HTMLSelectElement>("#pay-asset");
const networkSelect = find<HTMLSelectElement>("#pay-network");
const recipient = find<HTMLInputElement>("#pay-to");
const amount = find<HTMLInputElement>("#pay-amount");
const fileInput = find<HTMLInputElement>("#pay-file");
const canvas = find<HTMLCanvasElement>("#request-qr");
const save = find<HTMLAnchorElement>("#pay-save");
const submit = find<HTMLButtonElement>("#pay-review");
const title = find("#pay-title");
const error = find("#pay-error");
const finish = find<HTMLButtonElement>("#pay-confirm");
const asset = () => assetFor(assetSelect.value);
const network = () => networkSelect.value as Network;
const money = (value: bigint, token: Asset) => quantityText(value, token.decimals) + " " + token.symbol;
const usd = (cents: bigint) => cents === 0n ? "< $0.01" : dollars(cents);
const feeText = (route: Network) => money(networks[route].fee, assetFor(route));
const message = (reason: unknown) => reason instanceof Error ? reason.message : "Please try again.";
let balancesHidden = false;

function setError(text = "") {
  error.textContent = text;
  error.hidden = !text;
}

function chooseAsset(token: Asset, route?: Network) {
  assetSelect.value = token.symbol;
  const options = routes[token.symbol];
  networkSelect.replaceChildren(...options.map(key => new Option(networks[key].label, key)));
  networkSelect.value = route ?? options[0]!;
  networkSelect.disabled = options.length === 1;
  find("#asset-logo").replaceChildren(icon(token.symbol, "coin"));
  find("#pay-unit").textContent = token.symbol;
}

function details(payment: Payment | Entry, masked = false) {
  const complete = "time" in payment;
  const { draft, amount: units, fee, remaining } = payment;
  const token = assetFor(draft.symbol);
  const sending = draft.direction === "send";
  const action = sending ? "send" : "receipt";
  const redact = (value: string) => masked ? "••••••" : value;
  form.hidden = true;
  find("#pay-summary").hidden = false;
  find("#pay-note").textContent = complete ? "Simulated transfer · #" + payment.id
    : "Check the amount, address and network before confirming.";
  title.textContent = complete ? (sending ? "Send simulated" : "Deposit simulated") : "Review " + action;
  find("#pay-emblem").replaceChildren(icon(complete ? "tick" : "arrow"));
  const figure = element("strong", "", redact(money(units, token)));
  figure.classList.toggle("long-amount", figure.textContent!.length > 18);
  find("#pay-result").replaceChildren(icon(token.symbol, "coin"), figure,
    element("span", "", redact(usd(payment.usd))));
  const facts = find("#pay-facts");
  facts.replaceChildren();
  function fact(label: string, value: string) {
    const row = element("div");
    row.append(element("dt", "", label), element("dd", "", value));
    facts.append(row);
  }
  fact("Network", networks[draft.network].label);
  fact(sending ? "Recipient" : "Your address", draft.recipient);
  if (complete) fact("Recorded", new Date(payment.time).toLocaleString());
  if (!complete && !draft.recipient.startsWith("KODO-")) {
    fact("Address check", draft.recipient === examples[draft.network]
      ? "Sample only · never send funds" : "Format only · owner unknown");
  }
  if (sending) {
    fact("Simulated fee", redact(feeText(draft.network) + " (" + usd(payment.feeUsd) + ")"));
    fact("Total debit", redact(token.symbol === draft.network ? money(units + fee, token)
      : money(units, token) + " + " + feeText(draft.network)));
  } else fact("Fee to you", "None");
  fact(complete ? "Balance after transfer" : "New balance", balancesHidden ? "••••••" : money(remaining, token));
  find("#pay-result-note").textContent = complete
    ? "Demo receipt only. No funds moved on the network."
    : "No real funds will move. Demo history stays in this browser. Public addresses are shortened before saving.";
  find("#pay-edit").hidden = complete;
  const download = find<HTMLButtonElement>("#pay-download");
  download.hidden = !complete || masked;
  download.onclick = complete && !masked ? () =>
    downloadText("Kodofi-demo-" + payment.id + ".txt", receiptText(paymentRow(payment))) : null;
  finish.textContent = complete ? "Done" : "Confirm simulation";
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  title.focus();
}

export function openReceipt(entry: Entry) {
  dialog.dataset.mode = entry.draft.direction;
  details(entry, balancesHidden);
}

export function drawActivity(session: Session, masked: boolean) {
  balancesHidden = masked;
  const count = session.entries.length;
  find("#activity").hidden = !count;
  const list = find("#payment-list");
  list.replaceChildren();
  for (const payment of session.entries.slice(-3).reverse()) {
    const { symbol, direction, network } = payment.draft;
    const sending = direction === "send";
    const row = element("li");
    const button = element("button");
    const label = element("span", "", (sending ? "Sent " : "Received ") + symbol);
    label.append(element("small", "", networks[network].label + " · Demo #" + payment.id));
    const delta = element("span", sending ? "" : "gain", masked ? "••••••" :
      (sending ? "−" : "+") + money(payment.amount, assetFor(symbol)));
    button.append(icon(symbol, "coin"), label, delta, icon("chevron"));
    button.setAttribute("aria-haspopup", "dialog");
    button.addEventListener("click", () => openReceipt(payment));
    row.append(button);
    list.append(row);
  }
}

export function setupPayments(session: Session, refresh: () => void) {
  const id = session.account;
  const wallet = { session, receipt: null as Balance | null };
  let mode: Draft["direction"] = "send";
  let pending: Payment | null = null;
  let revision = 0;
  let scanning = false;
  const mine = () => address(asset(), network(), id);
  for (const symbol of Object.keys(routes)) {
    assetSelect.add(new Option(symbol, symbol));
  }

  function preview() {
    const token = asset();
    const route = network();
    recipient.placeholder = (route === "BTC" ? "Bitcoin mainnet" : networks[route].label) + " or Kodofi address";
    const available = quantityOf(token, { available: wallet.receipt!.available, changes: wallet.session.changes });
    const raw = amount.value.trim();
    const receiving = mode === "receive";
    const offline = wallet.receipt!.stale || wallet.receipt!.status === "Review";
    const fee = networks[route].fee;
    const native = assetFor(route);
    const cost = valueInCents(fee, native.decimals, native.price);
    setError();
    find("#pay-fee").textContent = feeText(route) + " · " + usd(cost);
    find("#pay-available").textContent = (offline ? "Last known " : "Available ")
      + (balancesHidden ? "••••••" : money(available, token));
    find("#pay-max").hidden = receiving || balancesHidden;
    find("#pay-usd").textContent = "";
    let valid = true;
    if (raw) {
      try {
        const units = parseAmount(raw, token);
        find("#pay-usd").textContent = "≈ " + usd(valueInCents(units, token.decimals, token.price));
      } catch (reason) {
        valid = false;
        setError(message(reason));
      }
    }
    if (receiving) {
      const text = mine();
      const request = text + (raw ? "?amount=" + raw : "");
      find("#request-text").textContent = text;
      canvas.hidden = !valid;
      save.hidden = !valid;
      if (valid) {
        drawRequest(canvas, request);
        save.href = canvas.toDataURL("image/png");
        save.download = "Kodofi-" + token.symbol + "-" + route + ".png";
      } else {
        save.removeAttribute("href");
      }
    }
    if (offline) setError("Resume the transfer simulator until balances are current.");
    submit.disabled = scanning || offline || !valid || (receiving && !raw);
  }

  function invalidate() {
    revision++;
    scanning = false;
    find("#scan-note").textContent = "";
    find("#copy-note").textContent = "";
    find("#pay-copy span").textContent = "Copy address";
    preview();
  }

  function edit() {
    pending = null;
    const receiving = mode === "receive";
    title.textContent = receiving ? "Receive" : "Send";
    find("#pay-note").textContent = receiving ? "For Kodofi simulations only. Never send real funds to this QR."
      : "Simulation only. Paste a public address or load a QR image. Never enter a private key or recovery phrase.";
    find("#pay-emblem").replaceChildren(icon("arrow"));
    find("#recipient-fields").hidden = receiving;
    find("#receive-fields").hidden = !receiving;
    find("#pay-fees").hidden = receiving;
    find("#optional").hidden = !receiving;
    find("#pay-summary").hidden = true;
    submit.textContent = receiving ? "Simulate deposit" : "Review send";
    form.hidden = false;
    invalidate();
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
    title.focus();
  }

  for (const button of document.querySelectorAll<HTMLButtonElement>("[data-mode]")) {
    button.addEventListener("click", () => {
      const parent = button.closest("dialog");
      const token = assetFor(parent?.dataset.symbol ?? "USDC");
      parent?.close();
      mode = button.dataset.mode as Draft["direction"];
      dialog.dataset.mode = mode;
      form.reset();
      chooseAsset(token);
      edit();
    });
  }
  assetSelect.addEventListener("change", () => {
    chooseAsset(asset());
    recipient.value = amount.value = "";
    invalidate();
  });
  networkSelect.addEventListener("change", () => {
    recipient.value = "";
    invalidate();
  });
  amount.addEventListener("input", invalidate);
  find("#pay-sample").addEventListener("click", () => {
    recipient.value = examples[network()];
    invalidate();
    find("#scan-note").textContent = "Public example · demo only";
    amount.focus();
  });
  find("#pay-max").addEventListener("click", () => {
    const max = spendable(asset(), network(), wallet.session, wallet.receipt!);
    amount.value = quantityText(max, asset().decimals).replaceAll(",", "");
    invalidate();
  });

  function loadRequest(request: ReturnType<typeof readRequest>) {
    if (request.recipient.endsWith("-" + id)) throw new Error("This is your own address. Try a different demo wallet.");
    chooseAsset(request.asset, request.network);
    recipient.value = request.recipient;
    amount.value = request.amount;
    invalidate();
    find("#scan-note").textContent = "Request loaded";
  }

  recipient.addEventListener("input", () => {
    invalidate();
    if (recipient.value.includes("?")) {
      try { loadRequest(readRequest(recipient.value)); }
      catch (reason) { setError(message(reason)); }
    }
  });
  find("#pay-scan").addEventListener("click", () => fileInput.click());
  fileInput.addEventListener("change", async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    fileInput.value = "";
    recipient.value = amount.value = "";
    scanning = true;
    const scan = ++revision;
    preview();
    find("#scan-note").textContent = "Reading image…";
    try {
      const request = await scanFile(file, { symbol: asset().symbol, network: network() });
      if (scan === revision && dialog.open) loadRequest(request);
    } catch (reason) {
      if (scan === revision) {
        invalidate();
        setError(message(reason));
      }
    }
  });

  find("#pay-copy").addEventListener("click", async () => {
    const version = revision;
    try {
      await navigator.clipboard.writeText(mine());
      if (version === revision) find("#pay-copy span").textContent = "Copied";
    } catch {
      if (version !== revision) return;
      const range = document.createRange();
      range.selectNodeContents(find("#request-text"));
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      find("#copy-note").textContent = "Address selected. Use your device’s copy command.";
    }
  });

  form.addEventListener("submit", event => {
    event.preventDefault();
    if (submit.disabled || form.hidden) return;
    try {
      pending = review({
        direction: mode, symbol: asset().symbol, network: network(),
        recipient: mode === "send" ? recipient.value : mine(), amount: amount.value,
      }, wallet.session, wallet.receipt!);
      details(pending);
    } catch (reason) {
      setError(message(reason));
    }
  });
  find("#pay-edit").addEventListener("click", edit);
  finish.addEventListener("click", () => {
    if (!pending) {
      dialog.close();
      return;
    }
    const approved = pending;
    pending = null;
    try {
      wallet.session = confirm(approved, wallet.session, wallet.receipt!);
    } catch (reason) {
      edit();
      setError(message(reason));
      return;
    }
    refresh();
    recipient.value = "";
    details(wallet.session.entries.at(-1)!, balancesHidden);
  });
  find("#pay-close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => {
    recipient.value = "";
    find("#pay-facts").replaceChildren();
    revision++;
    pending = null;
  });
  const reset = find<HTMLDialogElement>("#reset-dialog");
  find("#reset-payments").addEventListener("click", () => reset.showModal());
  find("#history-reset").addEventListener("click", () => reset.showModal());
  find("#keep-payments").addEventListener("click", () => reset.close());
  find("#clear-payments").addEventListener("click", () => {
    wallet.session = startSession(id);
    reset.close();
    refresh();
  });
  return wallet;
}
