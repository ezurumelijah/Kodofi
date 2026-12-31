import type { PairingClient } from "./walletconnect.ts";

// esbuild replaces this public identifier. No private API key belongs in the client.
declare const WALLETCONNECT_PROJECT_ID: string;
declare const WALLETCONNECT_INTEGRITY: string;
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

type Client = { init(options: ReturnType<typeof clientOptions>): Promise<PairingClient> };
let sdk: Client | undefined;

// Keep the SDK off the initial page. The browser checks the downloaded bytes
// before executing them. The bundle attaches its export to its own script tag.
function loadClient(): Promise<Client> {
  if (sdk) return Promise.resolve(sdk);
  return new Promise((resolve, reject) => {
    const script: HTMLScriptElement & { signClient?: Client } = document.createElement("script");
    script.src = new URL("walletconnect.js", location.href).href;
    script.integrity = WALLETCONNECT_INTEGRITY;
    script.onload = script.onerror = () => {
      script.remove();
      if (!script.signClient) return reject(new Error("WalletConnect SDK unavailable."));
      sdk = script.signClient;
      resolve(sdk);
    };
    document.head.append(script);
  });
}

function clientOptions(id: string) {
  return {
    projectId: id, logger: "silent", telemetryEnabled: false, storage: memoryStorage(),
    customStoragePrefix: "kodofi",
    metadata: {
      name: "Kodofi", description: "Multichain crypto wallet · Ethereum Sepolia, BNB Smart Chain Testnet and Solana Devnet",
      url: location.origin + location.pathname,
      icons: [new URL("kodofi.svg", location.href).href],
    },
  };
}

async function start(id: string): Promise<PairingClient> {
  const client = await loadClient();
  return client.init(clientOptions(id));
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
