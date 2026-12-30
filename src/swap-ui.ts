import { assetFor } from "./payments.ts";
import { quantityText } from "./portfolio.ts";
import { ethText, TransferError, UncertainSubmission } from "./sepolia.ts";
import { quoteSwap, reviewSwap, router, swapStatus, type SwapQuote, type SwapReview } from "./swap.ts";
import { explorerLink } from "./testnets.ts";
import { element, find, icon } from "./ui.ts";
import { pendingUpdate, refreshUpdate } from "./updates.ts";
import { usdcText } from "./usdc.ts";
import type { Connection } from "./wallets.ts";

const form = find<HTMLFormElement>("#swap-form");
const amount = find<HTMLInputElement>("#swap-amount");
const flip = find<HTMLButtonElement>("#swap-reverse");
const example = find<HTMLButtonElement>("#swap-example");
const submit = find<HTMLButtonElement>("#swap-quote");
const panel = find("#swap-panel");
const title = find("#swap-title");
const status = find("#swap-status");
const output = find("#swap-out-amount");
const facts = find("#swap-facts");
const verify = find("#swap-verify");
const accepted = find<HTMLInputElement>("#swap-accept");
const password = find<HTMLInputElement>("#swap-password");
const next = find<HTMLButtonElement>("#swap-proceed");
const explorer = find<HTMLAnchorElement>("#swap-explorer");
let input: SwapQuote["input"] = "ETH";
let connected: Connection | null = null;
let cycle = new AbortController();
let timer: number | undefined;
let awaitingWallet = false;
let quote: SwapQuote | undefined;
let review: SwapReview | undefined;

function display(value: bigint, symbol: string) {
  return quantityText(value, assetFor(symbol).decimals);
}

function rows(entries: string[][]) {
  facts.hidden = entries.length === 0;
  facts.replaceChildren(...entries.map(([key, text]) => {
    const row = element("div");
    row.append(element("dt", "", key), element("dd", "", text));
    return row;
  }));
}

function buttons(locked: boolean) {
  amount.readOnly = flip.disabled = example.disabled = submit.disabled = locked;
}

function action(label?: string, click?: () => void) {
  next.hidden = !label;
  next.textContent = label ?? "";
  next.disabled = false;
  next.onclick = click ?? null;
}

function begin(message = "Enter an amount to compare live pool quotes. You can check rates without connecting a wallet.") {
  cycle.abort();
  cycle = new AbortController();
  clearTimeout(timer);
  quote = review = undefined;
  buttons(awaitingWallet);
  submit.textContent = "Get quote";
  password.value = "";
  accepted.checked = false;
  verify.hidden = explorer.hidden = true;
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

function showQuote(q: SwapQuote) {
  output.textContent = display(q.expected, q.output);
  title.textContent = output.textContent + " " + q.output;
  submit.textContent = "Refresh quote";
  rows([
    ["You pay", display(q.amount, q.input) + " " + q.input],
    ["Minimum received", display(q.minimum, q.output) + " " + q.output],
    ["Pool fee included", q.fee / 10000 + "%"],
    ["Sepolia block", q.height.toLocaleString("en-US")],
    ["Review by", new Date(q.expires).toLocaleTimeString()],
  ]);
  status.textContent = "Best output from " + q.pools + (q.pools === 1 ? " pool." : " pools.") +
    (connected ? " Check fees and permissions before signing." : " Connect a Sepolia wallet to review the trade.");
  if (connected) action("Review swap", prepare);
  else action("Connect wallet to review", () => find<HTMLButtonElement>("#net-connect").click());
}

function problem(reason: unknown, fallback: string) {
  if (reason instanceof TransferError) return reason.message;
  return fallback;
}

async function refresh() {
  if (awaitingWallet || submit.disabled) return;
  const signal = begin();
  submit.disabled = true;
  submit.textContent = "Checking pools…";
  status.textContent = "Comparing Uniswap v3 pools on Sepolia…";
  try {
    const q = await quoteSwap(input, amount.value, AbortSignal.any([signal, AbortSignal.timeout(18_000)]));
    if (signal.aborted) return;
    quote = q;
    submit.disabled = false;
    showQuote(q);
    timer = window.setTimeout(() => begin("Quote expired. Get a new quote to check the current rate."), q.expires - Date.now());
  } catch (error) {
    if (signal.aborted) return;
    begin(error instanceof Error && error.name !== "TimeoutError" ? error.message : "Quote unavailable. Please retry.");
  }
  showPanel();
}

async function prepare() {
  if (!connected?.ethereum || !quote || next.disabled || awaitingWallet) return;
  const { signal } = cycle;
  const q = quote;
  action();
  submit.disabled = true;
  status.textContent = "Checking balances, permissions, gas and the transaction simulation…";
  try {
    const result = await reviewSwap(connected.ethereum, connected.address, q, signal);
    if (signal.aborted) return;
    review = result;
    const { step, tx, maxFee, deadline, granted } = result;
    const trade = step === "swap";
    const reset = step === "reset";
    const pay = display(q.amount, q.input) + " " + q.input;
    const minimum = display(q.minimum, q.output) + " " + q.output;
    find("#swap-heading").textContent = trade ? "Review swap" : "Review USDC permission";
    title.textContent = trade ? pay + " → " + display(q.expected, q.output) + " " + q.output :
      reset ? "Reset USDC allowance" : "Approve " + pay;
    status.textContent = trade ? "Simulation passed. Verify the minimum received and network fee." :
      (reset ? "Reset the existing allowance to zero before changing it." : "Allow the router to spend this exact amount. The permission remains until used or revoked.") +
      " This is a separate transaction. Review the swap after confirmation.";
    rows([
      ["Account", tx.from],
      ...(trade ? [["Minimum received", minimum], ["Pool fee included", q.fee / 10000 + "%"],
        ["Trade deadline", new Date(Number(deadline) * 1000).toLocaleTimeString()]] :
        [["Current allowance", usdcText(granted)], ["New allowance", reset ? "0 USDC" : pay], ["USDC contract", tx.to]]),
      ["Uniswap router", router], ["Maximum fee", ethText(maxFee)],
      ["Maximum ETH cost", ethText(BigInt(tx.value) + maxFee)], ["Review by", new Date(q.expires).toLocaleTimeString()],
    ]);
    verify.hidden = false;
    find("#swap-local").hidden = !connected.local;
    find("#swap-agreement").textContent = trade ? "I checked the amounts, network and fee." : "I checked the spender, allowance and fee.";
    submit.disabled = false;
    action(connected.local ? trade ? "Sign & swap" : "Sign USDC permission" : "Continue to wallet", confirm);
    next.disabled = true;
  } catch (error) {
    if (signal.aborted) return;
    begin(problem(error, "Could not verify your Sepolia account or simulate this step. Check your wallet and refresh the quote."));
  }
  showPanel();
}

async function confirm() {
  if (awaitingWallet || !review || !accepted.checked || !connected || next.disabled) return;
  const local = connected.local;
  if (local && !password.value) { password.focus(); return; }
  const { signal } = cycle;
  const current = review;
  const secret = password.value;
  password.value = "";
  verify.hidden = true;
  clearTimeout(timer);
  action();
  buttons(true);
  awaitingWallet = true;
  review = quote = undefined;
  status.textContent = local ? "Rechecking and signing this step…" : "Verify this request in your wallet. Reject it if any detail differs.";
  const notify = pendingUpdate("sepolia");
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
  if (!hash) { begin(status.textContent!); return; }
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
    if (result === "pending") {
      if (attempts < 18) timer = window.setTimeout(() => void track(current, hash, signal, attempts + 1), 7000);
      else action("Check receipt", () => void track(current, hash, signal));
      return;
    }
    const trade = current.step === "swap";
    const failed = result === "failed";
    title.textContent = failed ? "Transaction failed" : trade ? "Swap confirmed" : "Permission confirmed";
    refreshUpdate("sepolia", hash, title.textContent);
    status.textContent = failed ? "Check the explorer. A failed transaction can still cost gas." :
      trade ? "The transaction matches your review. See the final amounts on Blockscout." :
      "Request a fresh quote and review the next step. No trade is submitted automatically.";
    buttons(false);
    submit.textContent = trade || failed ? "Get new quote" : "Get quote for next step";
    if (trade && !failed) amount.value = "";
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

accepted.onchange = () => { next.disabled = !accepted.checked; };
form.onsubmit = e => { e.preventDefault(); void refresh(); };
amount.oninput = () => begin();
flip.onclick = () => { input = input === "ETH" ? "USDC" : "ETH"; amount.value = ""; begin(); amount.focus(); };
example.onclick = () => { amount.value = input === "ETH" ? "0.001" : "1"; begin(); void refresh(); };
document.addEventListener("visibilitychange", () => {
  password.value = "";
  if (quote && Date.now() >= quote.expires) begin("Quote expired. Get a new quote.");
});
