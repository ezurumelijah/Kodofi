import type { PairingClient } from "./walletconnect.ts";

// esbuild replaces this public identifier. No private API key belongs in the client.
declare const WALLETCONNECT_PROJECT_ID: string;
export const projectId = WALLETCONNECT_PROJECT_ID;

function memoryStorage() {
  const data = new Map<string, unknown>();
  return {
    async getKeys() { return Array.from(data.keys()); },
    async getEntries<T>() { return Array.from(data.entries()) as [string, T][]; },
    async getItem<T>(key: string) { return data.get(key) as T | undefined; },
    async setItem<T>(key: string, value: T) { data.set(key, value); },
    async removeItem(key: string) { data.delete(key); },
  };
}

let ready: Promise<PairingClient> | undefined;

async function start(id: string): Promise<PairingClient> {
  // The optional SDK is bundled locally and requested only on an explicit tap.
  const moduleUrl = new URL("walletconnect.js", location.href);
  const { SignClient } = await import(moduleUrl.href);
  return SignClient.init({
    projectId: id, logger: "silent", telemetryEnabled: false, storage: memoryStorage(),
    customStoragePrefix: "kodofi",
    metadata: {
      name: "Kodofi", description: "Multichain crypto wallet · Ethereum Sepolia, BNB Smart Chain Testnet and Solana Devnet",
      url: location.origin + location.pathname,
      icons: [new URL("kodofi.svg", location.href).href],
    },
  });
}

export function relay(id: string) {
  if (!/^[a-f0-9]{32}$/i.test(id) || !window.isSecureContext || !/^https?:$/.test(location.protocol)) {
    throw new Error("WalletConnect requires a configured HTTPS deployment or localhost.");
  }
  return ready ??= start(id).catch(error => {
    ready = undefined;
    throw error;
  });
}
