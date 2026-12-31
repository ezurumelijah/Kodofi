import { chains, isEvm, lookup, networkClient, publicId, type Chain, type Kind } from "./testnets.ts";
import { ethUsdc, solUsdc } from "./usdc.ts";

const backups = {
  sepolia: { endpoint: "https://sepolia.drpc.org", service: "dRPC" },
  bnb: { endpoint: "https://bsc-testnet.bnbchain.org", service: "BNB Chain backup" },
};

export function backupNotice(chain: Chain) {
  return isEvm(chain) ? " If unavailable, " + backups[chain].service + " can check balances and transactions." : "";
}

class TemporaryOutage extends Error {}
const methods = new Set(["eth_chainId", "eth_getBalance", "eth_getTransactionReceipt",
  "eth_getTransactionByHash", "eth_blockNumber", "eth_call"]);

// Restart the entire read on the backup, including the identity check. The
// caller cannot send an RPC payload or specify an endpoint through this API.
async function walletRead<T>(chain: Chain, signal: AbortSignal, request: typeof fetch,
  read: (signal: AbortSignal, fetcher: typeof fetch) => Promise<T>) {
  if (!isEvm(chain)) return { result: await read(signal, request), backup: "" };
  const timeout = AbortSignal.timeout(6500);
  const primary = AbortSignal.any([signal, timeout]);
  try {
    const result = await read(primary, async (url, init) => {
      let response: Response;
      try { response = await request(url, init); }
      catch (error) {
        if (error instanceof TypeError) throw new TemporaryOutage();
        throw error;
      }
      if ([408, 429, 500, 502, 503, 504].includes(response.status)) throw new TemporaryOutage();
      return response;
    });
    return { result, backup: "" };
  } catch (error) {
    signal.throwIfAborted();
    if (!(error instanceof TemporaryOutage) && !(timeout.aborted && error === timeout.reason)) throw error;
  }
  const backup = backups[chain];
  const result = await read(signal, (url, init) => {
    signal.throwIfAborted();
    if (url !== chains[chain].endpoint || init?.method !== "POST" ||
        typeof init.body !== "string" || !methods.has(JSON.parse(init.body).method)) {
      throw new Error("Unsupported backup request.");
    }
    return request(backup.endpoint, init);
  });
  return { result, backup: backup.service };
}

export function walletLookup(chain: Chain, kind: Kind, input: string, signal: AbortSignal, request = fetch) {
  return walletRead(chain, signal, request, (s, fetcher) => lookup(chain, kind, input, s, fetcher));
}

export function walletToken(chain: "sepolia" | "devnet", input: string, signal: AbortSignal, request = fetch) {
  return walletRead(chain, signal, request, async (s, fetcher) => {
    const owner = publicId(chain, "address", input);
    const { rpc } = await networkClient(chain, s, fetcher);
    return chain === "devnet" ? (await solUsdc(rpc, owner)).balance : ethUsdc(rpc, owner);
  });
}
