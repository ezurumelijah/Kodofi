import { providers } from "./activity.ts";
import { quantityText } from "./portfolio.ts";
import { drawReceive } from "./qr.ts";
import { incomingSince, receiveAddress, watchStart, type Incoming } from "./receive.ts";
import { chains, networkName, explorerLink, type Chain } from "./testnets.ts";
import { element, find, icon } from "./ui.ts";
import type { Connection } from "./wallets.ts";
import { notifyTransfer } from "./updates.ts";

const canvas = find<HTMLCanvasElement>("#receive-qr");
const address = find("#receive-address");
const save = find<HTMLAnchorElement>("#receive-save");
const explorer = find<HTMLAnchorElement>("#receive-explorer");
const copy = find<HTMLButtonElement>("#receive-copy");
const note = find("#receive-copy-note");
const status = find("#receive-status");
const credits = find("#receive-credits");
const watch = find<HTMLButtonElement>("#receive-watch");
const stop = find<HTMLButtonElement>("#receive-stop");

let session: AbortController | undefined;
const interval = 15_000;
const retries = 24;

function monitor(chain: Chain, account: string, signal: AbortSignal, open: (id: string) => void) {
  const net = chains[chain];
  const unit = chain === "devnet" ? "slot" : "block";
  const pollDelay = chain === "bnb" ? 8_000 : interval;
  let anchor: number | undefined;
  let cycle: AbortController | undefined;
  let timer: number | undefined;
  let attempts = 0;

  function pause() {
    clearTimeout(timer);
    cycle?.abort();
    cycle = undefined;
    watch.disabled = false;
    watch.textContent = anchor === undefined ? "Watch for transfers" : "Resume checks";
    stop.hidden = true;
  }

  signal.addEventListener("abort", pause, { once: true });
  stop.onclick = () => {
    pause();
    status.textContent = "Checks stopped. You can still receive test " + net.asset + ".";
  };

  function render(result: { credits: Incoming[]; incomplete: boolean }) {
    credits.replaceChildren(...result.credits.map(entry => {
      notifyTransfer(chain, entry.id, entry.status, true);
      const row = element("button");
      row.append(element("strong", "", "+" + quantityText(entry.amount, net.decimals) + " " + net.asset),
        element("span", "", entry.status), icon("chevron"));
      row.title = entry.id;
      row.setAttribute("aria-label", row.textContent + " · Open transaction " + entry.id);
      row.onclick = () => open(entry.id);
      return row;
    }));
    const message = result.credits.length ? "Checks paused. Select a transfer to see its record."
      : result.incomplete ? "Partial results." : "No new confirmed credits found.";
    status.textContent = message + (result.incomplete ? " Some history may be missing. Check the explorer." : "");
  }

  async function check(current: AbortSignal) {
    if (current.aborted || anchor === undefined) return;
    clearTimeout(timer);
    watch.disabled = true;
    credits.replaceChildren();
    watch.textContent = "Checking…";
    attempts++;
    try {
      const result = await incomingSince(chain, account, anchor,
        AbortSignal.any([current, AbortSignal.timeout(20_000)]));
      if (current.aborted) return;
      render(result);
      if (result.credits.length) {
        pause();
        watch.textContent = "Check again";
        return;
      }
    } catch {
      if (current.aborted) return;
      status.textContent = "Activity unavailable. Check the explorer or try again.";
      pause();
      return;
    }
    if (attempts >= retries) {
      pause();
      status.textContent += " Automatic checks paused.";
      return;
    }
    status.textContent += " Checking every " + pollDelay / 1000 + " seconds.";
    watch.disabled = false;
    watch.textContent = "Check now";
    timer = window.setTimeout(() => void check(current), pollDelay);
  }

  status.textContent = "Start before sending. Kodofi checks up to 10 recent transactions every " + pollDelay / 1000 + " seconds while this view is open.";
  watch.textContent = "Watch for transfers";
  watch.onclick = async () => {
    if (signal.aborted || watch.disabled) return;
    if (cycle) return check(cycle.signal);
    cycle = new AbortController();
    const current = cycle.signal;
    attempts = 0;
    stop.hidden = false;
    if (anchor !== undefined) return check(current);
    watch.disabled = true;
    status.textContent = "Checking the current " + unit + " on " + net.label + "…";
    try {
      const start = await watchStart(chain, AbortSignal.any([current, AbortSignal.timeout(15_000)]));
      if (current.aborted) return;
      anchor = start;
      status.textContent = "Watching after " + unit + " " + start.toLocaleString("en-US") + ". Checking every " + pollDelay / 1000 + " seconds.";
      watch.textContent = "Check now";
      watch.disabled = false;
      timer = window.setTimeout(() => void check(current), pollDelay);
    } catch {
      if (current.aborted) return;
      pause();
      status.textContent = "Could not start monitoring. Check your connection and try again.";
    }
  };
}

export function resetReceive(visible: boolean, chain: Chain, connection: Connection | null, open: (id: string) => void) {
  session?.abort();
  session = undefined;
  copy.onclick = watch.onclick = stop.onclick = null;
  copy.querySelector("span")!.textContent = "Copy address";
  save.removeAttribute("href");
  save.removeAttribute("download");
  explorer.removeAttribute("href");
  canvas.width = canvas.height = 0;
  credits.replaceChildren();
  note.textContent = address.textContent = status.textContent = "";
  find("#receive-controls").hidden = find("#receive-panel").hidden = !visible;
  find("#receive-monitor").hidden = find("#receive-details").hidden = true;
  find("#receive-empty").hidden = !!connection;
  find("#receive-error").hidden = find("#receive-qr-note").hidden = true;
  canvas.hidden = save.hidden = true;
  if (!visible) return;
  const net = chains[chain];
  const label = networkName(chain);
  find("#receive-title").textContent = "Receive test " + net.asset;
  find("#receive-network").textContent = label;
  find("#receive-intro").textContent = connection
    ? "Match the full address with your wallet before sharing it. " + (chain === "signet"
      ? "Checks show confirmed net credits to this address." : "Checks cover direct " + net.asset + " transfers only.")
    : "Connect a Kodofi test wallet or " + (chain === "sepolia" ? "an Ethereum wallet" : chain === "bnb" ? "a BNB Smart Chain wallet" : net.wallet) + " on " + net.label +
      " to share a public receive address. No signature is requested.";
  find("#receive-warning").textContent = "Use " + label + " only. Verify the network in the sending wallet. " +
    (chain === "sepolia" || chain === "bnb" ? "Never send mainnet funds." : "This QR cannot enforce " + net.label + ".");
  if ((chain === "sepolia" || chain === "devnet") && connection) {
    find("#receive-warning").textContent += " For test USDC, copy the wallet address. The QR and incoming checks are for " + net.asset + " only.";
  }
  const sources = chain === "sepolia" ? "Blockscout and PublicNode" : providers[chain];
  find("#net-privacy").textContent = "Kodofi generates the QR on this device. Watching checks public activity with " + sources + ".";
  if (chain === "bnb") find("#net-privacy").textContent += " Only the last 32 blocks are checked. Verify older transfers on BscScan.";
  if (!connection) return;
  let id: string;
  try {
    id = receiveAddress(chain, connection.address);
  } catch {
    find("#receive-intro").textContent = "Select a personal test account in your wallet to receive assets.";
    const error = find("#receive-error");
    error.textContent = "Receiving is unavailable for this account. Example and program addresses cannot receive here.";
    error.hidden = false;
    return;
  }
  session = new AbortController();
  const { signal } = session;
  address.textContent = id;
  // A browser can restrict canvas rendering or image export. The validated
  // address remains usable even if the wallet cannot display or save the QR.
  try {
    drawReceive(canvas, chain, id);
    canvas.hidden = false;
    const png = canvas.toDataURL("image/png");
    if (png.startsWith("data:image/png")) {
      save.download = "Kodofi-" + net.label + "-test-" + net.asset + ".png";
      save.href = png;
      save.hidden = false;
    }
  } catch {
    if (canvas.hidden) {
      const help = find("#receive-qr-note");
      help.textContent = "QR unavailable in this browser. Verify and copy the address below.";
      help.hidden = false;
    }
  }
  explorer.href = explorerLink(chain, "address", id);
  find("#receive-empty").hidden = true;
  find("#receive-details").hidden = find("#receive-monitor").hidden = false;
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(id);
      if (!signal.aborted) {
        copy.querySelector("span")!.textContent = "Copied";
        note.textContent = "Address copied. Select " + net.label + " in the sending wallet.";
      }
    } catch {
      if (signal.aborted) return;
      const range = document.createRange();
      range.selectNodeContents(address);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      note.textContent = "Address selected. Use your device’s copy command.";
    }
  };
  monitor(chain, id, signal, open);
}
