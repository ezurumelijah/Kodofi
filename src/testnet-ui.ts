import { quantityText } from "./portfolio.ts";
import { chains, explorerLink, lookup, publicId, type Chain, type Kind, type Reading } from "./testnets.ts";
import { connect, connectionMessage, type Connection, type Providers } from "./wallets.ts";
import { find } from "./ui.ts";

const networkButtons = document.querySelectorAll<HTMLButtonElement>("[data-chain]");
const modes = document.querySelectorAll<HTMLButtonElement>("[data-kind]");
const input = find<HTMLInputElement>("#net-input");
const submit = find<HTMLButtonElement>("#net-submit");
const connectButton = find<HTMLButtonElement>("#net-connect");
const example = find<HTMLButtonElement>("#net-example");
const link = find<HTMLAnchorElement>("#net-explorer");
const value = find("#net-value");
const detail = find("#net-detail");
const reference = find("#net-reference");
const timestamp = find("#net-time");
const notice = find("#net-notice");
let chain: Chain = "sepolia";
let kind: Kind = "address";
let controller: AbortController | null = null;
let connection: Connection | null = null;
let revision = 0;
const checkLabel = () => kind === "address" ? "Check balance" : "Check transaction";

function announce(message = "") {
  notice.textContent = message;
  notice.hidden = !message;
}

function clearReading() {
  revision++;
  controller?.abort();
  controller = null;
  announce();
  link.hidden = true;
  link.removeAttribute("href");
  reference.textContent = "";
  timestamp.textContent = "No request made";
  value.textContent = "Ready to check";
  value.className = "placeholder";
  detail.textContent = kind === "address"
    ? "Use a public address, connect a wallet or try a live example."
    : "Enter a transaction or try a live example to see its confirmation status.";
  submit.disabled = false;
  submit.textContent = checkLabel();
}

function reset() {
  clearReading();
  connection?.release();
  connection = null;
  input.value = "";
  input.readOnly = false;
  example.hidden = false;
  const net = chains[chain];
  const balance = kind === "address";
  const field = balance ? "Public address" : chain === "devnet" ? "Transaction signature" : "Transaction ID";
  for (const button of networkButtons) button.setAttribute("aria-pressed", String(button.dataset.chain === chain));
  for (const button of modes) button.setAttribute("aria-pressed", String(button.dataset.kind === kind));
  find("#net-label").textContent = field;
  find("#net-output").textContent = net.label + (balance ? " balance" : " transaction");
  find("#net-source").textContent = net.service;
  input.placeholder = balance ? { sepolia: "0x…", devnet: "Base58 public key", signet: "tb1…, m…, n… or 2…" }[chain]
    : { sepolia: "0x followed by 64 hex digits", devnet: "Base58 signature", signet: "64 hex digits" }[chain];
  find("#net-help").textContent = !balance ? "Refresh to check for new confirmations."
    : chain === "signet" ? "Signet and Bitcoin testnet share address formats. Only Signet is queried."
    : "Only " + net.label + " is queried, even if the address also exists on mainnet.";
  find("#net-wallet").hidden = !balance;
  connectButton.textContent = "Connect wallet";
  connectButton.disabled = false;
  find("#net-extension").textContent = chain === "devnet" ? "Phantom shares the public key. Kodofi reads Devnet only."
    : "Select " + net.label + " in your " + net.wallet + " before connecting.";
  const identifier = balance ? "public address" : chain === "devnet" ? "transaction signature" : "transaction ID";
  find("#net-privacy").textContent = "Checking sends the " + identifier + " to " + net.service +
    ". Kodofi clears it when you leave this view.";
}

function show(reading: Reading, id: string) {
  const net = chains[chain];
  value.className = "";
  if (reading.kind === "address") {
    const places = Math.min(6, net.decimals);
    const scale = 10n ** BigInt(net.decimals - places);
    const rounded = (reading.units + scale / 2n) / scale;
    const prefix = reading.units % scale === 0n ? "" : "≈ ";
    value.textContent = (reading.units > 0n && rounded === 0n ? "< 0.000001" : prefix + quantityText(rounded, places)) + " " + net.asset;
    if (value.textContent.length > 16) value.className = "long-balance";
    const base = { sepolia: "wei", devnet: "lamports", signet: "sats" }[chain];
    detail.textContent = reading.units.toLocaleString("en-US") + " " + base + " · " + reading.basis;
  } else {
    value.textContent = reading.status;
    const { confirmations } = reading;
    detail.textContent = reading.detail + (confirmations === undefined ? "" :
      " · " + confirmations.toLocaleString("en-US") + (confirmations === 1 ? " confirmation" : " confirmations"));
  }
  reference.textContent = id;
  timestamp.textContent = "Checked " + new Date().toLocaleTimeString();
  link.href = explorerLink(chain, kind, id);
  link.hidden = false;
  submit.textContent = "Refresh";
  if (matchMedia("(max-width: 790px)").matches) {
    find(".net-result").scrollIntoView({ block: "nearest" });
  }
}

async function run() {
  clearReading();
  let id: string;
  try {
    id = publicId(chain, kind, input.value);
  } catch (error) {
    announce((error as Error).message);
    input.focus();
    return;
  }
  const version = revision;
  const pending = controller = new AbortController();
  const timeout = setTimeout(() => pending.abort(), 15000);
  submit.disabled = true;
  submit.textContent = "Checking…";
  value.textContent = "Checking " + chains[chain].label + "…";
  detail.textContent = "Reading public network data.";
  timestamp.textContent = "";
  try {
    const result = await lookup(chain, kind, id, pending.signal);
    if (revision === version) show(result, id);
  } catch (reason) {
    if (revision !== version) return;
    value.textContent = "Lookup unavailable";
    detail.textContent = pending.signal.aborted ? "The network took too long. Try again."
      : reason instanceof TypeError || reason instanceof SyntaxError ? "Check your connection or try again later."
      : (reason as Error).message;
    submit.textContent = "Try again";
  } finally {
    clearTimeout(timeout);
    if (revision === version) {
      controller = null;
      submit.disabled = false;
    }
  }
}

connectButton.onclick = async () => {
  if (connection || input.readOnly) {
    reset();
    announce("Account cleared from Kodofi. Manage site permissions in your wallet.");
    return;
  }
  clearReading();
  const version = revision;
  input.readOnly = true;
  input.value = "";
  example.hidden = true;
  submit.disabled = true;
  connectButton.textContent = "Cancel connection";
  announce("Approve public account access in your wallet.");
  try {
    const session = await connect(chain, window as Providers, () => {
      if (connection !== session) return;
      reset();
      announce("Wallet or network changed. Reconnect to check this account.");
    });
    if (revision !== version) {
      session.release();
      return;
    }
    connection = session;
    input.value = connection.address;
    connectButton.textContent = "Disconnect";
    submit.disabled = false;
    announce("Connected. Select Check balance to look up this public address.");
  } catch (reason) {
    if (revision !== version) return;
    reset();
    announce(connectionMessage(reason));
  }
};

for (const button of networkButtons) button.onclick = () => {
  if (button.dataset.chain === chain) return;
  chain = button.dataset.chain as Chain;
  reset();
};
for (const button of modes) button.onclick = () => {
  if (button.dataset.kind === kind) return;
  kind = button.dataset.kind as Kind;
  reset();
};
input.oninput = clearReading;
example.onclick = () => {
  input.value = chains[chain][kind];
  void run();
};
find<HTMLFormElement>("#net-form").onsubmit = event => {
  event.preventDefault();
  if (!submit.disabled) void run();
};

export function leaveTestnets() {
  chain = "sepolia";
  kind = "address";
  reset();
}
window.addEventListener("pagehide", leaveTestnets);
reset();
