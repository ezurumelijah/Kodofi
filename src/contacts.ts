import { receiveAddress } from "./receive.ts";
import type { Chain } from "./testnets.ts";
import { usdc } from "./usdc.ts";

export type Contact = { name: string; address: string };

export function checkedContact(chain: Chain, name: string, value: string): Contact {
  const label = name.trim();
  if (!label || label.length > 32 || /[\p{Cc}\p{Cf}]/u.test(label)) throw new Error("Choose a name of 1 to 32 visible characters.");
  const address = receiveAddress(chain, value.trim());
  if ((chain === "sepolia" && address.toLowerCase() === usdc.sepolia.toLowerCase()) ||
    (chain === "devnet" && address === usdc.devnet)) throw new Error("Save a wallet address instead of the USDC contract or mint.");
  return { name: label, address };
}

export function addContact(chain: Chain, contacts: Contact[], name: string, value: string) {
  const contact = checkedContact(chain, name, value);
  const key = (value: string) => chain === "sepolia" || chain === "bnb" ? value.toLowerCase() : value;
  if (contacts.some(c => key(c.address) === key(contact.address))) throw new Error("This address is already saved.");
  if (contacts.some(c => c.name.toLowerCase() === contact.name.toLowerCase())) throw new Error("Choose another name on this network.");
  return [...contacts, contact];
}

export function readContacts(chain: Chain, raw: string | null): Contact[] {
  const list: unknown = JSON.parse(raw ?? "[]");
  if (!Array.isArray(list)) throw new Error();
  return list.map(({ name, address }) => checkedContact(chain, name, address));
}
