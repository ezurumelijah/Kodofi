import { addContact, readContacts, type Contact } from "./contacts.ts";
import { chains, type Chain } from "./testnets.ts";
import { find, element } from "./ui.ts";

const dialog = find<HTMLDialogElement>("#contacts-dialog");
const form = find<HTMLFormElement>("#contacts-form");
const name = find<HTMLInputElement>("#contact-name");
const address = find<HTMLInputElement>("#contact-address");
const message = find("#contacts-message");
const list = find("#contacts-list");

export function openContacts(chain: Chain, initial: string, signal: AbortSignal, choose: (address: string) => void) {
  const key = "kodofi-recipients-" + chain;
  let raw: string | null = null;
  let contacts: Contact[] = [];
  const cancel = () => dialog.close();
  signal.addEventListener("abort", cancel, { once: true });
  find("#contacts-close").onclick = cancel;
  dialog.onclose = () => {
    if (dialog.open) return;
    signal.removeEventListener("abort", cancel);
    form.reset();
    form.onsubmit = null;
    list.replaceChildren();
  };
  function store(next: Contact[]) {
    try {
      if (localStorage.getItem(key) !== raw) {
        message.textContent = "The address book changed. Close and reopen it to refresh.";
        return false;
      }
      const updated = JSON.stringify(next);
      if (next.length) localStorage.setItem(key, updated);
      else localStorage.removeItem(key);
      raw = next.length ? updated : null;
      contacts = next;
      render();
      return true;
    } catch {
      message.textContent = "Cannot save changes. Check your browser storage settings.";
      return false;
    }
  }
  function render() {
    list.replaceChildren(...contacts.map((item, index) => {
      const row = element("div", "row");
      const pick = element("button", "contact-pick");
      pick.append(element("strong", "", item.name), element("code", "", item.address));
      pick.onclick = () => {
        if (signal.aborted) return;
        dialog.close();
        choose(item.address);
      };
      const remove = element("button", "remove-contact", "Remove");
      remove.setAttribute("aria-label", "Remove " + item.name);
      remove.onclick = () => {
        if (remove.textContent === "Remove") {
          remove.textContent = "Confirm";
          remove.setAttribute("aria-label", "Confirm removal of " + item.name);
          return;
        }
        if (store(contacts.filter((_, i) => i !== index))) message.textContent = "Recipient removed.";
      };
      row.append(pick, remove);
      return row;
    }));
  }
  form.reset();
  form.hidden = false;
  address.value = initial;
  message.textContent = "";
  find("#contacts-help").textContent = chains[chain].label + " only. Select a recipient to fill the address. Names and public addresses are saved unencrypted in this browser.";
  try {
    raw = localStorage.getItem(key);
    contacts = readContacts(chain, raw);
    render();
  } catch {
    form.hidden = true;
    list.replaceChildren(element("p", "", "Cannot load saved recipients. Check your browser storage."));
  }
  form.onsubmit = event => {
    event.preventDefault();
    if (signal.aborted || form.hidden) return;
    try {
      const next = addContact(chain, contacts, name.value, address.value);
      if (!store(next)) return;
      form.reset();
      message.textContent = "Saved. Select the recipient above to use this address.";
      list.lastElementChild?.querySelector("button")?.focus();
    } catch (error) {
      message.textContent = (error as Error).message;
    }
  };
  dialog.showModal();
}
