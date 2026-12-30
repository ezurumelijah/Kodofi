import test from "node:test";
import assert from "node:assert/strict";
import { entropyToMnemonic } from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english.js";
import { checkPhrase, phraseVault, changeBackupPassword, newPhrase } from "../src/mnemonic.ts";
import { createVault, unlockVault, VaultError } from "../src/vault.ts";

test("the all-zero BIP39 test vector reproduces the same three public addresses", async () => {
  const words = entropyToMnemonic(new Uint8Array(16), wordlist);
  const password = crypto.randomUUID();
  const { accounts, backup } = await phraseVault(words, password);
  assert.deepEqual(accounts, {
    sepolia: "0x9858EfFD232B4033E47d90003D41EC34EcaEda94",
    devnet: "HAgk14JpMQLgt6rVgv7cBQFJWFto5Dqxi472uT3DKpqk",
    signet: "tb1q6rz28mcfaxtmd6v789l9rrlrusdprr9pqcpvkl",
  });
  assert.deepEqual(await unlockVault(backup, password), accounts);
  assert.deepEqual(Object.keys(JSON.parse(backup)).sort(), ["data", "format", "iv", "salt"]);
  assert(!backup.includes(words) && !backup.includes(password));
  const again = await phraseVault("  " + words.split(" ").join("\n ") + " ", crypto.randomUUID());
  assert.deepEqual(again.accounts, accounts);
  assert.notEqual(again.backup, backup);
});

test("phrase checksum, length, language and generation options are enforced", () => {
  for (const n of [12, 24]) {
    const phrase = newPhrase(n);
    assert.equal(checkPhrase(phrase).split(" ").length, n);
  }
  for (const text of ["", "invalid ".repeat(12), wordlist[0].repeat(5), (wordlist[0] + " ").repeat(12),
    entropyToMnemonic(new Uint8Array(20), wordlist)]) {
    assert.throws(() => checkPhrase(text), VaultError);
  }
});

test("re-encrypting a legacy backup needs the old password, preserves addresses and leaves the original intact", async () => {
  const old = crypto.randomUUID();
  const next = crypto.randomUUID();
  const { backup, accounts } = await createVault(old);
  await assert.rejects(changeBackupPassword(backup, crypto.randomUUID(), next), VaultError);
  await assert.rejects(changeBackupPassword(backup, old, old), VaultError);
  const copy = await changeBackupPassword(backup, old, next);
  assert.deepEqual(await unlockVault(copy.backup, next), accounts);
  assert.deepEqual(await unlockVault(backup, old), accounts);
  await assert.rejects(unlockVault(copy.backup, old), VaultError);
});
