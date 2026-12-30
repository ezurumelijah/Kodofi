import { format, TARGET, units } from "./transfer.ts";
import { scenarios } from "./scenarios.ts";
import { balanceAt, openWallet, storageKey } from "./storage.ts";
import { find } from "./ui.ts";
import { showBalance } from "./dashboard.ts";
import { canReplay } from "./payments.ts";
import { setupPayments } from "./payment-ui.ts";
import { updateHistory } from "./history-ui.ts";
import { leaveTestnets } from "./testnet-ui.ts";
import { clearAccounts } from "./accounts-ui.ts";
import { showMarkets } from "./market-ui.ts";
import { clearUpdates } from "./updates.ts";

const buttons = document.querySelectorAll<HTMLButtonElement>(".scenarios button");
const guest = new URLSearchParams(location.search).get("guest") === "1";
function storageNote(text: string) {
  const note = find("#storage-note");
  note.textContent = text;
  note.hidden = false;
}
if (guest) storageNote("Temporary wallet · Reloading clears this wallet. Your saved wallet stays separate.");
const store = openWallet(guest ? null : {
  getItem: key => localStorage.getItem(key),
  setItem: (key, value) => localStorage.setItem(key, value),
}, storageNote);
if (!guest) window.addEventListener("storage", event => {
  if (event.key === storageKey || event.key === null) {
    storageNote("Another tab changed this wallet. Reload to see its activity before continuing.");
  }
});
let { amount, active, cursor, time } = store.wallet.replay;
const wallet = setupPayments(store.wallet.session, () => render());

function render(index = active, stepIndex = cursor, deposit = amount) {
  const { steps } = scenarios[index]!;
  const changed = index !== active || stepIndex !== cursor || deposit !== amount;
  const replay = { active: index, cursor: stepIndex, amount: deposit, time: changed ? Date.now() : time };
  const view = balanceAt(replay);
  const session = wallet.session;
  const valid = canReplay(session, view);
  find("#replay-warning").hidden = valid;
  if (!valid) return;
  active = index;
  cursor = stepIndex;
  amount = deposit;
  time = replay.time;
  wallet.receipt = view;
  store.save({ session, replay });
  showBalance(view, session);
  updateHistory({ session, replay }, view);
  const available = view.available + (session.changes.USDC ?? 0n);
  const last = cursor === steps.length - 1;
  buttons.forEach((button, i) => button.setAttribute("aria-pressed", String(i === active)));
  find("#available").textContent = format(available);
  find(".value").classList.toggle("small", format(available).length > 10);
  find("#pending").textContent = format(view.pending) + " USDC";
  find("#network").textContent = view.stale ? "Offline · last known" : "Simulation";
  find("#network").classList.toggle("offline", view.stale);
  find("#amount").textContent = "+" + format(amount) + " USDC";
  find("#status").textContent = view.stale ? "Stale" : view.status;
  find("#status").className = "status " + (view.stale ? "Stale" : view.status);
  find("#confirmations").textContent = view.confirmations + " of " + TARGET + " confirmations";
  find("#block").textContent = view.block
    ? "Block " + view.block.hash + " · " + view.block.height.toLocaleString("en-US") : "No active block";
  document.querySelectorAll(".meter span").forEach((segment, i) => {
    segment.classList.toggle("filled", i < view.confirmations);
  });
  find("#counter").textContent = "Step " + (cursor + 1) + " / " + steps.length;
  const list = find("#events");
  list.replaceChildren();
  steps.forEach((step, i) => {
    const entry = document.createElement("li");
    const label = document.createElement("span");
    entry.className = i < cursor ? "past" : i === cursor ? "current" : "future";
    label.textContent = i < cursor ? "✓" : String(i + 1);
    label.setAttribute("aria-hidden", "true");
    entry.append(label, document.createTextNode(step.title));
    if (i === cursor) {
      const detail = document.createElement("p");
      detail.textContent = step.detail;
      entry.setAttribute("aria-current", "step");
      entry.append(detail);
    }
    list.append(entry);
  });
  find<HTMLButtonElement>("#back").disabled = cursor === 0;
  find("#next span").textContent = last ? "Replay scenario" : "Next event";
  find("#next use").setAttribute("href", last ? "#restart" : "#arrow");
  find("#announce").textContent = [
    steps[cursor]!.title, steps[cursor]!.detail, view.stale ? "Last known" : view.status,
    format(available) + " USDC available", format(view.pending) + " USDC pending",
  ].join(". ");
}

buttons.forEach((button, i) => {
  button.querySelector("span")!.textContent = scenarios[i]!.name;
  button.addEventListener("click", () => {
    render(i, 0);
  });
});
find("#next").addEventListener("click", () => {
  render(active, (cursor + 1) % scenarios[active]!.steps.length);
});
find("#back").addEventListener("click", () => {
  render(active, Math.max(0, cursor - 1));
});
find("#restart-events").addEventListener("click", () => {
  render(active, 0);
});

const dialog = find<HTMLDialogElement>("#deposit-dialog");
const input = find<HTMLInputElement>("#deposit");
find("#edit-amount").addEventListener("click", () => {
  input.value = format(amount).replaceAll(",", "");
  input.setCustomValidity("");
  dialog.showModal();
  input.select();
});
find("#cancel").addEventListener("click", () => dialog.close());
input.addEventListener("input", () => input.setCustomValidity(""));
find("#deposit-dialog form").addEventListener("submit", event => {
  event.preventDefault();
  let proposed = 0n;
  try {
    proposed = units(input.value.trim());
  } catch {
    // Invalid decimals share the same range and precision guidance.
  }
  if (proposed <= 0n || proposed > units("9999")) {
    input.setCustomValidity("Use 0.000001 to 9999 USDC with no commas or extra decimal places.");
    input.reportValidity();
    return;
  }
  dialog.close();
  render(active, cursor, proposed);
});

if (location.protocol === "file:") find("#download").remove();

const wave = find("#wave");
for (let i = 0; i < 36; i++) {
  const line = document.createElementNS("http://www.w3.org/2000/svg", "path");
  const y = 156 + i * 3;
  line.setAttribute("d", `M 108 ${y+100} C 246 ${y+60},270 ${y-30-i*2.5},366 ${y-5} S 503 ${y-42+i*3},584 ${y-146+i*2}`);
  wave.append(line);
}
function navigate() {
  for (const open of document.querySelectorAll<HTMLDialogElement>("dialog[open]")) open.close();
  const routes = { "#overview": "#dashboard", "#transfers": "#simulator", "#history": "#history",
    "#testnets": "#testnets", "#portfolio": "#portfolio", "#markets": "#markets", "#tokens": "#tokens" };
  const current = Object.hasOwn(routes, location.hash) ? location.hash : guest ? "#overview" : "#testnets";
  for (const [hash, selector] of Object.entries(routes)) {
    const page = find(selector);
    page.hidden = hash !== current;
    if (!page.hidden) document.title = "Kodofi · " + page.querySelector("h1")!.textContent;
  }
  if (current !== "#testnets") leaveTestnets();
  const live = current === "#testnets" || current === "#portfolio" || current === "#markets" || current === "#tokens";
  showMarkets(current === "#markets", !live);
  if (!live) {
    clearAccounts();
    clearUpdates();
  }
  find(".demo-badge").textContent = live ? "Test networks" : "Demo wallet";
  find(".brand").setAttribute("href", guest ? "#overview" : "#testnets");
  for (const link of document.querySelectorAll(".views a")) {
    if (link.getAttribute("href") === (current === "#markets" || current === "#tokens" ? "#portfolio" : current)) {
      link.setAttribute("aria-current", "page");
    } else {
      link.removeAttribute("aria-current");
    }
  }
  window.scrollTo(0, 0);
}
window.addEventListener("hashchange", navigate);
navigate();
render();

// A handoff opens the chooser only. Requesting access still needs a wallet tap.
if (!guest && !location.hash && (location.search === "?connect=metamask" || location.search === "?connect=solana")) {
  const devnet = location.search === "?connect=solana";
  try { history.replaceState(null, "", location.pathname); } catch { /* Some webviews restrict history changes. */ }
  if (devnet) find<HTMLButtonElement>("[data-chain=devnet]").click();
  find<HTMLButtonElement>("#net-connect").click();
}
