import { base64 } from "@scure/base";
import { p2wpkh } from "@scure/btc-signer/payment.js";
import { pubECDSA, randomPrivateKeyBytes, TEST_NETWORK } from "@scure/btc-signer/utils.js";
import { createKeyPairSignerFromPrivateKeyBytes } from "@solana/kit";
import { addr } from "micro-eth-signer";
import type { Chain } from "./testnets.ts";

const format = "kodofi-testnet-v1";
const encoder = new TextEncoder();
const additionalData = encoder.encode(format);
export const backupLimit = 1024;
export type Addresses = Readonly<Record<Exclude<Chain, "bnb">, string>>;

export class VaultError extends Error {}

function decode(text: unknown, size: number) {
  if (typeof text !== "string") throw new VaultError("Invalid backup.");
  const bytes = new Uint8Array(base64.decode(text));
  if (bytes.length !== size || base64.encode(bytes) !== text) throw new VaultError("Invalid backup.");
  return bytes;
}

// The version fixes the algorithm and work factor. No user-supplied KDF settings.
function parseBackup(text: string) {
  if (text.length > backupLimit) throw new VaultError("File is too large.");
  const data = JSON.parse(text);
  if (data?.format !== format || Object.keys(data).sort().join() !== "data,format,iv,salt") {
    throw new VaultError("Unexpected backup format.");
  }
  return { salt: decode(data.salt, 16), iv: decode(data.iv, 12), data: decode(data.data, 112) };
}

async function derive(password: string, salt: Uint8Array<ArrayBuffer>) {
  if (password.trim().length < 12 || password.length > 256) throw new VaultError("Use a password of 12 to 256 characters.");
  const bytes = encoder.encode(password);
  try {
    const material = await crypto.subtle.importKey("raw", bytes, "PBKDF2", false, ["deriveKey"]);
    return await crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: 600_000, hash: "SHA-256" },
      material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  } finally {
    bytes.fill(0);
  }
}

async function addresses(keys: Uint8Array): Promise<Addresses> {
  const solana = await createKeyPairSignerFromPrivateKeyBytes(keys.subarray(32, 64), false);
  return Object.freeze({
    sepolia: addr.fromPrivateKey(keys.subarray(0, 32)),
    devnet: solana.address,
    signet: p2wpkh(pubECDSA(keys.subarray(64)), TEST_NETWORK).address,
  });
}

// Shared envelope for both the in-browser generator and the offline tool.
// The caller owns the 3 x 32-byte buffer and clears it in a finally block.
export async function sealVault(password: string, secrets: Uint8Array<ArrayBuffer>) {
  if (secrets.length !== 96) throw new VaultError("Invalid test wallet.");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await derive(password, salt);
  const accounts = await addresses(secrets);
  const sealed = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData }, key, secrets);
  const backup = JSON.stringify({ format, salt: base64.encode(salt), iv: base64.encode(iv),
    data: base64.encode(new Uint8Array(sealed)) });
  return { accounts, backup };
}

export async function createVault(password: string) {
  // The normal browser flow still creates three independent secrets.
  const secrets = new Uint8Array(96);
  try {
    for (const offset of [0, 64]) {
      const bytes = randomPrivateKeyBytes();
      secrets.set(bytes, offset);
      bytes.fill(0);
    }
    crypto.getRandomValues(secrets.subarray(32, 64));
    return await sealVault(password, secrets);
  } finally {
    secrets.fill(0);
  }
}

export async function withVault<T>(backup: string, password: string, use: (keys: Uint8Array<ArrayBuffer>) => Promise<T>) {
  let plain: Uint8Array<ArrayBuffer>;
  try {
    const { salt, iv, data } = parseBackup(backup);
    const key = await derive(password, salt);
    plain = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv, additionalData }, key, data));
  } catch {
    throw new VaultError("Could not unlock. Check the password and the Kodofi backup file.");
  }
  try {
    return await use(plain);
  } finally {
    plain.fill(0);
  }
}

export function unlockVault(backup: string, password: string) {
  return withVault(backup, password, addresses);
}

// Compare the encrypted envelopes after the supplied backup has unlocked.
// Account numbers and file names can change between browsers.
export function backupIndex(wallets: string[], backup: string) {
  const expected = JSON.parse(backup);
  return wallets.findIndex(text => {
    const item = JSON.parse(text);
    return item.format === expected.format && item.iv === expected.iv &&
      item.salt === expected.salt && item.data === expected.data;
  });
}

// Keep the v1.0 record and backup format intact. Allocate the next account
// inside the write transaction so two open tabs cannot overwrite each other.
function storage(backup?: string) {
  return new Promise<string[]>((resolve, reject) => {
    const request = indexedDB.open("kodofi-test-wallet", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("wallet");
    let blocked = false;
    request.onerror = request.onblocked = () => {
      blocked = true;
      reject(new VaultError("Wallet storage is unavailable in this browser."));
    };
    request.onsuccess = () => {
      const db = request.result;
      if (blocked) { db.close(); return; }
      try {
        const tx = db.transaction("wallet", backup ? "readwrite" : "readonly");
        const store = tx.objectStore("wallet");
        const read = store.getAll();
        let list: string[] = [];
        let problem = "Could not access local wallet storage.";
        read.onsuccess = () => {
          list = read.result;
          if (!backup) return;
          try {
            if (backupIndex(list, backup) !== -1) {
              problem = "This backup already exists. Select its account to unlock it.";
              tx.abort();
              return;
            }
            const key = list.length ? format + "-" + String(list.length).padStart(8, "0") : format;
            store.add(backup, key);
            list.push(backup);
          } catch { tx.abort(); }
        };
        tx.oncomplete = () => resolve(list);
        tx.onabort = () => reject(new VaultError(problem));
      } catch { reject(new VaultError("Wallet storage is unavailable in this browser.")); }
      finally { db.close(); }
    };
  });
}

export const readVaults = () => storage();
export const saveVault = async (backup: string) => (await storage(backup)).length;
