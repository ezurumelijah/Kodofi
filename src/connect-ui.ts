import { chains, type Chain } from "./testnets.ts";
import { AccountChanged, connect, discoverEthereum, extensionChoices, isMetaMask, switchToSepolia, WrongNetwork,
  type Choice, type Connection, type Providers } from "./wallets.ts";
import { element, find, icon } from "./ui.ts";
import { setupLocal } from "./local-ui.ts";
import { pairingChooser } from "./pairing-ui.ts";

const dialog = find<HTMLDialogElement>("#wallet-dialog");
const choices = find("#wallet-choices");
const message = find("#wallet-message");
const options = find("#wallet-options");
const switchButton = find<HTMLButtonElement>("#wallet-switch");
const refresh = find<HTMLButtonElement>("#wallet-refresh");
const mobilePanel = find("#wallet-mobile");
const launch = find<HTMLAnchorElement>("#metamask-open");
const copy = find<HTMLButtonElement>("#metamask-copy");
const copyHint = find("#metamask-fallback");
const urlField = find<HTMLInputElement>("#metamask-url");
// Never forward location.href, fragments, names, recipients or transfer drafts.
const destination = "ezurumelijah.github.io/Kodofi/?connect=metamask";
launch.href = "https://link.metamask.io/dapp/" + destination;
urlField.value = "https://" + destination;
const mobile = /Android|iPhone|iPod|iPad|Mobile/i.test(navigator.userAgent) ||
  (navigator.maxTouchPoints > 1 && /Macintosh/i.test(navigator.userAgent)) || matchMedia("(pointer: coarse)").matches;
const inApp = /MetaMask/i.test(navigator.userAgent);
let detected: (() => void) | undefined;
const discover = discoverEthereum(window, () => detected?.());
let finish: (() => void) | undefined;

export function showMessage(text = "") {
  message.textContent = text;
  message.hidden = !text;
  if (text && dialog.open) message.scrollIntoView({ block: "nearest" });
}

export function chooseWallet(chain: Chain, changed: () => void, selected: (session: Connection) => void,
  invalidated: (session: Connection) => void, activeWallet?: Connection) {
  finish?.();
  const net = chains[chain];
  const wallet = chain === "sepolia" ? "an Ethereum wallet such as MetaMask" : net.wallet;
  const lifetime = new AbortController();
  let pending: AbortController | undefined;
  let attempt = 0;
  let timer: number | undefined;
  let discoveryTimer: number | undefined;

  function busy(value: boolean) {
    for (const button of choices.querySelectorAll<HTMLButtonElement>("button")) button.disabled = value;
    mobilePanel.inert = value;
  }

  function cancel() {
    attempt++;
    clearTimeout(timer);
    pending?.abort();
    pending = undefined;
    busy(false);
    switchButton.onclick = null;
    switchButton.hidden = true;
    mobilePanel.hidden = copyHint.hidden = urlField.hidden = true;
    options.replaceChildren();
    showMessage();
  }

  let displayed: Choice[] = [];
  function list(automatic = false) {
    if (activeWallet || !dialog.open || choices.hidden || lifetime.signal.aborted || (automatic && (pending || !switchButton.hidden))) return;
    const available = extensionChoices(chain, window as Providers, discover, !automatic);
    if (automatic && available.length === displayed.length && available.every((choice, i) =>
      choice.name === displayed[i]?.name && choice.providers.ethereum === displayed[i]?.providers.ethereum)) return;
    displayed = available;
    cancel();
    const handoff = chain === "sepolia" && mobile && !inApp && !available.some(isMetaMask);
    mobilePanel.hidden = !handoff;
    find("#wallet-subtitle").textContent = handoff && !available.length ? "MetaMask mobile" : "Browser wallets";
    find("#wallet-help").textContent = handoff
      ? "Tap MetaMask inside the app to connect on Sepolia. Stay in the app to use your wallet. If it doesn’t open, paste the Kodofi link into MetaMask’s browser."
      : available.length
        ? "Select a wallet, then check its account request. Already authorized sites may reconnect without another prompt."
        : inApp && chain === "sepolia" ? "Waiting for MetaMask. Unlock your account, then tap Check again or reload this page."
        : mobile ? "Open Kodofi in " + wallet + "’s browser, unlock your account and check again."
        : "No compatible extension detected. Enable " + wallet + " for this site, unlock it and check again.";
    for (const choice of available) {
      const button = element("button", "extension-option");
      button.append(element("span", "", choice.name), icon("chevron"));
      button.onclick = () => void request(choice, false);
      options.append(button);
    }
  }

  async function request(choice: Choice, switching: boolean) {
    const current = ++attempt;
    const gate = pending = new AbortController();
    const active = () => dialog.open && current === attempt && !gate.signal.aborted && !choices.hidden;
    const eth = chain === "sepolia" ? choice.providers.ethereum : undefined;
    switchButton.hidden = true;
    busy(true);
    showMessage(switching ? "Confirm the network switch in your wallet."
      : mobile || inApp ? "Unlock " + choice.name + " and review the connection request."
      : "Open " + choice.name + " in your browser toolbar. Unlock it and review the connection request.");
    timer = window.setTimeout(() => {
      if (!active()) return;
      attempt++;
      gate.abort();
      pending = undefined;
      busy(false);
      showMessage("Still waiting. Open your wallet to resolve any pending request before retrying.");
    }, 60_000);
    try {
      if (switching && eth) {
        await switchToSepolia(eth);
        if (!active()) return;
      }
      const session = await connect(chain, choice.providers, changed, gate.signal);
      if (!active()) { session.release(); return; }
      dialog.close();
      selected(session);
    } catch (reason) {
      if (!active()) return;
      const code = (reason as { code?: unknown } | null)?.code;
      if (reason instanceof WrongNetwork && eth && chain === "sepolia") {
        switchButton.hidden = false;
        switchButton.onclick = () => void request(choice, true);
        showMessage("This wallet is on another network. Switch to Sepolia here or select it in your wallet, then reconnect.");
      } else if (reason instanceof AccountChanged) showMessage("Wallet account changed. Select the account again to connect.");
      else if (code === 4001) showMessage("Request declined. Choose a wallet when ready.");
      else if (code === 4100) showMessage(switching
        ? "Unlock " + choice.name + " and select Sepolia in the wallet, then tap the wallet name here to connect."
        : "Unlock " + choice.name + " and allow this site to connect, then try again.");
      else if (code === 4902) showMessage("Enable test networks and select Sepolia in " + choice.name + ", then reconnect.");
      else if (code === -32002) showMessage("A request is already open. Unlock your wallet and review its pending requests.");
      else showMessage("Open " + choice.name + ", select " + net.label + " and unlock the account. Check again to retry.");
    } finally {
      if (attempt === current) {
        clearTimeout(timer);
        pending = undefined;
        busy(false);
      }
    }
  }

  find("#wallet-title").textContent = "Connect wallet";
  find("#wallet-network").replaceChildren(icon(net.asset, "coin"), element("strong", "", net.name + " " + net.label),
    element("span", "", "Test " + net.asset));
  choices.hidden = false;
  refresh.onclick = () => list();
  copy.onclick = async () => {
    const version = attempt;
    try {
      await navigator.clipboard.writeText(urlField.value);
      if (version !== attempt || !dialog.open) return;
      copyHint.textContent = "Copied. Paste the link in MetaMask’s browser, then tap MetaMask.";
    } catch {
      if (version !== attempt || !dialog.open) return;
      copyHint.textContent = "Copy this link and paste it in MetaMask’s browser.";
      urlField.hidden = false;
      urlField.select();
    }
    copyHint.hidden = false;
  };
  dialog.showModal();
  list();
  if (!activeWallet && chain === "sepolia") {
    // The in-app webview can inject its provider after this dialog has opened.
    const rescan = () => {
      clearTimeout(discoveryTimer);
      discoveryTimer = window.setTimeout(() => list(true), 50);
    };
    detected = rescan;
    window.addEventListener("ethereum#initialized", rescan, { signal: lifetime.signal });
    window.addEventListener("pageshow", rescan, { signal: lifetime.signal });
    document.addEventListener("visibilitychange", rescan, { signal: lifetime.signal });
    if (!displayed.some(isMetaMask)) {
      const probe = window.setInterval(() => list(true), 500);
      const stop = window.setTimeout(() => clearInterval(probe), 8000);
      lifetime.signal.addEventListener("abort", () => { clearInterval(probe); clearTimeout(stop); }, { once: true });
    }
  }
  const cleanup = activeWallet ? undefined : setupLocal(chain, changed, selected, showMessage);
  const cleanupPairing = pairingChooser(chain === "sepolia", activeWallet, selected, invalidated, showMessage);
  finish = () => {
    finish = undefined;
    lifetime.abort();
    detected = undefined;
    clearTimeout(discoveryTimer);
    copy.onclick = refresh.onclick = null;
    dialog.oncancel = dialog.onclose = null;
    cleanupPairing();
    cleanup?.();
    cancel();
  };
  dialog.onclose = () => { if (!dialog.open) finish?.(); };
  dialog.oncancel = () => pending?.abort();
  find("#wallet-close").onclick = () => {
    dialog.close();
    finish?.();
  };
}

window.addEventListener("pagehide", () => {
  dialog.close();
  finish?.();
});
