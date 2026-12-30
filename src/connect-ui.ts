import { chains, type Chain } from "./testnets.ts";
import { connect, discoverEthereum, extensionChoices, switchToSepolia, WrongNetwork,
  type Choice, type Connection, type Providers } from "./wallets.ts";
import { element, find, icon } from "./ui.ts";

const dialog = find<HTMLDialogElement>("#wallet-dialog");
const choices = find("#wallet-choices");
const message = find("#wallet-message");
const options = find("#wallet-options");
const switchButton = find<HTMLButtonElement>("#wallet-switch");
const refresh = find<HTMLButtonElement>("#wallet-refresh");
const discover = discoverEthereum(window);

export function showMessage(text = "") {
  message.textContent = text;
  message.hidden = !text;
}

export function chooseWallet(chain: Chain, changed: () => void, selected: (session: Connection) => void) {
  const net = chains[chain];
  const wallet = chain === "sepolia" ? "an Ethereum wallet such as MetaMask" : net.wallet;
  let attempt = 0;
  let timer: number | undefined;

  function cancel() {
    attempt++;
    clearTimeout(timer);
    switchButton.onclick = null;
    options.replaceChildren();
    showMessage();
  }

  function list() {
    cancel();
    refresh.disabled = false;
    switchButton.hidden = true;
    const available = extensionChoices(chain, window as Providers, discover);
    find("#wallet-help").textContent = available.length
      ? "Select a wallet, then check its account request. Already authorized sites may reconnect without another prompt."
      : "No compatible extension detected. Open this site in a browser with " + wallet +
        " enabled, or use its in-app browser on mobile. Unlock the wallet and check again.";
    for (const choice of available) {
      const button = element("button", "extension-option");
      button.append(element("span", "", choice.name), icon("chevron"));
      button.onclick = () => void request(choice, false);
      options.append(button);
    }
  }

  async function request(choice: Choice, switching: boolean) {
    const current = ++attempt;
    const active = () => dialog.open && current === attempt && !choices.hidden;
    const eth = choice.providers.ethereum;
    for (const button of dialog.querySelectorAll<HTMLButtonElement>("#wallet-choices button")) button.disabled = true;
    const unlock = () => {
      for (const button of dialog.querySelectorAll<HTMLButtonElement>("#wallet-choices button")) button.disabled = false;
    };
    showMessage(switching ? "Confirm the network switch in your wallet." : "Check " + choice.name + " for a connection request.");
    timer = window.setTimeout(() => {
      if (!active()) return;
      attempt++;
      unlock();
      showMessage("Still waiting. Open your wallet to resolve any pending request before retrying.");
    }, 60_000);
    try {
      if (switching && eth) {
        await switchToSepolia(eth);
        if (!active()) return;
      }
      const session = await connect(chain, choice.providers, changed);
      if (!active()) { session.release(); return; }
      unlock();
      dialog.close();
      selected(session);
    } catch (reason) {
      if (!active()) return;
      unlock();
      const code = (reason as { code?: unknown } | null)?.code;
      if (reason instanceof WrongNetwork && eth && chain === "sepolia") {
        switchButton.hidden = false;
        switchButton.onclick = () => void request(choice, true);
        showMessage("This wallet is on another network. Switch to Sepolia here or select it in your wallet, then reconnect.");
      } else if (code === 4001) showMessage("Request declined. Choose a wallet when ready.");
      else if (code === -32002) showMessage("A request is already open. Unlock your extension and review its pending requests.");
      else showMessage("Open " + choice.name + ", select " + net.label + " and unlock the account. Check again to retry.");
    } finally {
      if (attempt === current) clearTimeout(timer);
    }
  }

  find("#wallet-title").textContent = "Connect wallet";
  find("#wallet-network").replaceChildren(icon(net.asset, "coin"), element("strong", "", net.name + " " + net.label),
    element("span", "", "Test " + net.asset));
  choices.hidden = false;
  refresh.onclick = list;
  dialog.onclose = () => {
    cancel();
    for (const button of dialog.querySelectorAll<HTMLButtonElement>("#wallet-choices button")) button.disabled = false;
  };
  find("#wallet-close").onclick = () => dialog.close();
  dialog.showModal();
  list();
}
