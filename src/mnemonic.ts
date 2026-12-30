import { HDKey } from "@scure/bip32";
import { generateMnemonic, mnemonicToSeedWebcrypto, validateMnemonic } from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english.js";
import { HDKey as EdKey } from "micro-key-producer/slip10.js";
import { sealVault, VaultError, withVault } from "./vault.ts";

// Used only in the offline tool. One fixed test account per network, no
// additional BIP39 passphrase. The password protects only the JSON envelope.
export function newPhrase(size: 12 | 24) {
  return generateMnemonic(wordlist, size === 12 ? 128 : 256);
}

export function checkPhrase(input: string) {
  const words = input.normalize("NFKD").trim().split(/\s+/);
  const phrase = words.join(" ");
  if (![12, 24].includes(words.length) || !validateMnemonic(phrase, wordlist)) {
    throw new VaultError("Check the order and spelling of all 12 or 24 English words.");
  }
  return phrase;
}

function copyChild(root: HDKey, path: string, target: Uint8Array, offset: number) {
  const child = root.derive(path);
  const key = child.privateKey;
  try {
    if (!key) throw new VaultError("Could not derive this account.");
    target.set(key, offset);
  } finally {
    key?.fill(0);
    child.wipePrivateData();
  }
}

export async function phraseVault(input: string, password: string) {
  const seed = await mnemonicToSeedWebcrypto(checkPhrase(input));
  const keys = new Uint8Array(96);
  let root: HDKey | undefined;
  let sol: EdKey | undefined;
  let child: EdKey | undefined;
  try {
    root = HDKey.fromMasterSeed(seed);
    copyChild(root, "m/44'/60'/0'/0/0", keys, 0);
    copyChild(root, "m/84'/1'/0'/0/0", keys, 64);
    sol = EdKey.fromMasterSeed(seed);
    child = sol.derive("m/44'/501'/0'/0'");
    keys.set(child.privateKey, 32);
    return await sealVault(password, keys);
  } finally {
    seed.fill(0);
    keys.fill(0);
    root?.wipePrivateData();
    for (const node of [sol, child]) {
      node?.privateKey.fill(0);
      node?.chainCode.fill(0);
    }
  }
}

export async function changeBackupPassword(text: string, current: string, replacement: string) {
  if (current === replacement) throw new VaultError("Choose a different password for the copy.");
  return withVault(text, current, keys => sealVault(replacement, keys));
}
