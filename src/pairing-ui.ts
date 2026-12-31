import { element, find, icon } from "./ui.ts";
import { pair, PairingError } from "./walletconnect.ts";
import { projectId, relay } from "./relay.ts";
import { drawCode } from "./qr.ts";
import { chains, type Chain } from "./testnets.ts";
import type { Connection } from "./wallets.ts";

const dialog = find<HTMLDialogElement>("#wallet-dialog");
const choices = find("#wallet-choices");
const title = find("#wallet-title");
const options = find("#wc-options");
const list = find("#wc-list");
const open = find<HTMLButtonElement>("#wc-open");
const clear = find<HTMLButtonElement>("#wc-clear");
const panel = find("#wc-panel");
const status = find("#wc-status");
const code = find("#wc-code");
const canvas = find<HTMLCanvasElement>("#wc-qr");
const meta = find<HTMLAnchorElement>("#wc-meta");
const trust = find<HTMLAnchorElement>("#wc-trust");
const copy = find<HTMLButtonElement>("#wc-copy");
const field = find<HTMLInputElement>("#wc-uri");
const back = find<HTMLButtonElement>("#wc-back");
const retry = find<HTMLButtonElement>("#wc-retry");
const setup = find<HTMLFormElement>("#wc-setup");
const project = find<HTMLInputElement>("#wc-project");
const wallets = new Set<Connection>();
let refresh: (() => void) | undefined;
let configured = projectId;

export function forgetWallet(wallet: Connection) {
  wallets.delete(wallet);
  wallet.release();
}
export function disconnectPaired(chain?: Chain) {
  for (const wallet of wallets) {
    if (!chain || wallet.paired?.chain === chain) forgetWallet(wallet);
  }
}

export function pairingChooser(chain: Chain, active: Connection | undefined, selected: (session: Connection) => void,
  invalidated: (session: Connection) => void, message: (text?: string) => void) {
  const enabled = chain !== "signet";
  const label = chains[chain].label;
  let controller: AbortController | undefined;
  let timer: number | undefined;
  let timeout: number | undefined;
  const other = find("#wallet-other");
  options.hidden = !enabled;
  other.hidden = !!active;
  const heading = active ? "Manage wallets" : "Connect wallet";
  function cancel() {
    controller?.abort();
    controller = undefined;
    clearTimeout(timeout);
    clearInterval(timer);
    canvas.width = canvas.height = 0;
    code.hidden = setup.hidden = field.hidden = retry.hidden = true;
    copy.onclick = null;
    field.value = project.value = "";
    meta.removeAttribute("href");
    trust.removeAttribute("href");
    status.textContent = "";
  }
  function choose(wallet: Connection) {
    dialog.close();
    selected(wallet);
  }
  function render() {
    title.textContent = heading;
    const matches = Array.from(wallets).filter(wallet => wallet.paired?.chain === chain);
    clear.hidden = !matches.length;
    clear.textContent = "Disconnect all paired wallets on " + label;
    find("#wc-label").textContent = matches.length ? "Pair another wallet"
      : !configured ? "Pair with a Reown Project ID"
      : chain === "devnet" ? "Scan or copy a code for Devnet" : "Scan a QR code or open a wallet app";
    list.replaceChildren(...matches.map(wallet => {
      const row = element("div", "row");
      const pick = element("button", "wc-option wc-account");
      const address = wallet.address;
      const name = wallet.paired!.name;
      const label = element("span", "", name);
      label.append(element("small", "", address.slice(0, 8) + "…" + address.slice(-6) +
        (wallet === active ? " · Active" : "")));
      pick.append(label, icon("chevron"));
      pick.title = address;
      pick.onclick = () => {
        if (!wallets.has(wallet)) return;
        if (!wallet.paired?.active()) {
          if (dialog.open) message("That connection ended. Pair the wallet again to use it.");
          return;
        }
        choose(wallet);
      };
      const remove = element("button", "wc-remove", "Disconnect");
      remove.setAttribute("aria-label", "Disconnect " + name + " " + address.slice(-6));
      remove.onclick = () => {
        forgetWallet(wallet);
        if (active === wallet) { dialog.close(); invalidated(wallet); }
        else render();
      };
      row.append(pick, remove);
      return row;
    }));
  }
  function backToChoices() {
    cancel();
    panel.hidden = true;
    choices.hidden = false;
    render();
    open.focus();
  }
  function failure(message: string) {
    cancel();
    status.textContent = message + (projectId ? "" : " Reload the page to change the Project ID.");
    retry.hidden = false;
    status.focus();
  }
  async function begin() {
    if (chain === "signet") return;
    cancel();
    message();
    choices.hidden = true;
    panel.hidden = false;
    title.textContent = "WalletConnect";
    status.focus();
    if (!window.isSecureContext || !/^https?:$/.test(location.protocol)) {
      status.textContent = "Use Kodofi over HTTPS or localhost for WalletConnect. Local wallets still work offline.";
      return;
    }
    if (!configured) {
      setup.hidden = false;
      status.textContent = "WalletConnect isn’t configured for this site yet. Go back to use a browser wallet, or enter your public Reown Project ID for this tab. Never enter a private key or recovery phrase.";
      return;
    }
    const gate = controller = new AbortController();
    const current = () => dialog.open && controller === gate && !gate.signal.aborted;
    status.textContent = "Connecting to the WalletConnect relay…";
    timeout = window.setTimeout(() => {
      if (current()) failure("Relay unavailable. Check your connection and try again.");
    }, 25_000);
    let session: Connection | undefined;
    try {
      const client = await relay(configured);
      if (!current()) return;
      session = await pair(client, chain, gate.signal, (uri, expires) => {
        if (!current()) { gate.abort(); return; }
        clearTimeout(timeout);
        drawCode(canvas, uri);
        code.hidden = false;
        const tick = () => {
          const seconds = Math.ceil((expires - Date.now()) / 1000);
          if (seconds <= 0) return failure("Pairing code expired. Generate a new code.");
          find("#wc-expiry").textContent = "Expires in " + Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
        };
        status.textContent = chain === "devnet"
          ? "Scan or paste the pairing code in a wallet that supports Solana Devnet. Approve the account and return to this tab."
          : "Scan with a WalletConnect wallet or open an app on this device. Approve " + label + ", then return to Kodofi.";
        find("#wc-caution").textContent = "Keep the code private. Approve only Kodofi on " + label + ". Pairing does not send funds.";
        find("#wc-apps").hidden = chain === "devnet";
        if (chain === "sepolia" || chain === "bnb") {
          meta.href = "metamask://wc?uri=" + encodeURIComponent(uri);
          trust.href = "trust://wc?uri=" + encodeURIComponent(uri);
        }
        copy.textContent = "Copy pairing URI";
        copy.onclick = async () => {
          try {
            await navigator.clipboard.writeText(uri);
            if (current()) copy.textContent = "Copied · Paste only in your wallet";
          } catch {
            if (!current()) return;
            field.hidden = false;
            field.value = uri;
            field.select();
          }
        };
        timer = window.setInterval(tick, 1000);
        tick();
      }, () => {
        if (!session) return;
        wallets.delete(session);
        refresh?.();
        invalidated(session);
      });
      if (!current()) { session.release(); return; }
      wallets.add(session);
      cancel();
      choose(session);
    } catch (error) {
      if (!current()) return;
      const reason = (error as { code?: number } | null)?.code;
      failure(error instanceof PairingError ? error.message
        : reason === 4001 || reason === 5000 ? "Your wallet declined the connection."
        : "Pairing failed. Check your wallet, " + label + " support and connection, then try again.");
    }
  }
  if (enabled) {
    refresh = () => { if (!choices.hidden) render(); };
    render();
    open.onclick = retry.onclick = () => void begin();
    setup.onsubmit = e => {
      e.preventDefault();
      if (setup.hidden || !/^[a-f0-9]{32}$/i.test(project.value)) return;
      configured = project.value;
      void begin();
    };
    back.onclick = backToChoices;
    clear.onclick = () => {
      disconnectPaired(chain);
      if (active) { dialog.close(); invalidated(active); }
      else render();
    };
  }
  return () => {
    refresh = undefined;
    cancel();
    other.hidden = panel.hidden = true;
    list.replaceChildren();
    open.onclick = clear.onclick = back.onclick = retry.onclick = setup.onsubmit = null;
  };
}
