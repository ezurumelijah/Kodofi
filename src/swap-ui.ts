import { assetFor } from "./payments.ts";
import { quantityText } from "./portfolio.ts";
import { ethText, TransferError, UncertainSubmission } from "./sepolia.ts";
import { quoteSwap, reviewSwap, router, swapStatus, type SwapQuote, type SwapReview } from "./swap.ts";
import { walletPrices, type SpotAsset, type Spot } from "./spot.ts";
import { compareOutput, poolImpact } from "./swap-prices.ts";
import { explorerLink } from "./testnets.ts";
import { element, find, icon } from "./ui.ts";
import { pendingUpdate, refreshUpdate } from "./updates.ts";
import { usdcText } from "./usdc.ts";
import type { Connection } from "./wallets.ts";

const form = find<HTMLFormElement>("#swap-form");
const amount = find<HTMLInputElement>("#swap-amount");
const flip = find<HTMLButtonElement>("#swap-reverse");
const example = find<HTMLButtonElement>("#swap-example");
const refreshButton = find<HTMLButtonElement>("#swap-quote");
const hint = find("#swap-hint");
const panel = find("#swap-panel");
const title = find("#swap-title");
const status = find("#swap-status");
const output = find("#swap-out-amount");
const facts = find("#swap-facts");
const verify = find("#swap-verify");
const comparison = find("#swap-comparison");
const risk = find("#swap-risk");
const riskAccepted = find<HTMLInputElement>("#swap-risk-accept");
const accepted = find<HTMLInputElement>("#swap-accept");
const password = find<HTMLInputElement>("#swap-password");
const next = find<HTMLButtonElement>("#swap-proceed");
const explorer = find<HTMLAnchorElement>("#swap-explorer");
const walletLink = find("#swap-wallet");
let input: SwapQuote["input"] = "ETH";
let connected: Connection | null = null;
let cycle = new AbortController();
let timer: number | undefined;
let awaitingWallet = false;
let quote: SwapQuote | undefined;
let review: SwapReview | undefined;
let checkPrices: Promise<string> | undefined;
let referencePrices: { prices: Map<SpotAsset, Spot>; until: number } | undefined;

function display(value: bigint, symbol: string) {
  return quantityText(value, assetFor(symbol).decimals);
}

function rows(entries: string[][]) {
  facts.hidden = entries.length === 0;
  facts.replaceChildren(...entries.map(([key, text]) => {
    const row = element("div", text?.startsWith("0x") ? "address" : "");
    row.append(element("dt", "", key), element("dd", "", text));
    return row;
  }));
}

function buttons(locked: boolean) {
  amount.readOnly = flip.disabled = example.disabled = refreshButton.disabled = locked;
}

function action(label?: string, click?: () => void, besideEstimate = false) {
  // Keep review beside the estimate and confirmation below the full trade details.
  if (besideEstimate) form.append(next);
  else if (label) panel.insertBefore(next, explorer);
  next.hidden = !label;
  next.textContent = label ?? "";
  next.disabled = false;
  next.onclick = click ?? null;
}

function note(message: string, warning = false) {
  hint.textContent = message;
  hint.classList.toggle("warning", warning);
}

function begin(message = "Enter an amount to see a live estimate. You can check rates without connecting a wallet.") {
  cycle.abort();
  cycle = new AbortController();
  clearTimeout(timer);
  quote = review = undefined;
  comparison.hidden = risk.hidden = true;
  riskAccepted.checked = false;
  checkPrices = undefined;
  buttons(awaitingWallet);
  refreshButton.disabled = awaitingWallet || !amount.value.trim();
  note("");
  output.classList.remove("long-amount");
  output.removeAttribute("aria-busy");
  password.value = "";
  accepted.checked = false;
  verify.hidden = explorer.hidden = walletLink.hidden = true;
  explorer.removeAttribute("href");
  action();
  rows([]);
  output.textContent = "—";
  const target = input === "ETH" ? "USDC" : "ETH";
  find("#pair-art").replaceChildren(icon(input, "coin"), icon(target, "coin"));
  find("#swap-in").replaceChildren(icon(input, "coin"), input);
  find("#swap-out").replaceChildren(icon(target, "coin"), target);
  find("#swap-heading").textContent = "Swap quote";
  title.textContent = input + " → " + target;
  status.textContent = awaitingWallet ? "Finish the pending request in your wallet. Check notifications for the result." : message;
  return cycle.signal;
}

function showPanel() {
  if (matchMedia("(max-width: 790px)").matches) panel.scrollIntoView({ block: "nearest" });
}

const pct = (bps: bigint) => quantityText(bps, 2) + "%";

async function marketReference(q: SwapQuote, signal: AbortSignal) {
  if (referencePrices && referencePrices.until >= Date.now()) {
    const cached = compareOutput(q, referencePrices.prices);
    if (cached) return cached;
  }
  const prices = await walletPrices(signal);
  signal.throwIfAborted();
  const result = compareOutput(q, prices);
  if (result) referencePrices = { prices, until: Date.now() + 45_000 };
  return result;
}

async function comparePrices(q: SwapQuote, signal: AbortSignal) {
  comparison.hidden = false;
  const expected = find("#swap-reference");
  const effect = find("#swap-impact");
  const gap = find("#swap-difference");
  const source = find("#swap-source");
  expected.textContent = effect.textContent = "Checking…";
  gap.textContent = source.textContent = "";
  gap.classList.remove("warning");
  const timeout = AbortSignal.any([signal, AbortSignal.timeout(6500)]);
  const [market, impact] = await Promise.all([
    marketReference(q, timeout).catch(() => undefined),
    poolImpact(q, timeout).catch(() => undefined),
  ]);
  if (signal.aborted || quote !== q) return "";
  const warnings: string[] = [];
  if (market) {
    const { reference, deviation, time } = market;
    const places = q.output === "ETH" ? 8 : 4;
    const scale = 10n ** BigInt(assetFor(q.output).decimals - places);
    const rounded = (reference + scale / 2n) / scale;
    expected.textContent = (rounded ? "≈ " + quantityText(rounded, places) : "< " + quantityText(1n, places)) + " " + q.output;
    const distance = deviation < 0n ? -deviation : deviation;
    const message = distance === 0n ? "The Sepolia estimate is close to the market equivalent." :
      "The Sepolia estimate is " + pct(distance) + (deviation < 0n ? " below" : " above") + " the market equivalent.";
    gap.textContent = message;
    if (market.warning) warnings.push(message);
    source.textContent = market.source + " · " + new Date(time).toLocaleTimeString() + " · Reference only";
  } else {
    expected.textContent = "Unavailable";
    gap.textContent = "Market comparison unavailable. This quote uses test tokens only.";
    warnings.push("Market comparison unavailable.");
  }
  effect.textContent = impact === undefined ? "Unavailable" : impact === 0n ? "< 0.01%" : pct(impact);
  if (impact === undefined || impact >= 200n) {
    const message = impact === undefined ? "Pool price impact unavailable." : "High pool price impact of " + pct(impact) + ".";
    gap.textContent += " " + message;
    warnings.push(message);
  }
  gap.classList.toggle("warning", !!warnings.length);
  return warnings.join(" ");
}

function showQuote(q: SwapQuote) {
  output.textContent = display(q.expected, q.output);
  output.classList.toggle("long-amount", output.textContent.length > 13);
  title.textContent = output.textContent + " " + q.output;
  output.removeAttribute("aria-busy");
  note("Minimum received · " + display(q.minimum, q.output) + " " + q.output);
  rows([
    ["You pay", display(q.amount, q.input) + " " + q.input],
    ["Minimum received", display(q.minimum, q.output) + " " + q.output],
    ["Pool fee included", q.fee / 10000 + "%"],
    ["Sepolia block", q.height.toLocaleString("en-US")],
    ["Review by", new Date(q.expires).toLocaleTimeString()],
  ]);
  status.textContent = "Best output from " + q.pools + (q.pools === 1 ? " pool." : " pools.") +
    (connected ? " Check fees and permissions before signing." : " Connect a Sepolia wallet to review the trade.");
  if (connected) action("Review swap", () => void prepare(), true);
  else action("Connect wallet to review", () => find<HTMLButtonElement>("#net-connect").click(), true);
}

function problem(reason: unknown, fallback: string) {
  if (reason instanceof TransferError) return reason.message;
  return fallback;
}

function expire() {
  const message = "Quote expired. Refresh to see the latest estimate.";
  begin(message);
  note(message, true);
}

async function refresh(followUp?: "approve" | "swap") {
  if (awaitingWallet || refreshButton.disabled) return;
  const signal = begin();
  refreshButton.disabled = true;
  output.setAttribute("aria-busy", "true");
  output.textContent = "Quoting…";
  status.textContent = "Comparing Uniswap v3 pools on Sepolia…";
  try {
    const text = amount.value.trim().replace(/^\.(?=\d)/, "0.");
    const q = await quoteSwap(input, text, AbortSignal.any([signal, AbortSignal.timeout(18_000)]));
    if (signal.aborted) return;
    if (Date.now() >= q.expires) { expire(); return; }
    quote = q;
    checkPrices = comparePrices(q, signal);
    refreshButton.disabled = false;
    showQuote(q);
    timer = window.setTimeout(expire, q.expires - Date.now());
    if (followUp) await prepare(followUp);
  } catch (error) {
    if (signal.aborted) return;
    const message = error instanceof Error && error.name === "Error"
      ? error.message : "Could not load a Sepolia quote. Check your connection and refresh.";
    begin(message);
    note(message, true);
  }
}

async function prepare(followUp?: "approve" | "swap") {
  if (!connected?.ethereum || !quote || next.disabled || awaitingWallet) return;
  const { signal } = cycle;
  const q = quote;
  action();
  refreshButton.disabled = true;
  note("Checking your balance, fees and trade…");
  status.textContent = "Checking balances, permissions, gas and the transaction simulation…";
  try {
    const [result, warning] = await Promise.all([
      reviewSwap(connected.ethereum, connected.address, q, signal), checkPrices,
    ]);
    if (signal.aborted) return;
    if (Date.now() >= q.expires) { expire(); return; }
    if (followUp && result.step !== followUp) {
      throw new TransferError("The allowance does not match the last confirmation. Check your wallet before reviewing again.");
    }
    note("");
    review = result;
    const { step, tx, maxFee, deadline, granted } = result;
    const trade = step === "swap";
    const reset = step === "reset";
    const pay = display(q.amount, q.input) + " " + q.input;
    const minimum = display(q.minimum, q.output) + " " + q.output;
    find("#swap-heading").textContent = trade ? "Review swap" : reset ? "Reset permission" : "USDC approval";
    title.textContent = trade ? pay + " → " + display(q.expected, q.output) + " " + q.output :
      reset ? "Reset USDC allowance" : "Approve " + pay;
    status.textContent = trade ? (q.input === "USDC" ? "Your existing USDC approval covers this swap. " : "") +
      "Simulation passed. Verify the minimum received and network fee." :
      reset ? "First remove the old permission. Approving the new amount and swapping each require a separate confirmation." :
      "This allows Uniswap to spend " + pay + " until used or revoked. You must confirm a separate swap to receive ETH.";
    rows([
      ["Account", tx.from],
      ...(trade ? [["Minimum received", minimum], ["Pool fee included", q.fee / 10000 + "%"],
        ["Trade deadline", new Date(Number(deadline) * 1000).toLocaleTimeString()]] :
        [["Current allowance", usdcText(granted)], ["New allowance", reset ? "0 USDC" : pay], ["USDC contract", tx.to]]),
      ["Uniswap router", router], ["Maximum fee", ethText(maxFee)],
      ["Maximum ETH cost", ethText(BigInt(tx.value) + maxFee)], ["Review by", new Date(q.expires).toLocaleTimeString()],
    ]);
    risk.hidden = reset || !warning;
    riskAccepted.checked = false;
    find("#swap-risk-text").textContent = risk.hidden ? "" : warning + " I understand these test tokens have no cash value.";
    verify.hidden = false;
    find("#swap-local").hidden = !connected.local;
    find("#swap-agreement").textContent = trade ? "I checked the amounts, network and fee." :
      "I checked the spender, allowance and fee. This changes permission only.";
    refreshButton.disabled = false;
    action(trade ? (connected.local ? "Sign & swap" : "Continue to wallet") :
      reset ? "Reset allowance" : "Approve " + pay, confirm);
    next.disabled = true;
  } catch (error) {
    if (signal.aborted) return;
    if (Date.now() >= q.expires) { expire(); return; }
    refreshButton.disabled = false;
    showQuote(q);
    const message = problem(error, "Could not review this trade. Refresh the quote and try again.");
    note(message, true);
    status.textContent = "Review stopped before signing. " + message;
    next.textContent = "Retry review";
    return;
  }
  showPanel();
}

async function confirm() {
  if (awaitingWallet || !review || !consented() || !connected || next.disabled) return;
  const local = connected.local;
  if (local && !password.value) { password.focus(); return; }
  const { signal } = cycle;
  const current = review;
  const secret = password.value;
  password.value = "";
  verify.hidden = comparison.hidden = true;
  accepted.checked = riskAccepted.checked = false;
  clearTimeout(timer);
  action();
  buttons(true);
  awaitingWallet = true;
  review = quote = undefined;
  status.textContent = local ? "Rechecking and signing this step…" : "Verify this request in your wallet. Reject it if any detail differs.";
  const notify = pendingUpdate("sepolia", undefined, current.step === "swap" ? "swap" : "USDC permission");
  let hash: string | undefined;
  let uncertain = false;
  try {
    hash = local ? await local.approve(secret, signal, current.quote.expires, current.submit) : await current.submit();
  } catch (error) {
    if (error instanceof UncertainSubmission && error.hash) {
      hash = error.hash;
      uncertain = true;
    } else if (!signal.aborted) {
      status.textContent = problem(error, "Account or network check failed. Check your wallet before retrying.");
    }
  } finally {
    awaitingWallet = false;
    if (signal.aborted && !form.hidden) begin("Check your wallet and notifications before starting another trade.");
  }
  if (hash) notify(hash, uncertain);
  if (signal.aborted) return;
  if (!hash) {
    const message = status.textContent!;
    begin(message);
    note(message, true);
    return;
  }
  explorer.href = explorerLink("sepolia", "tx", hash);
  explorer.hidden = false;
  output.textContent = "—";
  find("#swap-heading").textContent = current.step === "swap" ? "Swap status" : "USDC permission";
  title.textContent = uncertain ? "Submission uncertain" : "Submitted";
  rows([["Transaction ID", hash]]);
  await track(current, hash, signal);
}

async function track(current: SwapReview, hash: string, signal: AbortSignal, attempts = 0) {
  if (signal.aborted) return;
  action();
  status.textContent = "Checking the Sepolia receipt. Keep the ID and check the explorer before retrying.";
  try {
    const result = await swapStatus(current, hash, AbortSignal.any([signal, AbortSignal.timeout(15_000)]));
    if (signal.aborted) return;
    if (result.status === "pending") {
      if (attempts < 18) timer = window.setTimeout(() => void track(current, hash, signal, attempts + 1), 7000);
      else action("Check receipt", () => void track(current, hash, signal));
      return;
    }
    buttons(false);
    if (result.status !== "confirmed") {
      title.textContent = "Transaction failed";
      status.textContent = "Check the explorer. A failed transaction can still cost gas.";
    } else if (current.step !== "swap") {
      const reset = current.step === "reset";
      title.textContent = reset ? "Allowance reset" : usdcText(current.quote.amount) + " approved";
      status.textContent = reset ? "No swap yet. Review the new USDC approval before swapping." :
        "No USDC was exchanged. Review a fresh ETH quote and confirm the swap separately in your wallet.";
      action(reset ? "Review USDC approval" : "Review swap", () => void refresh(reset ? "approve" : "swap"));
      showPanel();
    } else {
      const { usdcReceived, reverseSwap } = result;
      title.textContent = usdcReceived || reverseSwap ? "Swap confirmed" : "Transaction confirmed";
      status.textContent = usdcReceived ? "You received " + usdcText(usdcReceived) + " on Ethereum Sepolia." :
        reverseSwap ? "You paid " + usdcText(reverseSwap.usdcPaid) + " and received " +
          ethText(reverseSwap.ethReceived) + " before gas on Ethereum Sepolia." :
        "Could not verify the " + current.quote.output + " received. Check the transfer on Blockscout before trying again.";
      walletLink.hidden = false;
      amount.value = "";
      refreshButton.disabled = true;
    }
    const confirmedSwap = result.status === "confirmed" && (result.usdcReceived || result.reverseSwap);
    refreshUpdate("sepolia", hash, confirmedSwap ? "Confirmed" : title.textContent);
  } catch (error) {
    if (signal.aborted) return;
    status.textContent = problem(error, "Receipt unavailable. Check the explorer before retrying.");
    action("Check receipt", () => void track(current, hash, signal));
  }
}

export function attachSwap(session: Connection) {
  connected = session;
  find("#swap-owner").hidden = false;
  find("#swap-owner").textContent = "Account · " + session.address;
  if (quote) showQuote(quote);
}

export function resetSwap(visible: boolean, session: Connection | null) {
  form.hidden = panel.hidden = !visible;
  connected = null;
  find("#swap-owner").textContent = "";
  find("#swap-owner").hidden = true;
  amount.value = "";
  input = "ETH";
  begin();
  if (visible && session) attachSwap(session);
}

function consented() {
  return accepted.checked && (risk.hidden || riskAccepted.checked);
}
accepted.onchange = riskAccepted.onchange = () => { next.disabled = !consented(); };
form.onsubmit = e => { e.preventDefault(); void refresh(); };
amount.oninput = () => {
  begin();
  const value = amount.value.trim();
  if (awaitingWallet || !value || /^0*\.?0*$/.test(value)) { refreshButton.disabled = true; return; }
  timer = window.setTimeout(() => void refresh(), 400);
};
flip.onclick = () => {
  input = input === "ETH" ? "USDC" : "ETH";
  amount.value = "";
  begin(input === "USDC" ? "Already approved USDC? Enter the same amount to review the swap. Approval alone does not send ETH." : undefined);
  amount.focus();
};
example.onclick = () => { amount.value = input === "ETH" ? "0.001" : "1"; begin(); void refresh(); };
document.addEventListener("visibilitychange", () => {
  password.value = "";
  if (quote && Date.now() >= quote.expires) expire();
});
