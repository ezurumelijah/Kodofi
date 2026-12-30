import { chains, type Chain } from "./testnets.ts";
import { downloadText, element, find } from "./ui.ts";
import { backupLimit, createVault, readVaults, saveVault, unlockVault, VaultError, type Addresses } from "./vault.ts";
import { idleLimit, localConnection } from "./local-wallet.ts";
import type { Connection } from "./wallets.ts";

const dialog = find<HTMLDialogElement>("#wallet-dialog");
const options = find("#local-options");
const choices = find("#wallet-choices");
const form = find<HTMLFormElement>("#local-form");
const ready = find("#local-ready");
const title = find("#wallet-title");
const open = find<HTMLButtonElement>("#local-open");
const restore = find<HTMLButtonElement>("#local-restore");
const download = find<HTMLButtonElement>("#local-backup");
const submit = find<HTMLButtonElement>("#local-submit");
const password = find<HTMLInputElement>("#local-password");
const confirm = find<HTMLInputElement>("#local-confirm");
const file = find<HTMLInputElement>("#local-file");
const addresses = find("#local-addresses");
const use = find<HTMLButtonElement>("#local-use");
const picker = find<HTMLSelectElement>("#local-account");
const add = find<HTMLButtonElement>("#local-add");
let account = 1;
const saveFile = (backup: string) => downloadText("Kodofi-test-wallet-" + account + ".json", backup, "application/json");

export function setupLocal(chain: Chain, locked: () => void, selected: (session: Connection) => void,
  message: (text?: string) => void) {
  let cancelled = false;
  let timer: number | undefined;
  let deadline = 0;
  const current = () => dialog.open && !cancelled;
  function fresh() {
    if (!current()) return false;
    if (Date.now() < deadline) return true;
    form.reset();
    dialog.close();
    return false;
  }
  function visibility() {
    if (form.hidden && ready.hidden) return;
    if (document.hidden) password.value = confirm.value = "";
    else fresh();
  }
  document.addEventListener("visibilitychange", visibility);
  const expire = () => {
    deadline = Date.now() + idleLimit;
    clearTimeout(timer);
    timer = window.setTimeout(() => { if (current()) dialog.close(); }, idleLimit);
  };

  function reset() {
    clearTimeout(timer);
    options.hidden = form.hidden = ready.hidden = true;
    choices.hidden = false;
    title.textContent = "Connect wallet";
    addresses.replaceChildren();
    form.reset();
    form.onsubmit = null;
    form.oninput = null;
    use.onclick = null;
    find("#local-download").onclick = null;
    message();
  }

  function connect(accounts: Addresses, backup: string) {
    if (!fresh()) return;
    const session = localConnection(chain, accounts, backup, locked);
    session.account = account;
    dialog.close();
    selected(session);
  }

  function preview(accounts: Addresses, backup: string, created: boolean) {
    form.hidden = true;
    ready.hidden = false;
    title.textContent = created ? "Test wallet created" : "Test wallet restored";
    find("#local-result").textContent = "Account " + account + " · This backup covers only these three addresses. Keep your backup and password separately.";
    for (const key of Object.keys(chains) as Chain[]) {
      const net = chains[key];
      addresses.append(element("strong", "", net.name + " " + net.label), element("code", "", accounts[key]));
    }
    const button = find<HTMLButtonElement>("#local-download");
    button.onclick = () => { if (fresh()) saveFile(backup); };
    use.textContent = "Use on " + chains[chain].label;
    use.onclick = () => connect(accounts, backup);
    button.focus();
    expire();
  }

  function start(mode: "create" | "restore" | "unlock", stored?: string) {
    const creating = mode === "create";
    const restoring = mode === "restore";
    message();
    form.reset();
    choices.hidden = true;
    form.hidden = false;
    title.textContent = submit.textContent = creating ? "Create test wallet" : restoring ? "Restore test wallet" : "Unlock account " + account;
    find("#local-intro").textContent = creating
      ? "Generate fresh Ethereum, Solana and Bitcoin test addresses in this browser. Choose a unique password of at least 12 characters."
      : restoring ? "Choose your encrypted Kodofi JSON file and enter its original password."
      : "Enter your Kodofi test wallet password to use " + chains[chain].label + ". Locks after 5 minutes of inactivity.";
    find("#local-caution").textContent = "Unaudited. Test funds only. Never enter a seed phrase. Recovery requires your backup and password. There is no password reset.";
    find("#local-confirm-wrap").hidden = !creating;
    find("#local-file-wrap").hidden = !restoring;
    file.required = restoring;
    confirm.required = creating;
    password.autocomplete = creating ? "new-password" : "off";
    submit.disabled = false;
    find<HTMLButtonElement>("#local-back").disabled = false;
    (restoring ? file : password).focus();
    expire();
    form.oninput = () => { if (fresh()) expire(); };
    form.onsubmit = async event => {
      event.preventDefault();
      if (form.hidden || submit.disabled || !fresh()) return;
      const secret = password.value;
      const same = secret === confirm.value;
      password.value = confirm.value = "";
      const selectedFile = file.files?.[0];
      submit.disabled = true;
      find<HTMLButtonElement>("#local-back").disabled = true;
      try {
        if (creating && !same) throw new VaultError("Passwords did not match. Enter both again.");
        if (restoring && (!selectedFile || selectedFile.size > backupLimit)) {
          throw new VaultError("Choose a Kodofi encrypted backup file.");
        }
        message(creating ? "Creating your wallet…" : "Checking the password…");
        if (stored) {
          const accounts = await unlockVault(stored, secret);
          connect(accounts, stored);
          return;
        }
        const text = restoring ? await selectedFile!.text() : "";
        const { backup, accounts } = restoring ? { backup: text, accounts: await unlockVault(text, secret) }
          : await createVault(secret);
        if (!fresh()) return;
        const number = await saveVault(backup);
        if (!fresh()) return;
        account = number;
        form.reset();
        message();
        preview(accounts, backup, creating);
      } catch (error) {
        if (!current()) return;
        message(error instanceof VaultError ? error.message : "Could not open the wallet. Check browser support for local storage and Web Crypto.");
        password.focus();
      } finally {
        if (current()) {
          submit.disabled = false;
          find<HTMLButtonElement>("#local-back").disabled = false;
        }
      }
    };
  }

  reset();
  find("#local-back").onclick = () => {
    reset();
    options.hidden = false;
    open.focus();
  };
  async function load() {
    try {
      if (!globalThis.crypto?.subtle) throw new Error();
      const wallets = await readVaults();
      if (!current()) return;
      options.hidden = false;
      const saved = wallets.length > 0;
      find("#local-help").textContent = saved ? "Each account has its own password and backup."
        : "No extension needed. Create a wallet for test funds in this browser.";
      picker.hidden = add.hidden = download.hidden = !saved;
      picker.replaceChildren(...wallets.map((_, i) => new Option("Account " + (i + 1), String(i + 1))));
      if (account > wallets.length) account = 1;
      picker.value = String(account);
      picker.onchange = () => { account = Number(picker.value); };
      open.textContent = saved ? "Unlock test wallet" : "Create test wallet";
      open.onclick = () => saved ? start("unlock", wallets[account - 1]!) : start("create");
      add.onclick = () => start("create");
      restore.onclick = () => start("restore");
      download.onclick = saved ? () => saveFile(wallets[account - 1]!) : null;
    } catch {
      if (current()) message("Local wallet unavailable. Use HTTPS and allow browser storage, or connect an extension.");
    }
  }
  void load();
  return () => {
    cancelled = true;
    document.removeEventListener("visibilitychange", visibility);
    reset();
    picker.onchange = add.onclick = open.onclick = restore.onclick = download.onclick = null;
  };
}
