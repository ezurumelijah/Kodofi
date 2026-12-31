import { chains, type Chain } from "./testnets.ts";
import { element, find } from "./ui.ts";
import type { Transfer } from "./sepolia.ts";
import { decodeSubmissions, pendingStatus, persistSubmissions, submissionKey, submissionLimit,
  type Operation, type Submission } from "./submissions.ts";

type Update = Submission & { status: string; incoming: boolean; restored: boolean; review: Transfer | undefined };
const updates: Update[] = [];
let generation = 0;
const dialog = find<HTMLDialogElement>("#updates-dialog");
const badge = find("#updates-count");
const banner = find("#update-notice");
const clear = find("#updates-clear");
const list = find("#updates-list");
let timer: number | undefined;
const unread = new Set<string>();
let open: (network: Chain, id: string, track: boolean) => void;
let saved = true;

function render() {
  if (dialog.open) unread.clear();
  badge.hidden = unread.size === 0;
  badge.textContent = String(unread.size);
  find("#updates-open").setAttribute("aria-label", "Transfer notifications" + (unread.size ? ", " + unread.size + " unread" : ""));
  clear.hidden = !updates.length;
  find("#updates-help").textContent = updates.length
    ? "Select a transaction to check its status." + (saved
      ? " Pending IDs survive reloads in this tab for up to 24 hours. Clear updates to remove them."
      : " Tab storage unavailable. Copy pending IDs before reloading.")
    : "Transfers you send or detect on Receive appear here. For activity by coin, open Wallet.";
  list.replaceChildren(...updates.map(({ chain, id, status, started, incoming, operation }) => {
    const button = element("button", "update-entry");
    button.append(element("strong", "", chains[chain].label + (incoming ? " received" : " " + operation) + " · " + status),
      element("small", "", new Date(started).toLocaleTimeString() + " · " + id.slice(0, 10) + "…" + id.slice(-8)));
    button.onclick = () => { dialog.close(); open(chain, id, !incoming && pendingStatus(status)); };
    return button;
  }));
}

export function restoredSubmission(chain: Chain, id: string) {
  return updates.some(row => row.chain === chain && row.id === id && row.restored);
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
  const previous = updates[index];
  if (previous && !previous.incoming && incoming) return;
  if (previous?.status === status && previous.review === review && previous.incoming === incoming) return;
  if (index >= 0) updates.splice(index, 1);
  updates.unshift({ operation, chain, id, status, incoming, started: previous?.started ?? Date.now(),
    restored: previous?.restored ?? false, review });
  if (updates.length > submissionLimit) unread.delete(updates.pop()!.id);
  saved = persistSubmissions(updates);
  unread.add(id);
  banner.textContent = chains[chain].label + (incoming ? " · Incoming " + chains[chain].asset : " · " + operation) + " · " + status;
  if (!saved && !incoming && pendingStatus(status)) banner.textContent += " · Copy the ID before reloading.";
  banner.hidden = false;
  clearTimeout(timer);
  timer = window.setTimeout(() => { banner.hidden = true; }, 6_000);
  render();
}

function forgetUpdates() {
  generation++;
  clearTimeout(timer);
  banner.hidden = true;
  banner.textContent = "";
  updates.length = 0;
  unread.clear();
  render();
}

function restore() {
  forgetUpdates();
  try {
    const pending = decodeSubmissions(sessionStorage.getItem(submissionKey));
    for (const item of pending) {
      updates.push({ ...item, status: "Check status", incoming: false, restored: true, review: undefined });
      unread.add(item.id);
    }
    saved = persistSubmissions(updates);
  } catch { saved = false; }
  render();
}

export function setupUpdates(show: typeof open) {
  open = show;
  find("#updates-open").onclick = () => {
    dialog.showModal();
    render();
  };
  find("#updates-close").onclick = () => dialog.close();
  clear.onclick = () => {
    forgetUpdates();
    saved = persistSubmissions(updates);
    if (!saved) find("#updates-help").textContent = "Unable to clear tab storage. Close this tab to end the session.";
  };
  restore();
  window.addEventListener("pagehide", forgetUpdates);
  window.addEventListener("pageshow", event => { if (event.persisted) restore(); });
}
