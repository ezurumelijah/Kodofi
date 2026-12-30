import { balanceText } from "./portfolio.ts";
import { chains, networkName, explorerLink, lookup, networkClient, publicId, type Chain, type Kind, type Reading } from "./testnets.ts";
import { ethUsdc, solUsdc, usdcText } from "./usdc.ts";
import { checkEthereum, type Connection } from "./wallets.ts";
import { chooseWallet } from "./connect-ui.ts";
import { disconnectPaired, forgetWallet } from "./pairing-ui.ts";
import { find } from "./ui.ts";
import { attachSigner, resetSend, showReceipt } from "./transfer-ui.ts";
import type { Transfer } from "./sepolia.ts";
import { offerTracking, offerConnected, setupAccounts } from "./accounts-ui.ts";
import { resetSwap, attachSwap } from "./swap-ui.ts";
import { resetReceive } from "./receive-ui.ts";
import { savedReview, refreshUpdate, setupUpdates } from "./updates.ts";

const networkButtons = document.querySelectorAll<HTMLButtonElement>("[data-chain]");
export type WalletView = "#wallet" | "#swap" | "#send" | "#receive" | "#transaction";
export type RecordRequest = { network: Chain; transaction?: string; tracking?: NonNullable<typeof tracking> };
let openRecord: (request: RecordRequest) => void;
const input = find<HTMLInputElement>("#net-input");
const submit = find<HTMLButtonElement>("#net-submit");
const connectButton = find<HTMLButtonElement>("#net-connect");
const switchAccount = find<HTMLButtonElement>("#switch-account");
const manage = find<HTMLButtonElement>("#wc-manage");
const example = find<HTMLButtonElement>("#net-example");
const link = find<HTMLAnchorElement>("#net-explorer");
const copy = find<HTMLButtonElement>("#net-copy");
const value = find("#net-value");
const detail = find("#net-detail");
const reference = find("#net-reference");
const timestamp = find("#net-time");
const notice = find("#net-notice");
const tokenCheck = find<HTMLButtonElement>("#token-check");
const tokenValue = find("#token-value");
let chain: Chain = "sepolia";
let kind: Kind = "address";
let action: "swap" | "send" | "receive" | "lookup" = "lookup";
let tracking: { transfer: Transfer; attempts: number; uncertain: boolean } | null = null;
let poll: number | undefined;
let controller: AbortController | null = null;
let connection: Connection | null = null;
let recheck: AbortController | undefined;
let revision = 0;
const checkLabel = () => kind === "address" ? "Check balance" : "Check transaction";

function announce(message = "") {
  notice.textContent = message;
  notice.hidden = !message;
}

function clearReading() {
  clearTimeout(poll);
  offerTracking();
  find("#token-panel").hidden = true;
  tokenValue.textContent = "Test USDC";
  tokenCheck.disabled = false;
  tokenCheck.textContent = "Check USDC";
  tokenCheck.onclick = null;
  showReceipt();
  revision++;
  controller?.abort();
  controller = null;
  announce();
  link.hidden = true;
  copy.hidden = true;
  copy.textContent = "Copy ID";
  link.removeAttribute("href");
  reference.textContent = "";
  timestamp.textContent = "No request made";
  value.textContent = kind === "address" ? "— " + chains[chain].asset : "Awaiting transaction ID";
  value.className = "placeholder";
  detail.textContent = kind === "address"
    ? "Check an address to see its balance on " + chains[chain].label + "."
    : "Confirmation details will appear here.";
  if (kind === "tx" && chain === "devnet") value.textContent = "Awaiting signature";
  submit.disabled = false;
  submit.textContent = checkLabel();
}

function track(hash: string, transfer: Transfer, uncertain: boolean) {
  openRecord({ network: chain, transaction: hash, tracking: { transfer, attempts: 0, uncertain } });
}

function describeView() {
  const net = chains[chain];
  const destination = networkName(chain);
  let title: string, intro: string;
  if (action === "swap") {
    title = "Swap tokens";
    intro = "Exchange test ETH and USDC on Ethereum Sepolia. Get a live quote, then review the trade before signing.";
  } else if (action === "send") {
    title = "Send crypto";
    intro = "Send test " + net.asset + (chain === "signet" || chain === "bnb" ? "" : " or USDC") + " on " + destination +
      ". Review the recipient and fees before you sign.";
  } else if (action === "receive") {
    title = "Receive crypto";
    intro = "Share your " + destination + " address or QR code to receive test " + net.asset + ".";
  } else if (kind === "tx") {
    title = "Transaction lookup";
    intro = "Check a transfer on " + destination + " using its " + (chain === "devnet" ? "signature." : "transaction ID.");
  } else {
    title = "Wallet overview";
    intro = "Check your balance, send or receive test crypto, or follow a public address.";
  }
  find("#wallet-heading").textContent = title;
  find("#wallet-intro").textContent = intro;
  find("#wallet-actions").hidden = find("#balances").hidden = action !== "lookup" || kind !== "address";
  find("#wallet-return").hidden = action === "swap" || (action === "lookup" && kind === "address");
  find(".network-label").hidden = find(".networks").hidden = action === "swap";
}

function connectionLabel() {
  offerConnected(connection && action === "lookup" ? { chain, address: connection.address } : undefined);
  find("#address-divider").hidden = !!connection || action !== "lookup" || kind !== "address";
  find("#net-wallet").classList.toggle("connected", !!connection);
  if (connection) connectButton.removeAttribute("aria-haspopup");
  else connectButton.setAttribute("aria-haspopup", "dialog");
  const info = find("#local-session");
  switchAccount.hidden = !connection?.local;
  manage.hidden = !connection?.paired;
  info.hidden = !connection?.local && !connection?.paired && !connection?.walletName;
  info.textContent = connection?.local ? "Account " + connection.account + " · Locks after 5 minutes of inactivity"
    : connection?.paired ? connection.paired.name + " via WalletConnect · Until " + new Date(connection.paired.expiry).toLocaleTimeString()
    : connection?.walletName ? connection.walletName + (connection.solana ? " · Devnet" : " · Read only") : "";
  connectButton.textContent = connection?.local ? "Lock wallet" : connection ? "Disconnect" : "Connect wallet";
}

function reset(keepWallet = false) {
  const sending = action === "send";
  const receiving = action === "receive";
  clearReading();
  tracking = null;
  if (!keepWallet) {
    recheck?.abort();
    if (!connection?.paired) connection?.release();
    disconnectPaired(kind === "tx" ? undefined : chain);
    connection = null;
  }
  input.value = connection?.address ?? "";
  input.readOnly = !!connection;
  example.hidden = !!connection;
  const net = chains[chain];
  describeView();
  find("#net-form").hidden = find("#net-lookup").hidden = action !== "lookup";
  find("#net-extension").hidden = !!connection || receiving;
  resetSend(sending, connection, track, chain);
  resetSwap(action === "swap", connection);
  const balance = kind === "address";
  const field = balance ? "Public address" : chain === "devnet" ? "Transaction signature" : "Transaction ID";
  for (const button of networkButtons) button.setAttribute("aria-pressed", String(button.dataset.chain === chain));
  find("#net-label").textContent = balance && connection ? "Connected address" : field;
  find("#net-output").textContent = net.label + (balance ? " balance" : " transaction");
  find("#net-source").textContent = net.service;
  input.placeholder = balance ? { bnb: "0x…", sepolia: "0x…", devnet: "Base58 public key", signet: "tb1…, m…, n… or 2…" }[chain]
    : { bnb: "0x followed by 64 hex digits", sepolia: "0x followed by 64 hex digits", devnet: "Base58 signature", signet: "64 hex digits" }[chain];
  find("#net-help").textContent = !balance ? "Refresh to check for new confirmations."
    : chain === "signet" ? "Signet and Bitcoin testnet share address formats. Only Signet is queried."
    : "Only " + net.label + " is queried, even if the address also exists on mainnet.";
  find("#net-wallet").hidden = !balance;
  connectionLabel();
  connectButton.disabled = false;
  find("#net-extension").textContent = chain === "signet" && sending
    ? "Use a local Kodofi test wallet to send BTC on Signet."
    : "Choose " + (chain === "sepolia" || chain === "bnb" ? "MetaMask, WalletConnect" : chain === "devnet" ? "Phantom, Solflare, WalletConnect" : net.wallet)
      + " or create a Kodofi test wallet.";
  const identifier = balance ? "public address" : chain === "devnet" ? "transaction signature" : "transaction ID";
  find("#net-privacy").textContent = action === "swap"
    ? "Quotes use public Sepolia pools. Reviewing a trade shares your address and transaction with your wallet or PublicNode. Use test funds only."
    : sending
    ? chain === "signet" ? "Kodofi verifies confirmed outputs with Blockstream and submits approved Signet transfers there. UniSat supports lookups and receiving only."
      : chain === "devnet"
      ? "Kodofi checks both addresses and the fee with Solana Devnet. After approval, Kodofi submits the signed transfer to Devnet."
      : chain === "bnb" ? "Use BNB Smart Chain Testnet (chain 97) only. BNB Chain checks network fees for local and WalletConnect transfers."
      : "Kodofi uses PublicNode for public lookups and for local and WalletConnect fee checks. Your paired wallet approves and submits WalletConnect transfers."
    : "Checking sends the " + identifier + " to " + net.service +
    (balance ? ". No signature is required." : ". Kodofi clears the lookup when you leave this view.");
  resetReceive(receiving, chain, connection, transaction => openRecord({ network: chain, transaction }));
}

function offerTokenBalance(id: string) {
  if (chain === "signet" || chain === "bnb") return;
  const network = chain;
  const version = revision;
  const pending = controller = new AbortController();
  find("#token-panel").hidden = false;
  tokenCheck.onclick = async () => {
    tokenCheck.disabled = true;
    tokenValue.textContent = "Checking USDC…";
    try {
      const { rpc } = await networkClient(network, AbortSignal.any([pending.signal, AbortSignal.timeout(15_000)]));
      const units = network === "devnet" ? (await solUsdc(rpc, id)).balance : await ethUsdc(rpc, id);
      if (revision === version) tokenValue.textContent = usdcText(units);
    } catch {
      if (revision === version) tokenValue.textContent = "USDC unavailable";
    } finally {
      if (revision === version) {
        tokenCheck.disabled = false;
        tokenCheck.textContent = "Refresh USDC";
      }
    }
  };
}

function show(reading: Reading, id: string) {
  const net = chains[chain];
  value.className = "";
  if (reading.kind === "address") {
    value.textContent = balanceText(reading.units, net.decimals) + " " + net.asset;
    if (value.textContent.length > 16) value.className = "long-balance";
    const base = { bnb: "wei", sepolia: "wei", devnet: "lamports", signet: "sats" }[chain];
    detail.textContent = reading.units.toLocaleString("en-US") + " " + base + " · " + reading.basis;
    offerTracking({ chain, address: id, balance: reading });
    offerTokenBalance(id);
  } else {
    value.textContent = reading.status;
    const { confirmations } = reading;
    detail.textContent = reading.detail + (confirmations === undefined ? "" :
      " · " + confirmations.toLocaleString("en-US") + (confirmations === 1 ? " confirmation" : " confirmations"));
    const expected = tracking?.transfer ?? savedReview(chain, id);
    const mismatch = showReceipt(reading.receipt, expected) === "mismatch";
    const missing = expected && chain === "devnet" && !reading.receipt &&
      (reading.status === "Confirmed" || reading.status === "Finalized");
    if (mismatch || missing) {
      value.textContent = mismatch ? "Review mismatch" : "Receipt unavailable";
      detail.textContent = "The network reports " + reading.status + ". Verify the recipient and amount in the explorer before retrying.";
    }
    if (reading.status !== "Not found") refreshUpdate(chain, id, value.textContent);
  }
  reference.textContent = id;
  copy.hidden = kind !== "tx";
  timestamp.textContent = "Checked " + new Date().toLocaleTimeString();
  link.href = explorerLink(chain, kind, id);
  link.hidden = false;
  submit.textContent = "Refresh";
  if (!tracking && matchMedia("(max-width: 790px)").matches) {
    find("#net-lookup").scrollIntoView({ block: "nearest" });
  }
}

copy.onclick = async () => {
  const version = revision;
  try {
    await navigator.clipboard.writeText(reference.textContent!);
    if (version === revision) copy.textContent = "Copied";
  } catch {
    if (version !== revision) return;
    input.select();
    announce("Transaction ID selected. Use your device’s copy command.");
  }
};

async function run(background = false) {
  if (!background) clearReading();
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
  if (!background) {
    value.textContent = "Checking " + chains[chain].label + "…";
    detail.textContent = "Reading public network data.";
    timestamp.textContent = "";
  }
  if (tracking) {
    reference.textContent = id;
    copy.hidden = false;
    link.href = explorerLink(chain, kind, id);
    link.hidden = false;
    announce("Save the transaction ID to resume tracking after you leave this view.");
  }
  let again = false;
  try {
    const result = await lookup(chain, kind, id, pending.signal);
    if (revision !== version) return;
    show(result, id);
    if (tracking && result.kind === "tx") {
      if (result.status !== "Not found") {
        tracking.uncertain = false;
      }
      if (result.status === "Not found") {
        value.textContent = "Awaiting network";
        detail.textContent = "The provider has no record yet. Check your wallet before retrying.";
      }
      again = result.status !== "Failed" && (chain === "devnet" ? result.status !== "Finalized" : (result.confirmations ?? 0) < 3);
    }
  } catch (reason) {
    if (revision !== version) return;
    showReceipt();
    value.textContent = "Lookup unavailable";
    detail.textContent = pending.signal.aborted ? "The network took too long. Try again."
      : reason instanceof TypeError || reason instanceof SyntaxError ? "Check your connection or try again later."
      : (reason as Error).message;
    submit.textContent = "Try again";
    again = !!tracking;
  } finally {
    clearTimeout(timeout);
    if (revision === version) {
      if (controller === pending) controller = null;
      submit.disabled = false;
      const seconds = chain === "devnet" ? 5 : 15;
      if (tracking && again && tracking.attempts++ < 24) {
        announce(tracking.uncertain ? "Submission unconfirmed. Save the " + (chain === "devnet" ? "signature" : "transaction ID") + " and check its status before retrying."
          : "Tracking every " + seconds + " seconds. Save the transaction ID to resume later.");
        poll = window.setTimeout(() => void run(true), seconds * 1000);
      } else if (tracking && again) {
        announce("Automatic checks paused. Use Refresh or check your wallet. Keep the transaction ID.");
      }
    }
  }
}

switchAccount.onclick = () => {
  reset();
  connectButton.click();
};
function pairingEnded(session: Connection) {
  if (connection !== session) return;
  find<HTMLDialogElement>("#wallet-dialog").close();
  connection = null;
  reset();
  announce("WalletConnect session ended. Select Connect wallet to continue.");
}
manage.onclick = () => {
  const previous = connection;
  if (!previous?.paired) return;
  chooseWallet(chain, () => {}, next => {
    if (previous !== connection) { forgetWallet(next); return; }
    if (previous === next) return;
    connection = next;
    reset(true);
    announce("Wallet switched. Check the address before continuing.");
  }, pairingEnded, previous);
};
connectButton.onclick = () => {
  if (connection) {
    const local = !!connection.local;
    if (connection.paired) {
      forgetWallet(connection);
      pairingEnded(connection);
      return;
    }
    reset();
    announce(local ? "Wallet locked." : "Account cleared from Kodofi. Manage site permissions in your wallet.");
    return;
  }
  clearReading();
  const version = revision;
  let current: Connection | undefined;
  chooseWallet(chain, () => {
    if (!current || connection !== current) return;
    reset();
    announce(current.local ? "Wallet locked after 5 minutes of inactivity." : "Wallet or network changed. Reconnect to check this account.");
  }, session => {
    if (revision !== version) {
      forgetWallet(session);
      return;
    }
    current = connection = session;
    find("#net-extension").hidden = true;
    input.value = session.address;
    input.readOnly = true;
    example.hidden = true;
    connectionLabel();
    if (action === "receive") {
      reset(true);
      if (matchMedia("(max-width: 790px)").matches) find("#receive-panel").scrollIntoView({ block: "nearest" });
    } else if (action === "swap") {
      attachSwap(session);
    } else if (action === "send") {
      attachSigner(session);
    } else {
      find("#net-label").textContent = "Connected address";
      announce("Connected. Check your balance or follow this address to see its activity.");
    }
  }, pairingEnded);
};

for (const button of networkButtons) button.onclick = () => {
  if (button.dataset.chain === chain) return;
  chain = button.dataset.chain as Chain;
  reset();
};
input.oninput = () => {
  tracking = null;
  clearReading();
};
example.onclick = () => {
  tracking = null;
  input.value = chains[chain][kind];
  void run();
};
find<HTMLFormElement>("#net-form").onsubmit = event => {
  event.preventDefault();
  if (!submit.disabled) void run();
};

export function leaveTestnets() {
  disconnectPaired();
  action = "lookup";
  chain = "sepolia";
  kind = "address";
  reset();
}
function verifyOnReturn() {
  recheck?.abort();
  const session = connection;
  if (document.hidden || !session || session.local) return;
  if (session.solana && !session.solana.active() && connection === session) {
    reset();
    announce("Devnet account changed. Reconnect to continue.");
    return;
  }
  if (!session.ethereum) return;
  const check = recheck = new AbortController();
  const invalidate = () => {
    if (check.signal.aborted || session !== connection) return;
    reset();
    announce("Could not verify this account on " + chains[chain].label + ". Unlock your wallet and reconnect.");
  };
  const timeout = window.setTimeout(invalidate, 15_000);
  check.signal.addEventListener("abort", () => clearTimeout(timeout), { once: true });
  void checkEthereum(session.ethereum, session.address, check.signal, chain === "bnb" ? "bnb" : "sepolia")
    .catch(invalidate).finally(() => clearTimeout(timeout));
}
document.addEventListener("visibilitychange", verifyOnReturn);
window.addEventListener("pagehide", leaveTestnets);
export function setupWalletViews(open: typeof openRecord) {
  openRecord = open;
  const select = (network: Chain, transaction?: string) => open(transaction ? { network, transaction } : { network });
  setupAccounts(select);
  setupUpdates(select);
}

export function showWalletView(view: WalletView, request?: RecordRequest) {
  const next = view === "#swap" ? "swap" : view === "#send" ? "send" : view === "#receive" ? "receive" : "lookup";
  const nextKind = view === "#transaction" ? "tx" : "address";
  const network = view === "#swap" ? "sepolia" : request?.network ?? chain;
  const changingNetwork = network !== chain;
  const keep = kind === "address" && nextKind === "address" && !changingNetwork;
  chain = network;
  action = next;
  kind = nextKind;
  reset(keep);
  if (view === "#transaction" && request?.transaction) {
    tracking = request.tracking ?? null;
    input.value = request.transaction;
    void run();
  }
}
