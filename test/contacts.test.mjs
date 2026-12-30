import { test } from "node:test";
import assert from "node:assert/strict";
import { addContact, readContacts } from "../src/contacts.ts";
import { chains } from "../src/testnets.ts";

test("saved recipients are validated by network, deduplicated and safe to reload", () => {
  const eth = "0x" + "a".repeat(40);
  const saved = addContact("sepolia", [], " Lab ", eth);
  assert.deepEqual(saved, [{ name: "Lab", address: eth }]);
  assert.deepEqual(readContacts("sepolia", JSON.stringify(saved)), saved);
  assert.throws(() => readContacts("devnet", JSON.stringify(saved)));
  assert.throws(() => addContact("sepolia", saved, "other", "0x" + "A".repeat(40)));
  assert.throws(() => addContact("sepolia", saved, "lab", "0x" + "b".repeat(40)));
  assert.throws(() => addContact("sepolia", [], "name\u202e", eth));
  for (const chain of Object.keys(chains)) assert.throws(() => addContact(chain, [], "Example", chains[chain].address));
  assert.deepEqual(readContacts("signet", null), []);
});
