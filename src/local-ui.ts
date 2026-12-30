import { chains, type Chain } from "./testnets.ts";
import { downloadText, element, find, icon } from "./ui.ts";
import { backupIndex, backupLimit, createVault, readVaults, saveVault, unlockVault, VaultError, type Addresses } from "./vault.ts";
import { idleLimit, localConnection } from "./local-wallet.ts";
import type { Connection } from "./wallets.ts";

const dialog = find<HTMLDialogElement>("#wallet-dialog");
const options = find("#local-options");
if (location.protocol === "file:") {
  const link = find<HTMLAnchorElement>("#recovery-tool");
  link.href = "https://ezurumelijah.github.io/Kodofi/recovery.html";
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.textContent = "Get the offline tool from Kodofi online";
}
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
const result = find("#local-result");
const save = find<HTMLButtonElement>("#local-save");
const done = find<HTMLButtonElement>("#local-done");
const exportFile = find<HTMLButtonElement>("#local-download");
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
    result.textContent = "";
    form.reset();
    form.onsubmit = null;
    form.oninput = null;
    save.onclick = done.onclick = use.onclick = exportFile.onclick = null;
    message();
  }

  function connect(accounts: Addresses, backup: string) {
    if (!fresh()) return;
    const session = localConnection(chain, accounts, backup, locked);
    session.account = account;
    dialog.close();
    selected(session);
  }

  function displayAddresses(accounts: Addresses) {
    form.hidden = true;
    form.reset();
    message();
    ready.hidden = false;
    addresses.replaceChildren();
    for (const key of Object.keys(accounts) as (keyof Addresses)[]) {
      const net = chains[key];
      const label = element("strong", "flex", key === "sepolia" ? "Ethereum Sepolia & BNB Smart Chain Testnet" : net.name + " " + net.label);
      label.prepend(icon(net.asset, "coin"));
      addresses.append(label, element("code", "", accounts[key]));
    }
    expire();
  }

  function savedWallet(accounts: Addresses, backup: string, created: boolean) {
    displayAddresses(accounts);
    title.textContent = created ? "Test wallet created" : "Test wallet restored";
    result.textContent = "Account " + account + " · This backup covers only these three addresses. Keep your backup and password separately.";
    save.hidden = done.hidden = true;
    save.onclick = done.onclick = null;
    exportFile.hidden = use.hidden = false;
    exportFile.onclick = () => { if (fresh()) saveFile(backup); };
    use.textContent = "Use on " + chains[chain].label;
    use.onclick = () => connect(accounts, backup);
    exportFile.focus();
  }

  function preview(accounts: Addresses, backup: string, match: number) {
    displayAddresses(accounts);
    title.textContent = "Backup checked";
    result.textContent = match >= 0
      ? "This backup matches Account " + (match + 1) + " in this browser. Your account stays locked."
      : "This file opened successfully. Compare all three addresses with your records before restoring. Nothing has been saved.";
    exportFile.hidden = use.hidden = true;
    done.hidden = done.disabled = save.disabled = false;
    save.hidden = match >= 0;
    done.onclick = () => {
      reset();
      void load().then(() => { if (current()) restore.focus(); });
    };
    save.onclick = async () => {
      if (save.hidden || save.disabled || !fresh()) return;
      save.disabled = done.disabled = true;
      try {
        const number = await saveVault(backup);
        if (!fresh()) return;
        account = number;
        savedWallet(accounts, backup, false);
      } catch (error) {
        if (!fresh()) return;
        message(error instanceof VaultError ? error.message : "Could not save the account. Check your browser storage.");
        done.disabled = save.disabled = false;
      }
    };
    result.focus();
  }

  function start(mode: "create" | "restore" | "unlock", stored?: string) {
    const creating = mode === "create";
    const restoring = mode === "restore";
    message();
    form.reset();
    choices.hidden = true;
    form.hidden = false;
    title.textContent = submit.textContent = creating ? "Create test wallet" : restoring ? "Check backup" : "Unlock account " + account;
    find("#local-intro").textContent = creating
      ? "Generate an address shared by Ethereum and BNB testnets, plus Solana and Bitcoin test addresses in this browser. Choose a unique password of at least 12 characters."
      : restoring ? "Check your encrypted Kodofi JSON file and password on this device. Review the addresses before deciding whether to restore."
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
        if (restoring) {
          const backup = await selectedFile!.text();
          if (!fresh()) return;
          const accounts = await unlockVault(backup, secret);
          if (!fresh()) return;
          const match = backupIndex(await readVaults(), backup);
          if (fresh()) preview(accounts, backup, match);
          return;
        }
        const { backup, accounts } = await createVault(secret);
        if (!fresh()) return;
        const number = await saveVault(backup);
        if (!fresh()) return;
        account = number;
        savedWallet(accounts, backup, true);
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
