import { estimate, ethText, TransferError, UncertainSubmission, type Quote, type Transfer } from "./sepolia.ts";
import { explorerLink, type SepoliaReceipt, type DevnetReceipt } from "./testnets.ts";
import { quantityText } from "./portfolio.ts";
import { downloadText, element, find } from "./ui.ts";
import type { Connection } from "./wallets.ts";
import { estimateSol, type SolQuote } from "./devnet.ts";
import { router } from "./swap-receipt.ts";
import { usdc, usdcText } from "./usdc.ts";
import { chains, networkName, type Chain } from "./testnets.ts";
import { estimateBtc, type BtcQuote } from "./signet.ts";
import { openContacts } from "./contacts-ui.ts";
import { readContacts } from "./contacts.ts";
import { recipientStatus, transferWarnings } from "./safety.ts";
import { pendingUpdate } from "./updates.ts";

const form = find<HTMLFormElement>("#sepolia-form");
const asset = find<HTMLSelectElement>("#send-asset");
const contacts = find<HTMLButtonElement>("#contacts-open");
const btcText = (sats: bigint) => quantityText(sats, 8) + " BTC";
const recipient = find<HTMLInputElement>("#sepolia-to");
const amount = find<HTMLInputElement>("#sepolia-amount");
const estimateButton = find<HTMLButtonElement>("#sepolia-estimate");
const edit = find<HTMLButtonElement>("#sepolia-edit");
const approve = find<HTMLButtonElement>("#sepolia-approve");
const checks = find("#review-checks");
const accepted = find<HTMLInputElement>("#risk-accept");
let needsConfirmation = false;
accepted.onchange = () => { if (quote && needsConfirmation) approve.disabled = !accepted.checked; };
const approval = find("#local-approval");
const password = find<HTMLInputElement>("#local-authorize");
const value = find("#sepolia-value");
const guide = find("#sepolia-guide");
const facts = find("#sepolia-facts");
const review = find("#sepolia-review");
const receiptFacts = find("#net-facts");
const save = find<HTMLButtonElement>("#net-receipt");

function rows(list: HTMLElement, entries: string[][]) {
  list.hidden = !entries.length;
  list.replaceChildren(...entries.map(([key, text]) => {
    const row = element("div");
    row.append(element("dt", "", key), element("dd", "", text));
    return row;
  }));
}

const bnbText = (amount: bigint) => quantityText(amount, 18) + " BNB";
const solText = (amount: bigint) => quantityText(amount, 9) + " SOL";

export function showReceipt(receipt?: SepoliaReceipt | DevnetReceipt, expected?: Transfer) {
  save.hidden = true;
  save.onclick = null;
  rows(receiptFacts, []);
  if (!receipt) return;
  if ("signature" in receipt) {
    const { transfer, signature, slot, fee, finalized, failed } = receipt;
    if (expected && (expected.from !== transfer?.from || expected.to !== transfer.to || expected.value !== transfer.value || expected.token !== transfer.token)) {
      rows(receiptFacts, [["Warning", "Could not match this transfer to the review. Check Solana Explorer."]]);
      return "mismatch";
    }
    const details = [
      ...(transfer ? [["From", transfer.from], ["To", transfer.to],
        [failed ? "Attempted value" : "Transfer amount", transfer.token ? usdcText(transfer.value) : solText(transfer.value)]] : []),
      ["Actual fee", solText(fee)], ["Commitment", finalized ? "Finalized" : "Confirmed"],
    ];
    rows(receiptFacts, details);
    save.hidden = false;
    save.onclick = () => downloadText("Kodofi-Devnet-" + signature.slice(0, 12) + ".txt", [
      "KODOFI   /   SOLANA DEVNET   /   TESTNET RECEIPT", "Test " + (transfer?.token ? "USDC" : "SOL") + " only. No mainnet payment.",
      "Execution  " + (failed ? "Failed" : "Successful"), "Signature  " + signature, "Slot  " + slot,
      ...details.map(pair => pair.join("  ")), "Actual fee in lamports  " + fee, explorerLink("devnet", "tx", signature), "",
    ].join("\n"));
    return;
  }
  const { from, hash, failed, gas, fee, height, confirmations, blockHash, token, usdcApproved, reverseSwap } = receipt;
  const nativeText = receipt.bnb ? bnbText : ethText;
  const network = receipt.bnb ? "bnb" : "sepolia";
  const to = token?.to ?? receipt.to;
  const value = token?.value ?? receipt.value;
  if (expected && (!!expected.token !== !!token || expected.from.toLowerCase() !== from.toLowerCase() ||
    expected.to.toLowerCase() !== to?.toLowerCase() || expected.value !== value)) {
    rows(receiptFacts, [["Warning", "The network record differs from the review. Check the transaction in your wallet."]]);
    return "mismatch";
  }
  const details = [
    ["From", from], ["To", to ?? "Contract creation"],
    ...(usdcApproved !== undefined ? [
      ["USDC allowance set", usdcText(usdcApproved)], ["Uniswap router", router],
      ["Effect", "Permission only. No USDC was exchanged for ETH."],
    ] : reverseSwap ? [
      ["USDC paid", usdcText(reverseSwap.usdcPaid)], ["ETH received before gas", ethText(reverseSwap.ethReceived)],
    ] : [[failed ? "Attempted value" : "Transaction value", token ? usdcText(value) : nativeText(value)]]),
    ...(receipt.usdcReceived ? [["Received by sender", usdcText(receipt.usdcReceived)]] : []),
    ["Gas used", gas.toLocaleString("en-US")], ["Actual fee", nativeText(fee)],
  ];
  rows(receiptFacts, details);
  save.hidden = false;
  save.onclick = () => {
    const lines = [
      receipt.bnb ? "KODOFI   /   BNB SMART CHAIN TESTNET   /   RECEIPT" : "KODOFI   /   ETHEREUM SEPOLIA   /   TESTNET RECEIPT",
      "Test " + (token ? "USDC" : receipt.usdcReceived || reverseSwap || usdcApproved !== undefined ? "ETH and USDC" : chains[network].asset) + " only. No mainnet payment.",
      "Execution  " + (failed ? "Failed. Value reverted. Gas charged." : "Successful"),
      "Transaction  " + hash, "Block  " + height, "Block hash  " + blockHash,
      "Confirmations at lookup  " + confirmations, ...details.map(pair => pair.join("  ")),
      "Actual fee in wei  " + fee, explorerLink(network, "tx", hash), "",
    ];
    downloadText("Kodofi-" + (receipt.bnb ? "BNB" : "Sepolia") + "-" + hash.slice(2, 12) + ".txt", lines.join("\n"));
  };
}

let cycle = new AbortController();
let connected: Connection | null = null;
let quote: Quote | SolQuote | BtcQuote | undefined;
let chain: Chain = "sepolia";
let solana = false;
let requesting = false;
let timer: number | undefined;
let submitted: (hash: string, transfer: Transfer, uncertain: boolean) => void;

function compose(message?: string) {
  clearTimeout(timer);
  cycle.abort();
  cycle = new AbortController();
  quote = undefined;
  needsConfirmation = accepted.checked = false;
  checks.hidden = true;
  find("#recipient-status").textContent = "";
  find("#review-warnings").replaceChildren();
  approval.hidden = true;
  password.value = "";
  asset.disabled = contacts.disabled = false;
  const net = chains[chain];
  const symbol = asset.value === "usdc" ? "USDC" : net.asset;
  const bitcoin = chain === "signet";
  find("#sepolia-form label[for=sepolia-amount]").textContent = "Amount in " + net.label + " " + symbol;
  find("#sepolia-warning").textContent = connected?.local
    ? "Check the full recipient address. Signing sends a public testnet transaction from this browser."
    : bitcoin ? "Signet shares address formats with other test networks. Verify the network before sending."
    : solana ? "Use a test account. After you approve, Kodofi verifies and submits your signed transfer to Devnet."
    : "Use a test account. Your wallet will ask you to approve a public " + net.label + " transaction.";
  approve.textContent = connected?.local ? "Sign & send test " + symbol
    : connected?.walletName ? "Continue to " + connected.walletName : "Continue to wallet";
  const ready = bitcoin ? !!connected?.bitcoin : solana ? !!connected?.solana : !!connected?.ethereum;
  recipient.readOnly = amount.readOnly = false;
  estimateButton.hidden = !ready;
  estimateButton.disabled = requesting;
  edit.hidden = approve.hidden = true;
  rows(facts, []);
  value.textContent = "Send test " + symbol;
  guide.textContent = message ?? (ready
    ? "Review the recipient, fee and total before signing."
    : bitcoin ? "Use a Kodofi test wallet to sign on Signet. UniSat supports receiving and lookups only."
    : solana && connected ? "This wallet is read only. Reconnect with a wallet that supports signing on Solana Devnet."
    : solana ? "Connect a Kodofi test wallet or a Solana Devnet wallet to estimate fees."
    : "Connect a Kodofi test wallet or compatible wallet on " + net.label + " to estimate gas.");
}

asset.onchange = () => {
  amount.value = "";
  compose();
};
contacts.onclick = () => {
  if (contacts.disabled || form.hidden) return;
  const current = cycle.signal;
  openContacts(chain, recipient.value, current, address => {
    recipient.value = address;
    amount.focus();
  });
};

export function resetSend(visible: boolean, session: Connection | null, track: typeof submitted, network: Chain) {
  chain = network;
  solana = chain === "devnet";
  const net = chains[chain];
  asset.value = "native";
  find("#native-asset").textContent = net.asset;
  find("#send-asset-wrap").hidden = chain === "signet" || chain === "bnb";
  connected = visible ? session : null;
  submitted = track;
  form.hidden = review.hidden = !visible;
  recipient.placeholder = solana ? "Solana public address" : chain === "signet" ? "tb1…, m…, n… or 2…" : "0x…";
  find("#sepolia-review .test-chip").textContent = networkName(chain);
  estimateButton.textContent = chain === "sepolia" || chain === "bnb" ? "Estimate gas & review" : "Estimate fee & review";
  find("#sepolia-account").hidden = !connected;
  find("#sepolia-from").textContent = connected?.address ?? "";
  recipient.value = amount.value = "";
  compose(requesting ? "Resolve the outstanding request in your wallet before continuing." : undefined);
}

export function attachSigner(session: Connection) {
  connected = session;
  find("#sepolia-account").hidden = false;
  find("#sepolia-from").textContent = session.address;
  compose();
  recipient.focus();
}

function message(reason: unknown) {
  return reason instanceof TransferError ? reason.message : "Unable to verify the transfer. Check your wallet and network, then try again.";
}

function focusReview() {
  review.scrollIntoView({ block: "nearest" });
}

edit.onclick = () => {
  compose();
  recipient.focus();
};

form.onsubmit = async event => {
  event.preventDefault();
  if (!connected || form.hidden || estimateButton.disabled || estimateButton.hidden || requesting) return;
  const { signal } = cycle;
  recipient.readOnly = amount.readOnly = true;
  asset.disabled = contacts.disabled = true;
  const token = asset.value === "usdc";
  estimateButton.disabled = true;
  edit.hidden = false;
  value.textContent = "Estimating fee…";
  guide.textContent = chain === "signet" ? "Verifying confirmed Signet outputs and change."
    : solana ? "Checking Devnet accounts, rent and network fees." : "Checking your " + chains[chain].label + " account, gas and fee limits.";
  timer = window.setTimeout(() => compose("Estimation timed out. Check your wallet and try again."), 30000);
  try {
    const result = chain === "signet"
      ? await estimateBtc(connected.bitcoin!, connected.address, recipient.value, amount.value, signal)
      : solana ? await estimateSol(connected.solana!, connected.address, recipient.value, amount.value, signal, fetch, token)
      : await estimate(connected.ethereum!, connected.address, recipient.value, amount.value, signal, token, chain === "bnb" ? "bnb" : "sepolia");
    if (signal.aborted) return;
    quote = result;
    const { transfer, available, total, expires } = result;
    let saved: ReturnType<typeof readContacts> = [];
    try { saved = readContacts(chain, localStorage.getItem("kodofi-recipients-" + chain)); } catch { /* Remain unverified. */ }
    const status = recipientStatus(chain, transfer.to, transfer.from, saved);
    const warnings = transferWarnings("fee" in result ? result.fee : result.maxFee, transfer.value, token,
      total, available, status.similar, "contract" in result && result.contract);
    checks.hidden = false;
    find("#review-simulation").textContent = chain === "signet" ? "Inputs, outputs and change checked locally"
      : chains[chain].label + " simulation passed";
    find("#recipient-status").textContent = (status.saved ? "Saved as " + status.saved : "Unsaved recipient") +
      " · Verify the full address independently. These checks cannot identify every scam.";
    find("#review-warnings").replaceChildren(...warnings.map(w => element("li", "", w)));
    needsConfirmation = warnings.length > 0;
    find("#risk-confirm").hidden = !needsConfirmation;
    const format = chain === "signet" ? btcText : solana ? solText : chain === "bnb" ? bnbText : ethText;
    value.textContent = token ? usdcText(transfer.value) : format(transfer.value);
    approval.hidden = !connected.local;
    guide.textContent = connected.local
      ? "Verify the details before signing here. This review expires in " + (solana ? "60" : "90") + " seconds."
      : solana
      ? "Check the Devnet recipient and amount in your wallet. This review expires in 60 seconds or when the blockhash expires."
      : "Check the network, recipient and final fee in your wallet. This estimate expires in 90 seconds.";
    rows(facts, [
      ["From", transfer.from], ["Recipient", transfer.to], ["Balance", format(available)],
      ...("tokenBalance" in result && result.tokenBalance !== undefined ? [
        ["Token balance", usdcText(result.tokenBalance)], [solana ? "Mint" : "Contract", solana ? usdc.devnet : usdc.sepolia],
      ] : []),
      ...("change" in result ? [
        ["Confirmed inputs", String(result.inputCount)], ["Change to sender", btcText(result.change)],
        ["Network fee", result.fee + " sats"], ["Total", btcText(total)],
      ] : "fee" in result ? [
        ["Network fee", solText(result.fee)], ...(result.rent ? [["Recipient account rent", solText(result.rent)]] : []),
        [token ? "SOL cost" : "Total", solText(total)],
        ["Valid through block", result.lastValidBlockHeight.toLocaleString("en-US")],
      ] : [
        ["Gas limit", result.gas.toLocaleString("en-US")], ["Estimated fee", format(result.estimatedFee)],
        ["Maximum fee", format(result.maxFee)], ...(token ? [] : [["Maximum total", format(total)]]),
      ]),
    ]);
    clearTimeout(timer);
    timer = window.setTimeout(() => compose("Estimate expired. Check the fees again."), expires - Date.now());
    estimateButton.hidden = true;
    approve.hidden = false;
    approve.disabled = needsConfirmation;
  } catch (reason) {
    if (signal.aborted) return;
    compose(message(reason));
  }
  focusReview();
};

document.addEventListener("visibilitychange", () => {
  if (document.hidden) password.value = "";
  else if (quote && Date.now() >= quote.expires) compose("Estimate expired. Check the fees again.");
});

approve.onclick = async () => {
  if (requesting || !quote || approve.hidden || approve.disabled || (needsConfirmation && !accepted.checked)) return;
  const { signal } = cycle;
  const current = quote;
  if (Date.now() >= current.expires) return compose("Estimate expired. Check the fees again.");
  const local = connected?.local;
  const secret = password.value;
  if (local && !secret) {
    guide.textContent = "Enter your Kodofi password to sign this transfer.";
    password.focus();
    return;
  }
  password.value = "";
  approval.hidden = true;
  quote = undefined;
  clearTimeout(timer);
  requesting = true;
  const record = pendingUpdate(chain, current.transfer);
  function complete(id: string, uncertain: boolean) {
    record(id, uncertain);
    if (!signal.aborted) submitted(id, current.transfer, uncertain);
  }
  approve.disabled = true;
  edit.hidden = true;
  guide.textContent = local ? "Checking the transfer and signing locally. Keep this page open."
    : connected?.paired ? "Open your paired wallet to review the " + chains[chain].label + " request. Return here after approval. Leaving cannot cancel a prompt."
    : "Check the request in your wallet. Leaving this view cannot cancel a wallet prompt.";
  try {
    const result = local ? await local.approve(secret, signal, current.expires, async () => current.submit())
      : await current.submit();
    if (typeof result === "string") complete(result, false);
    else complete(result.id, result.uncertain);
  } catch (reason) {
    if (local && reason instanceof UncertainSubmission && reason.hash) {
      complete(reason.hash, true);
      return;
    }
    if (signal.aborted) return;
    requesting = false;
    compose(message(reason));
    if (reason instanceof UncertainSubmission) {
      estimateButton.hidden = true;
      edit.hidden = false;
      value.textContent = "Check your wallet";
    }
    focusReview();
  } finally {
    if (requesting && signal.aborted && !form.hidden) {
      compose("Check the previous request in your wallet before starting another transfer.");
    }
    requesting = false;
    estimateButton.disabled = false;
  }
};
