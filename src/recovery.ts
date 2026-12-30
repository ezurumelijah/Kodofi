import { changeBackupPassword, checkPhrase, newPhrase, phraseVault } from "./mnemonic.ts";
import { backupLimit, VaultError } from "./vault.ts";
import { downloadText, element, find } from "./ui.ts";

// No entry points on the hosted origin, including when embedded in a frame.
if (location.protocol === "file:" && window.top === window.self && globalThis.crypto?.subtle) {
  start();
}

function start() {
  const template = find<HTMLTemplateElement>("#local-only");
  template.replaceWith(template.content);
  const phrase = find<HTMLTextAreaElement>("#phrase");
  const file = find<HTMLInputElement>("#source");
  const current = find<HTMLInputElement>("#current");
  const password = find<HTMLInputElement>("#password");
  const confirm = find<HTMLInputElement>("#confirm");
  const seal = find<HTMLButtonElement>("#seal");
  const words = find("#words");
  const error = find("#error");
  let expected = "";
  let backup = "";
  let timer: number | undefined;
  let revision = 0;

  function schedule() {
    window.clearTimeout(timer);
    if (find("#choose").hidden) timer = window.setTimeout(reset, 300_000);
  }

  function show(step: "choose" | "record" | "edit" | "ready") {
    for (const section of document.querySelectorAll("section")) section.hidden = section.id !== step;
    find("#reset").hidden = step === "choose";
    error.textContent = "";
    schedule();
  }

  function clearInputs() {
    for (const input of [phrase, file, current, password, confirm]) input.value = "";
    words.replaceChildren();
    expected = "";
  }

  function reset() {
    revision++;
    clearInputs();
    backup = "";
    seal.disabled = false;
    for (const address of document.querySelectorAll("dd")) address.textContent = "";
    show("choose");
  }

  function edit(fromFile: boolean) {
    find("#from-words").hidden = fromFile;
    find("#from-file").hidden = !fromFile;
    find("#prompt").textContent = expected ? "Re-enter every word in order to verify your copy" :
      "Enter your 12 or 24 Kodofi test words in order";
    show("edit");
    (fromFile ? file : phrase).focus();
  }

  find("#generate").onclick = () => {
    expected = newPhrase(find<HTMLSelectElement>("#size").value === "24" ? 24 : 12);
    words.replaceChildren(...expected.split(" ").map(word => element("li", "", word)));
    show("record");
  };
  find("#recorded").onclick = () => {
    words.replaceChildren();
    edit(false);
  };
  find("#restore").onclick = () => edit(false);
  find("#change").onclick = () => edit(true);
  find("#reset").onclick = reset;
  find("#download").onclick = () => {
    if (backup) downloadText("Kodofi-test-wallet-offline.json", backup, "application/json");
  };

  seal.onclick = async () => {
    const attempt = ++revision;
    error.textContent = "";
    seal.disabled = true;
    try {
      const replacement = password.value;
      if (replacement.trim().length < 12) throw new VaultError("Use at least 12 characters for the new password.");
      if (replacement !== confirm.value) throw new VaultError("The new passwords must match.");
      let result;
      if (find("#from-words").hidden) {
        const source = file.files?.[0];
        if (!source || source.size > backupLimit) throw new VaultError("Select a Kodofi encrypted JSON backup.");
        const data = await source.text();
        if (attempt !== revision) return;
        const old = current.value;
        clearInputs();
        result = await changeBackupPassword(data, old, replacement);
      } else {
        const input = checkPhrase(phrase.value);
        if (expected && expected !== input) throw new VaultError("These words do not match the new phrase. Check your copy.");
        clearInputs();
        result = await phraseVault(input, replacement);
      }
      if (attempt !== revision) return;
      clearInputs();
      backup = result.backup;
      for (const [network, address] of Object.entries(result.accounts)) find("#" + network).textContent = address;
      show("ready");
      find("#download").focus();
    } catch (e) {
      if (attempt !== revision) return;
      error.textContent = e instanceof VaultError ? e.message : "Could not prepare this backup. Check browser support and try again.";
      if (!find("#from-words").hidden && !expected) find("#prompt").textContent = "Enter your Kodofi test words in order";
    } finally {
      if (attempt === revision) seal.disabled = false;
    }
  };

  document.addEventListener("visibilitychange", () => { if (document.hidden) reset(); });
  window.addEventListener("pagehide", reset);
  window.addEventListener("pageshow", reset);
  for (const event of ["keydown", "pointerdown", "input"]) document.addEventListener(event, schedule);
  reset();
  find("#blocked").hidden = true;
  find("#tool").hidden = false;
}
