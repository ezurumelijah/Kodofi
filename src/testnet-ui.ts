import { balanceText } from "./portfolio.ts";
import { chains, networkName, explorerLink, publicId, type Chain, type Kind, type Reading } from "./testnets.ts";
import { backupNotice, walletLookup, walletToken } from "./wallet-reads.ts";
import { usdcText } from "./usdc.ts";
import { AccountChanged, checkEthereum, WrongNetwork, type Connection } from "./wallets.ts";
import { authorizedMetaMask, chooseWallet } from "./connect-ui.ts";
import { disconnectPaired, forgetWallet } from "./pairing-ui.ts";
import { find, icon } from "./ui.ts";
import { attachSigner, resetSend, showReceipt } from "./transfer-ui.ts";
import type { Transfer } from "./sepolia.ts";
import { activityAddress, clearActivity, loadActivity, pauseActivity, setupAccounts } from "./accounts-ui.ts";
import { providers } from "./activity.ts";
import { resetSwap, attachSwap } from "./swap-ui.ts";
import { resetReceive } from "./receive-ui.ts";
import { restoredSubmission, savedReview, refreshUpdate, setupUpdates } from "./updates.ts";
import { setBalances } from "./holdings-ui.ts";
import type { Balances } from "./holdings.ts";

const networkButtons = document.querySelectorAll<HTMLButtonElement>("[data-chain]");
export type WalletView = "#wallet" | "#swap" | "#send" | "#receive" | "#transaction";
export type RecordRequest = { network: Chain; transaction?: string; fromActivity?: boolean; tracking?: NonNullable<typeof tracking> };
let openRecord: (request: RecordRequest) => void;
const input = find<HTMLInputElement>("#net-input");
const paste = find<HTMLButtonElement>("#net-paste");
const providerLabel = find("#net-source");
const netPanel = find("#net-lookup");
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
let tracking: { transfer?: Transfer; attempts: number; uncertain: boolean } | null = null;
let poll: number | undefined;
let controller: AbortController | null = null;
let connection: Connection | null = null;
// Keep only external sessions in memory. Never carry an address or a draft
// between networks. An inactive session must pass a fresh check before use.
const inactive = new Map<Chain, Connection>();
let resuming: AbortController | undefined;
let recheck: AbortController | undefined;
let revision = 0;
let transferCheck: AbortController | undefined;
// Keep the reconnect opt-out separate from pending transaction IDs. Never persist an
// account address, selected provider, permission or signing session.
const disconnectedKey = "kodofi.disconnected";
let allowRestore = true;
try { allowRestore = !sessionStorage.getItem(disconnectedKey); } catch { /* Memory only. */ }

function rememberDisconnect(disconnected: boolean) {
  try {
    if (disconnected) sessionStorage.setItem(disconnectedKey, "1");
    else sessionStorage.removeItem(disconnectedKey);
  } catch { /* Storage may be disabled. */ }
}
let tokenRequest: AbortController | undefined;
let summaryRequest: AbortController | undefined;
let summary = new Map<Chain, Balances>();
let watchOnly = false;
let refresh: number | undefined;
const checkLabel = () => kind === "address" ? "Check balance" : "Check transaction";

function announce(message = "") {
  notice.textContent = message;
  notice.hidden = !message;
}

function balanceHelp() {
  if (connection) return "Loading your wallet balance and recent activity.";
  if (resuming) return "Checking the connected account…";
  if (inactive.size) return "Connect a wallet for " + networkName(chain) + " to see its balance and activity.";
  return "Connect a wallet or look up a public address.";
}

function networkLabels() {
  const others: string[] = [];
  for (const button of networkButtons) {
    const id = button.dataset.chain as Chain;
    const connected = id === chain ? !!connection : inactive.has(id);
    button.classList.toggle("has-wallet", connected);
    button.querySelector<HTMLElement>(".network-session")!.hidden = !connected;
    if (connected && id !== chain) others.push(chains[id].name);
  }
  const hint = find("#other-networks");
  hint.hidden = !others.length || action === "swap";
  hint.textContent = others.length ? "Also connected · " + others.join(", ") : "";
  if (!connection && others.length) hint.textContent = "Still connected · " + others.join(", ");
  const label = find("#net-connect span");
  label.textContent = resuming ? "Checking…" : connection?.local ? "Lock wallet" : connection ? "Disconnect"
    : others.length ? "Connect " + chains[chain].asset : "Connect wallet";
  connectButton.title = (connection?.local ? "Lock wallet on " : connection ? "Disconnect from " : "Connect to ") + networkName(chain);
  if (!connection && kind === "address" && netPanel.dataset.state === "idle") detail.textContent = balanceHelp();
}

function clearReading() {
  summaryRequest?.abort();
  summary = new Map();
  watchOnly = false;
  setBalances(summary, "");
  clearTimeout(poll);
  clearTimeout(refresh);
  transferCheck?.abort();
  tokenRequest?.abort();
  tokenRequest = undefined;
  providerLabel.textContent = "";
  netPanel.dataset.state = "idle";
  find("#token-panel").hidden = true;
  tokenValue.textContent = "";
  find("#token-label").textContent = "USDC balance";
  tokenCheck.disabled = false;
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
  find("#balance-label").textContent = "Wallet balance";
  detail.textContent = kind === "address" ? balanceHelp() : "Confirmation details will appear here.";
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
    intro = "Swap test ETH and USDC on Ethereum Sepolia. Pool rates can differ from real market prices.";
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
    intro = "Market prices and 24-hour changes are live. Test tokens have no cash value.";
  }
  const overview = action === "lookup" && kind === "address";
  find("#testnets").dataset.view = overview ? "wallet" : kind === "tx" ? "transaction" : action;
  find("#lookup-title").hidden = action !== "lookup";
  find("#net-help").hidden = action !== "lookup";
  find("#wallet-heading").textContent = title;
  find("#wallet-intro").textContent = intro;
  // Keep the same links and router listeners when switching transfer screens.
  const actions = find("#wallet-actions");
  const bar = find("#transfer-actions");
  const transfer = action === "send" || action === "receive";
  bar.hidden = !transfer;
  if (transfer) bar.append(actions);
  else find("#net-receipt").before(actions);
  actions.hidden = !transfer && !overview;
  find("#token-link").hidden = !overview;
  for (const link of actions.querySelectorAll<HTMLAnchorElement>("a")) {
    if (transfer && link.hash === "#" + action) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  find("#balances").hidden = !overview;
  find("#lookup-link").hidden = !overview;
  find("#wallet-return").hidden = action === "swap" || overview;
  find(".network-label").hidden = find(".networks").hidden = action === "swap";
}

function connectionLabel() {
  const overview = kind === "address" && action === "lookup";
  paste.hidden = !!connection || kind === "tx";
  connectButton.hidden = !connection && (kind === "tx" || find("#testnets").hidden);
  connectButton.classList.toggle("connected", !!connection);
  find("#connect-prompt").hidden = !!connection || action === "lookup" || action === "swap";
  find("#lookup-title h2").textContent = kind === "tx" ? "Transaction details" : connection ? "Connected wallet" : "Address lookup";
  if (overview && netPanel.dataset.state === "idle") {
    detail.textContent = balanceHelp();
    providerLabel.textContent = connection ? "Connected" : "";
  }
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
  networkLabels();
}

function reset(keepWallet = false, preserveFeed = false) {
  resuming?.abort();
  resuming = undefined;
  const sending = action === "send";
  const receiving = action === "receive";
  clearReading();
  if (preserveFeed) pauseActivity();
  else clearActivity();
  tracking = null;
  if (!keepWallet) {
    recheck?.abort();
    if (connection) forgetWallet(connection);
    connection = null;
  }
  const balance = kind === "address";
  const owner = balance ? connection?.address : undefined;
  input.value = owner ?? "";
  input.readOnly = !!owner;
  example.hidden = !!owner;
  const net = chains[chain];
  describeView();
  find("#net-form").hidden = find("#net-lookup").hidden = action !== "lookup";
  find("#net-extension").hidden = !!connection || receiving;
  resetSend(sending, connection, track, chain);
  resetSwap(action === "swap", connection);
  const field = balance ? "Public address" : chain === "devnet" ? "Transaction signature" : "Transaction ID";
  for (const button of networkButtons) button.setAttribute("aria-pressed", String(button.dataset.chain === chain));
  find("#net-label").textContent = balance && connection ? "Connected address" : field;
  find("#net-output").replaceChildren(icon(net.asset, "coin"), balance ? networkName(chain) : net.label + " transaction");
  input.placeholder = balance ? { bnb: "0x… BNB address", sepolia: "0x… Ethereum address", devnet: "Solana public key", signet: "tb1…, m…, n… or 2…" }[chain]
    : { bnb: "0x followed by 64 hex digits", sepolia: "0x followed by 64 hex digits", devnet: "Base58 signature", signet: "64 hex digits" }[chain];
  const sources = [...new Set([net.service, providers[chain]])].join(" and ");
  find("#net-help").textContent = !balance ? "Refresh to check for new confirmations."
    : connection ? "Balances and activity refresh every minute on Wallet."
    : "Balance and activity checks share the address with " + sources + "." + backupNotice(chain);
  find("#net-wallet").hidden = !balance;
  connectionLabel();
  connectButton.disabled = false;
  find("#net-extension").textContent = chain === "signet" && sending
    ? "Use a local Kodofi test wallet to send BTC on Signet."
    : "Choose " + (chain === "sepolia" || chain === "bnb" ? "MetaMask, WalletConnect" : chain === "devnet" ? "Phantom, Solflare, WalletConnect" : net.wallet)
      + " or create a Kodofi test wallet.";
  const identifier = chain === "devnet" ? "transaction signature" : "transaction ID";
  find("#net-privacy").textContent = action === "swap"
    ? "PublicNode checks Sepolia pools and receives your address at review. Market data providers receive only asset symbols. Test tokens have no cash value."
    : sending
    ? chain === "signet" ? "Kodofi verifies confirmed outputs with Blockstream and submits approved Signet transfers there. UniSat supports lookups and receiving only."
      : chain === "devnet"
      ? "Kodofi checks both addresses and the fee with Solana Devnet. After approval, Kodofi submits the signed transfer to Devnet."
      : chain === "bnb" ? "Use BNB Smart Chain Testnet (chain 97) only. BNB Chain checks network fees for local and WalletConnect transfers."
      : "Kodofi uses PublicNode for public lookups and for local and WalletConnect fee checks. Your paired wallet approves and submits WalletConnect transfers."
    : "Checking sends the " + identifier + " to " + net.service + "." + backupNotice(chain) + " Kodofi clears the lookup when you leave.";
  find(".privacy").hidden = balance && action === "lookup";
  resetReceive(receiving, chain, connection, transaction => openRecord({ network: chain, transaction }));
  const saved = inactive.get(chain);
  if (saved && balance && !connection && !find("#testnets").hidden) {
    void resumeNetwork(saved);
    return;
  }
  const lookupAddress = owner ?? (preserveFeed ? activityAddress() : undefined);
  if (balance && action === "lookup" && !find("#testnets").hidden && lookupAddress) {
    input.value = lookupAddress;
    void run(false, preserveFeed);
  } else if (balance && action === "lookup" && !find("#testnets").hidden && inactive.size) {
    startSummary(false);
    scheduleRefresh();
  }
}

function renderSummary() {
  const names = [...summary.keys()].map(id => chains[id].name).sort().join(", ");
  const scope = watchOnly ? providerLabel.textContent + " · " : "Connected · ";
  setBalances(summary, scope + names);
}

async function validSession(network: Chain, session: Connection, signal: AbortSignal) {
  if (session.ethereum && (network === "sepolia" || network === "bnb")) {
    await checkEthereum(session.ethereum, session.address, signal, network);
    return true;
  }
  if (session.solana && network === "devnet") return session.solana.active();
  return await session.checkReadOnly?.() === true;
}

// The current network supplies its existing reads. Inactive wallets only
// contribute verified public balances, never addresses or signers in the UI.
function startSummary(includeSelected: boolean) {
  summaryRequest?.abort();
  summaryRequest = new AbortController();
  const job = summaryRequest;
  summary = new Map();
  watchOnly = includeSelected && !connection;
  if (includeSelected) summary.set(chain, {});
  if (!watchOnly) for (const [network, saved] of inactive) {
    if (network === chain) continue;
    const balances: Balances = {};
    summary.set(network, balances);
    const cancel = new AbortController();
    const signal = AbortSignal.any([job.signal, cancel.signal]);
    const current = () => !job.signal.aborted && inactive.get(network) === saved;
    const unavailable = (error?: unknown) => {
      if (!current()) return;
      if (error instanceof AccountChanged || error instanceof WrongNetwork) { removeInactive(saved); return; }
      balances.native = balances.usdc = null;
      renderSummary();
    };
    const timer = window.setTimeout(() => { cancel.abort(); unavailable(); }, 15_000);
    job.signal.addEventListener("abort", () => clearTimeout(timer), { once: true });
    void validSession(network, saved, signal).then(async valid => {
      if (!current() || signal.aborted) return;
      if (!valid) throw new AccountChanged();
      const [native, token] = await Promise.all([
        walletLookup(network, "address", saved.address, signal).then(data => data.result).catch(() => null),
        network === "sepolia" || network === "devnet" ? walletToken(network, saved.address, signal).then(data => data.result).catch(() => null) : null,
      ]);
      if (!current() || signal.aborted) return;
      balances.native = native?.kind === "address" ? native.units : null;
      balances.usdc = token;
      renderSummary();
    }).catch(unavailable).finally(() => clearTimeout(timer));
  }
  renderSummary();
}

function updateSelected(asset: keyof Balances, amount: bigint | null) {
  const balance = summary.get(chain);
  if (balance) {
    balance[asset] = amount;
    renderSummary();
  }
}

// Load independently so a slow token read never blocks ETH, SOL or activity.
async function loadTokenBalance(id: string, background = false) {
  if (chain !== "sepolia" && chain !== "devnet") return;
  const network = chain;
  tokenRequest?.abort();
  const pending = tokenRequest = new AbortController();
  find("#token-panel").hidden = false;
  tokenCheck.onclick = () => void loadTokenBalance(id);
  tokenCheck.disabled = true;
  if (!background) tokenValue.textContent = "Checking…";
  try {
    const { result: units, backup } = await walletToken(network, id, AbortSignal.any([pending.signal, AbortSignal.timeout(15_000)]));
    if (tokenRequest === pending) {
      find("#token-label").textContent = "USDC balance" + (backup ? " · " + backup : "");
      tokenValue.textContent = usdcText(units);
      updateSelected("usdc", units);
    }
  } catch {
    if (tokenRequest === pending) {
      find("#token-label").textContent = "USDC balance";
      tokenValue.textContent = "Unavailable";
      updateSelected("usdc", null);
    }
  } finally {
    if (tokenRequest === pending) {
      tokenCheck.disabled = false;
      tokenRequest = undefined;
    }
  }
}

function sourceFor(id: string) {
  if (connection) return "Connected";
  const sample = chains[chain].address;
  const example = (chain === "sepolia" || chain === "bnb") ? id.toLowerCase() === sample.toLowerCase() : id === sample;
  return example ? "Example address" : "Watch only";
}

function show(reading: Reading, id: string, keepPosition: boolean) {
  const net = chains[chain];
  value.className = "";
  if (reading.kind === "address") {
    updateSelected("native", reading.units);
    netPanel.dataset.state = "loaded";
    find("#balance-label").textContent = connection ? "Wallet balance" : "Address balance";
    providerLabel.textContent = sourceFor(id);
    value.textContent = balanceText(reading.units, net.decimals) + " " + net.asset;
    if (value.textContent.length > 16) value.className = "long-balance";
    const base = { bnb: "wei", sepolia: "wei", devnet: "lamports", signet: "sats" }[chain];
    detail.textContent = reading.units.toLocaleString("en-US") + " " + base + " · " + reading.basis;
  } else {
    netPanel.dataset.state = "loaded";
    providerLabel.textContent = net.service;
    value.textContent = reading.status;
    const { confirmations } = reading;
    detail.textContent = reading.detail + (confirmations === undefined ? "" :
      " · " + confirmations.toLocaleString("en-US") + (confirmations === 1 ? " confirmation" : " confirmations"));
    if (restoredSubmission(chain, id)) {
      detail.textContent += " · Restored ID. Verify the recipient and amounts. The original review cleared on reload.";
    }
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
  if (!keepPosition && !connection && !tracking && matchMedia("(max-width: 790px)").matches) {
    netPanel.scrollIntoView({ block: "nearest" });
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

function scheduleRefresh() {
  clearTimeout(refresh);
  if ((!connection && !inactive.size) || watchOnly || action !== "lookup" || kind !== "address" || find("#testnets").hidden || document.hidden) return;
  refresh = window.setTimeout(() => {
    if (document.hidden || submit.disabled || watchOnly) return;
    if (connection) void run(true);
    else if (!input.value && !resuming) { startSummary(false); scheduleRefresh(); }
  }, 60_000);
}

async function run(background = false, keepPosition = false) {
  if (!background) clearReading();
  let id: string;
  try {
    const target = kind === "address" && connection ? connection.address : input.value;
    id = publicId(chain, kind, target);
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
  if (kind === "address") {
    providerLabel.textContent = sourceFor(id);
    startSummary(true);
    void loadTokenBalance(id, background);
    void loadActivity(chain, id, providerLabel.textContent);
  }
  if (!background) {
    netPanel.dataset.state = "loading";
    value.textContent = "Checking " + chains[chain].label + "…";
    detail.textContent = "Reading public network data.";
    timestamp.textContent = "";
  }
  if (tracking) {
    reference.textContent = id;
    copy.hidden = false;
    link.href = explorerLink(chain, kind, id);
    link.hidden = false;
    announce("Checking transaction status. Keep the ID and check your wallet before retrying.");
  }
  let again = false;
  try {
    const { result, backup } = await walletLookup(chain, kind, id, pending.signal);
    if (revision !== version) return;
    show(result, id, background || keepPosition);
    if (backup) providerLabel.textContent = kind === "tx" ? backup : sourceFor(id) + " · " + backup;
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
    netPanel.dataset.state = "error";
    if (kind === "address") updateSelected("native", null);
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
      if (kind === "address") scheduleRefresh();
      const seconds = chain === "devnet" ? 5 : 15;
      if (tracking && again && tracking.attempts++ < 24) {
        announce(tracking.uncertain ? "Submission unconfirmed. Save the " + (chain === "devnet" ? "signature" : "transaction ID") + " and check its status before retrying."
          : "Tracking every " + seconds + " seconds. Save the transaction ID to resume later.");
        poll = window.setTimeout(() => void run(true), seconds * 1000);
      } else if (tracking && again) {
        announce("Automatic checks paused. Use Refresh or check your wallet. Keep the transaction ID.");
      } else if (tracking) {
        announce();
      }
    }
  }
}

switchAccount.onclick = () => {
  reset();
  connectButton.click();
};
function removeInactive(session: Connection) {
  for (const [network, saved] of inactive) {
    if (saved !== session) continue;
    inactive.delete(network);
    if (summary.delete(network)) renderSummary();
    forgetWallet(saved);
    if (network === chain && resuming) reset();
    else networkLabels();
    return true;
  }
  return false;
}

function pairingEnded(session: Connection) {
  if (removeInactive(session) || connection !== session) return;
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
  allowRestore = false;
  if (connection) {
    rememberDisconnect(true);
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
  if (transferCheck) reset();
  if (watchOnly || !inactive.size) {
    clearReading();
    clearActivity();
    if (inactive.size && action === "lookup" && kind === "address") {
      input.value = "";
      startSummary(false);
      scheduleRefresh();
    }
  }
  const version = revision;
  let current: Connection | undefined;
  chooseWallet(chain, () => {
    if (!current || removeInactive(current) || connection !== current) return;
    reset();
    announce(current.local ? "Wallet locked after 5 minutes of inactivity." : "Wallet or network changed. Reconnect to check this account.");
  }, session => {
    if (revision !== version) {
      forgetWallet(session);
      return;
    }
    current = connection = session;
    rememberDisconnect(!session.ethereum || !!session.local || !!session.paired);
    if (action === "lookup" || action === "receive") {
      reset(true);
      return;
    }
    find("#net-extension").hidden = true;
    input.value = session.address;
    input.readOnly = true;
    example.hidden = true;
    connectionLabel();
    if (action === "swap") attachSwap(session);
    else attachSigner(session);
  }, pairingEnded);
};

function switchNetwork(next: Chain) {
  recheck?.abort();
  if (connection?.local) connection.release();
  else if (connection) inactive.set(chain, connection);
  connection = null;
  chain = next;
}

async function resumeNetwork(session: Connection) {
  const network = chain;
  const job = resuming = new AbortController();
  const { signal } = job;
  connectButton.disabled = true;
  find("#connect-prompt").hidden = true;
  const task = find(".testnet-panels");
  task.inert = true;
  signal.addEventListener("abort", () => { task.inert = false; }, { once: true });
  networkLabels();
  const finish = (valid: boolean) => {
    if (signal.aborted || inactive.get(network) !== session || network !== chain) return;
    inactive.delete(network);
    if (valid) connection = session;
    else forgetWallet(session);
    reset(true);
    if (!valid) announce("Could not verify the previous account on " + networkName(network) + ". Connect again.");
  };
  const timeout = window.setTimeout(() => finish(false), 8000);
  signal.addEventListener("abort", () => clearTimeout(timeout), { once: true });
  try {
    finish(await validSession(network, session, signal));
  } catch { finish(false); }
}

for (const button of networkButtons) button.onclick = () => {
  if (button.dataset.chain === chain) return;
  switchNetwork(button.dataset.chain as Chain);
  reset(true);
};
find("#connect-here").onclick = () => connectButton.click();

// Read only on a tap. Accept public addresses and leave lookup to a separate
// action. Transaction IDs can look like keys, so they use manual input.
paste.onclick = async () => {
  if (kind !== "address" || connection) return;
  const version = revision;
  const original = input.value;
  let text: string;
  try {
    text = await navigator.clipboard.readText();
  } catch {
    if (version === revision) {
      input.focus();
      announce("Clipboard unavailable. Paste directly into the field.");
    }
    return;
  }
  if (version !== revision || input.readOnly || input.value !== original) return;
  try {
    input.value = publicId(chain, kind, text.trim());
    input.dispatchEvent(new Event("input"));
  } catch {
    announce("Clipboard content doesn’t match this network and field.");
  }
  input.focus();
};
input.oninput = () => {
  clearActivity();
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

// A browser may still have permission after a reload. On a Receive click
// check the extension without opening a prompt, switching chains or signing.
export async function restoreReceive() {
  if (!allowRestore || action !== "receive" || connection || resuming) return;
  const check = new AbortController();
  let restored: Connection | undefined;
  const attempt = authorizedMetaMask(chain, () => {
    if (!restored || removeInactive(restored) || connection !== restored) return;
    reset();
    announce("Account or network changed. Select your wallet again.");
  }, check.signal);
  if (!attempt) return;
  transferCheck = check;
  const prompt = find("#connect-prompt");
  const waiting = find("#receive-empty strong");
  const heading = waiting.textContent;
  prompt.hidden = true;
  waiting.textContent = "Checking MetaMask…";
  find("#receive-intro").textContent = "Checking for an authorized account on " + networkName(chain) + ".";
  const cancel = () => {
    waiting.textContent = heading;
    if (transferCheck === check) transferCheck = undefined;
  };
  const timeout = window.setTimeout(() => {
    check.abort();
    reset();
    announce("MetaMask did not respond. Unlock it and select Connect wallet.");
  }, 5000);
  check.signal.addEventListener("abort", () => { clearTimeout(timeout); cancel(); }, { once: true });
  try {
    restored = await attempt;
  } catch (reason) {
    if (!check.signal.aborted) {
      reset();
      if (reason instanceof WrongNetwork) announce("Select " + networkName(chain) + " in MetaMask, then connect.");
    }
    return;
  }
  if (check.signal.aborted) { restored.release(); return; }
  clearTimeout(timeout);
  cancel();
  allowRestore = false;
  connection = restored;
  reset(true);
}

export function walletAsset() {
  return chains[chain].asset;
}

export function pauseWallet() {
  action = "lookup";
  kind = "address";
  reset(!connection?.local);
}

function leaveTestnets() {
  for (const saved of inactive.values()) forgetWallet(saved);
  inactive.clear();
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
document.addEventListener("visibilitychange", () => {
  verifyOnReturn();
  scheduleRefresh();
});
window.addEventListener("pagehide", leaveTestnets);
export function setupWalletViews(open: typeof openRecord) {
  openRecord = open;
  setupAccounts((network, transaction) => open({ network, transaction, fromActivity: true }));
  setupUpdates((network, transaction, track) => open({ network, transaction,
    ...(track ? { tracking: { attempts: 0, uncertain: true } } : {}) }));
}

export function showWalletView(view: WalletView, request?: RecordRequest) {
  const next = view === "#swap" ? "swap" : view === "#send" ? "send" : view === "#receive" ? "receive" : "lookup";
  const nextKind = view === "#transaction" ? "tx" : "address";
  const network = view === "#swap" ? "sepolia" : request?.network ?? chain;
  const changingNetwork = network !== chain;
  if (changingNetwork) switchNetwork(network);
  const keepWallet = !(connection?.local && nextKind === "tx");
  const preserveFeed = !changingNetwork && keepWallet && (request?.fromActivity || kind === "tx" && view === "#wallet" && !!activityAddress());
  action = next;
  kind = nextKind;
  reset(keepWallet, preserveFeed);
  if (view === "#transaction" && request?.transaction) {
    tracking = request.tracking ?? null;
    input.value = request.transaction;
    void run();
  }
}
