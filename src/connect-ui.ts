import { chains, networkName, isEvm, type Chain } from "./testnets.ts";
import { AccountChanged, connect, discoverEthereum, extensionChoices, isMetaMask, switchEvmNetwork, watchSolana, WrongNetwork,
  type Choice, type Connection, type Providers } from "./wallets.ts";
import { backupNotice } from "./wallet-reads.ts";
import { providers } from "./activity.ts";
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
const solanaPanel = find("#solana-mobile");
// Never forward location.href, fragments, names, recipients or transfer drafts.
const site = "https://ezurumelijah.github.io/Kodofi/";
const solana = site + "?connect=solana";
const browse = encodeURIComponent(solana) + "?ref=" + encodeURIComponent(site);
find<HTMLAnchorElement>("#phantom-open").href = "https://phantom.com/ul/browse/" + browse;
find<HTMLAnchorElement>("#solflare-open").href = "https://solflare.com/ul/v1/browse/" + browse;
const mobile = /Android|iPhone|iPod|iPad|Mobile/i.test(navigator.userAgent) ||
  (navigator.maxTouchPoints > 1 && /Macintosh/i.test(navigator.userAgent)) || matchMedia("(pointer: coarse)").matches;
const inApp = /MetaMask/i.test(navigator.userAgent);
const solanaApp = /Phantom|Solflare/i.test(navigator.userAgent);
let detected: (() => void) | undefined;
const discover = discoverEthereum(window, () => detected?.());
let finish: (() => void) | undefined;

// Only try a single unambiguous MetaMask provider after an explicit transfer
// action. Never open a permission prompt or switch networks during this check.
export function authorizedMetaMask(chain: Chain, changed: () => void, signal: AbortSignal) {
  if (!isEvm(chain)) return;
  const choices = extensionChoices(chain, window as Providers, discover);
  const [choice] = choices;
  if (choices.length !== 1 || !choice || !isMetaMask(choice)) return;
  return connect(chain, choice.providers, changed, signal, "authorized");
}

export function showMessage(text = "") {
  message.textContent = text;
  message.hidden = !text;
  if (text && dialog.open) message.scrollIntoView({ block: "nearest" });
}

export function chooseWallet(chain: Chain, changed: () => void, selected: (session: Connection) => void,
  invalidated: (session: Connection) => void, activeWallet?: Connection) {
  finish?.();
  const net = chains[chain];
  const devnet = chain === "devnet";
  const family = devnet ? "#solana" : "#metamask";
  const copy = find<HTMLButtonElement>(family + "-copy");
  const copyHint = find(family + "-fallback");
  const urlField = find<HTMLInputElement>(family + "-url");
  const metamask = site + (chain === "bnb" ? "?connect=bnb" : "?connect=metamask");
  launch.href = "https://link.metamask.io/dapp/" + metamask.slice("https://".length);
  urlField.value = devnet ? solana : metamask;
  const wallet = chain === "sepolia" ? "an Ethereum wallet such as MetaMask" : net.wallet;
  const lifetime = new AbortController();
  let pending: AbortController | undefined;
  let attempt = 0;
  let timer: number | undefined;
  let discoveryTimer: number | undefined;

  function busy(value: boolean) {
    for (const button of choices.querySelectorAll<HTMLButtonElement>("button")) button.disabled = value;
    mobilePanel.inert = solanaPanel.inert = value;
  }

  function cancel() {
    attempt++;
    clearTimeout(timer);
    pending?.abort();
    pending = undefined;
    busy(false);
    switchButton.onclick = null;
    switchButton.hidden = true;
    mobilePanel.hidden = solanaPanel.hidden = copyHint.hidden = urlField.hidden = true;
    options.replaceChildren();
    showMessage();
  }

  let displayed: Choice[] = [];
  function list(automatic = false) {
    if (activeWallet || !dialog.open || choices.hidden || lifetime.signal.aborted || (automatic && (pending || !switchButton.hidden))) return;
    const available = extensionChoices(chain, window as Providers, discover, !automatic);
    if (automatic && available.length === displayed.length && available.every((choice, i) => {
      const previous = displayed[i];
      return choice.name === previous?.name && choice.providers.ethereum === previous.providers.ethereum &&
        choice.providers.standard === previous.providers.standard && choice.providers.solflare === previous.providers.solflare &&
        choice.providers.phantom?.solana === previous.providers.phantom?.solana;
    })) return;
    displayed = available;
    cancel();
    const handoff = isEvm(chain) && mobile && !inApp && !available.some(isMetaMask);
    const openSolana = devnet && mobile && !solanaApp && !available.length;
    mobilePanel.hidden = !handoff;
    solanaPanel.hidden = !openSolana;
    find("#wallet-subtitle").textContent = openSolana ? "Open in a wallet"
      : handoff && !available.length ? "MetaMask mobile" : "Browser wallets";
    find("#wallet-help").textContent = openSolana
      ? "Choose an app below or paste the Kodofi link into its browser. Select Devnet and connect inside the app."
      : handoff ? "Open Kodofi in MetaMask, then tap MetaMask to connect on " + net.label + ". Stay in the app to use your wallet."
      : available.length
        ? "Select a wallet, then check its account request. Already authorized sites may reconnect without another prompt."
        : devnet && solanaApp ? "Unlock your wallet, enable Devnet and tap Check again. You can also reload this page."
        : inApp && isEvm(chain) ? "Waiting for MetaMask. Unlock your account, then tap Check again or reload this page."
        : mobile ? "Open Kodofi in " + wallet + "’s browser, unlock your account and check again."
        : "No compatible extension detected. Enable " + wallet + " for this site, unlock it and check again.";
    for (const choice of available) {
      const button = element("button", "extension-option");
      const label = element("span", "", choice.name);
      if (devnet) label.append(element("small", "", choice.readOnly ? "Read only · Balance and receive" : "Devnet · Send and receive"));
      button.append(label, icon("chevron"));
      button.onclick = () => void request(choice, false);
      options.append(button);
    }
  }

  async function request(choice: Choice, switching: boolean) {
    const current = ++attempt;
    const gate = pending = new AbortController();
    const active = () => dialog.open && current === attempt && !gate.signal.aborted && !choices.hidden;
    const eth = isEvm(chain) ? choice.providers.ethereum : undefined;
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
      if (switching && eth && isEvm(chain)) {
        await switchEvmNetwork(eth, chain);
        if (!active()) return;
      }
      const session = await connect(chain, choice.providers, changed, gate.signal);
      if (!active()) { session.release(); return; }
      dialog.close();
      selected(session);
    } catch (reason) {
      if (!active()) return;
      const code = (reason as { code?: unknown } | null)?.code;
      if (reason instanceof WrongNetwork && eth && isEvm(chain)) {
        switchButton.textContent = "Switch to " + net.label;
        switchButton.hidden = false;
        switchButton.onclick = () => void request(choice, true);
        showMessage("This wallet is on another network. Switch to " + net.label + " here or select it in your wallet, then reconnect.");
      } else if (devnet && reason instanceof WrongNetwork) showMessage("Select a Devnet account with transaction signing enabled, then reconnect.");
      else if (reason instanceof AccountChanged) showMessage("Wallet account changed. Select the account again to connect.");
      else if (code === 4001) showMessage("Request declined. Choose a wallet when ready.");
      else if (code === 4100) showMessage(switching
        ? "Unlock " + choice.name + " and select " + net.label + " in the wallet, then tap the wallet name here to connect."
        : "Unlock " + choice.name + " and allow this site to connect, then try again.");
      else if (code === 4902 && isEvm(chain)) showMessage("Enable test networks and select " + net.label + " in " + choice.name + ", then reconnect.");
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
  const sources = [...new Set([net.service, providers[chain]])].join(" and ");
  find("#wallet-data").textContent = "Wallet checks your public balances and activity with " + sources +
    "." + backupNotice(chain) + " Balances refresh across connected networks while Wallet is open.";
  find("#wallet-network").replaceChildren(icon(net.asset, "coin"), element("strong", "", networkName(chain)),
    element("span", "", "Test " + net.asset));
  choices.hidden = false;
  refresh.onclick = () => list();
  copy.onclick = async () => {
    const version = attempt;
    try {
      await navigator.clipboard.writeText(urlField.value);
      if (version !== attempt || !dialog.open) return;
      copyHint.textContent = devnet ? "Copied. Paste the link in the browser inside Phantom or Solflare."
        : "Copied. Paste the link in MetaMask’s browser, then tap MetaMask.";
    } catch {
      if (version !== attempt || !dialog.open) return;
      copyHint.textContent = devnet ? "Copy the link below and paste it in your wallet’s browser."
        : "Copy this link and paste it in MetaMask’s browser.";
      urlField.hidden = false;
      urlField.select();
    }
    copyHint.hidden = false;
  };
  dialog.showModal();
  list();
  if (!activeWallet && (isEvm(chain) || devnet)) {
    // The in-app webview can inject its provider after this dialog has opened.
    const rescan = () => {
      clearTimeout(discoveryTimer);
      discoveryTimer = window.setTimeout(() => list(true), 50);
    };
    if (devnet) watchSolana(rescan, lifetime.signal);
    else {
      detected = rescan;
      window.addEventListener("ethereum#initialized", rescan, { signal: lifetime.signal });
    }
    window.addEventListener("pageshow", rescan, { signal: lifetime.signal });
    document.addEventListener("visibilitychange", rescan, { signal: lifetime.signal });
    if (devnet ? !displayed.some(choice => choice.providers.standard) : !displayed.some(isMetaMask)) {
      const probe = window.setInterval(() => list(true), 500);
      const stop = window.setTimeout(() => clearInterval(probe), 8000);
      lifetime.signal.addEventListener("abort", () => { clearInterval(probe); clearTimeout(stop); }, { once: true });
    }
  }
  const cleanup = activeWallet ? undefined : setupLocal(chain, changed, selected, showMessage);
  const cleanupPairing = pairingChooser(chain, activeWallet, selected, invalidated, showMessage);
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
