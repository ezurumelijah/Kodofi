import { chains, type Chain } from "./testnets.ts";
import { element, find } from "./ui.ts";
import type { Transfer } from "./sepolia.ts";

type Operation = "transfer" | "swap" | "USDC permission";
type Update = { operation: Operation; chain: Chain; id: string; status: string; time: Date; incoming: boolean; review: Transfer | undefined };
const updates: Update[] = [];
let generation = 0;
const dialog = find<HTMLDialogElement>("#updates-dialog");
const badge = find("#updates-count");
const banner = find("#update-notice");
const clear = find("#updates-clear");
const list = find("#updates-list");
let timer: number | undefined;
const unread = new Set<string>();
let open: (network: Chain, id: string) => void;

function render() {
  if (dialog.open) unread.clear();
  badge.hidden = unread.size === 0;
  badge.textContent = String(unread.size);
  find("#updates-open").setAttribute("aria-label", "Transfer notifications" + (unread.size ? ", " + unread.size + " unread" : ""));
  clear.hidden = !updates.length;
  find("#updates-help").textContent = updates.length
    ? "Select a notification to check its transaction. This list clears when you reload."
    : "Transfers you send or detect on Receive appear here. For activity by coin, open Wallet.";
  list.replaceChildren(...updates.map(({ chain, id, status, time, incoming, operation }) => {
    const button = element("button", "update-entry");
    button.append(element("strong", "", chains[chain].label + (incoming ? " received" : " " + operation) + " · " + status),
      element("small", "", time.toLocaleTimeString() + " · " + id.slice(0, 10) + "…" + id.slice(-8)));
    button.onclick = () => { dialog.close(); open(chain, id); };
    return button;
  }));
}

export function savedReview(chain: Chain, id: string) {
  return updates.find(row => row.chain === chain && row.id === id)?.review;
}

// An external wallet can return a hash after the user leaves Send. Keep it on
// the original network without restoring a cleared session or changing views.
export function pendingUpdate(chain: Chain, review?: Transfer, operation: Operation = "transfer") {
  const started = generation;
  return (id: string, uncertain: boolean) => {
    if (started === generation) notifyTransfer(chain, id, uncertain ? "Submission unconfirmed" : "Submitted", false, review, operation);
  };
}

export function refreshUpdate(chain: Chain, id: string, status: string) {
  const item = updates.find(row => row.chain === chain && row.id === id);
  if (item) notifyTransfer(chain, id, status, item.incoming, item.review, item.operation);
}

export function notifyTransfer(chain: Chain, id: string, status: string, incoming = false, review?: Transfer, operation: Operation = "transfer") {
  const index = updates.findIndex(row => row.chain === chain && row.id === id);
  if (updates[index]?.review && incoming) return;
  if (updates[index]?.status === status && updates[index]?.review === review) return;
  if (index >= 0) updates.splice(index, 1);
  updates.unshift({ operation, chain, id, status, incoming, time: new Date(), review });
  if (updates.length > 20) unread.delete(updates.pop()!.id);
  unread.add(id);
  banner.textContent = chains[chain].label + (incoming ? " · Incoming " + chains[chain].asset : " · " + operation) + " · " + status;
  banner.hidden = false;
  clearTimeout(timer);
  timer = window.setTimeout(() => { banner.hidden = true; }, 6_000);
  render();
}

export function clearUpdates() {
  generation++;
  clearTimeout(timer);
  banner.hidden = true;
  banner.textContent = "";
  updates.length = 0;
  unread.clear();
  render();
}

export function setupUpdates(show: typeof open) {
  open = show;
  find("#updates-open").onclick = () => {
    dialog.showModal();
    render();
  };
  find("#updates-close").onclick = () => dialog.close();
  clear.onclick = clearUpdates;
  window.addEventListener("pagehide", clearUpdates);
}
