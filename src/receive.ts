import { address, isOffCurveAddress } from "@solana/kit";
import { examples } from "./addresses.ts";
import { activityLimit, recentActivity, type Entry } from "./activity.ts";
import { chains, count, hex, lookup, networkClient, publicId, sepoliaId, type Chain } from "./testnets.ts";

export function receiveAddress(chain: Chain, input: string) {
  const id = publicId(chain, "address", input);
  const same = (other: string) => chain === "sepolia" ? other.toLowerCase() === id.toLowerCase() : other === id;
  if (same(chains[chain].address) || same(examples[chains[chain].asset]) || /^0x0{40}$/.test(id)
    || (chain === "devnet" && (id === "1".repeat(32) || isOffCurveAddress(address(id))))) {
    throw new Error("Choose a personal test account. Example and program addresses are unavailable.");
  }
  return id;
}

export function receiveUri(chain: Chain, input: string) {
  const id = receiveAddress(chain, input);
  if (chain === "sepolia") return "ethereum:" + id + "@" + BigInt(sepoliaId).toString();
  // Labels are advisory. These two URI formats cannot enforce a specific test network.
  if (chain === "devnet") return "solana:" + id + "?label=Devnet%20only&message=Test%20SOL%20only";
  return "bitcoin:" + id + "?label=Signet%20only&message=Test%20BTC%20only";
}

// Anchor the watch to a network height. Wall clocks and explorer timestamps
// cannot distinguish a delayed historical record from a newly included transfer.
export async function watchStart(chain: Chain, signal: AbortSignal, request: typeof fetch = fetch) {
  const { rpc, read } = await networkClient(chain, signal, request);
  if (chain === "sepolia") return count(Number(hex(await rpc("eth_blockNumber"))));
  if (chain === "devnet") return count(await rpc("getSlot", [{ commitment: "confirmed" }]));
  const height = (await (await read("/blocks/tip/height"))!.text()).trim();
  if (!/^\d+$/.test(height)) throw new Error("Unknown Signet height.");
  return count(Number(height));
}

export type Incoming = Readonly<{ id: string; amount: bigint; status: "Confirmed" | "Finalized" }>;

async function credit(entry: Entry, account: string, signal: AbortSignal, request: typeof fetch): Promise<Incoming | null> {
  const { chain, id, height, action, amount } = entry;
  if (chain === "signet") {
    // Esplora already supplied this transaction's full inputs, outputs and block height.
    return action === "Net credit" && amount && amount > 0n ? { id, amount, status: "Confirmed" } : null;
  }
  if (chain === "sepolia" && action !== "Received") return null;
  const record = await lookup(chain, "tx", id, signal, request);
  if (record.kind !== "tx" || record.status === "Failed") return null;
  const receipt = record.receipt;
  if (!receipt) throw new Error("Transaction details are not available yet.");
  if ("signature" in receipt) {
    const transfer = receipt.transfer;
    if (receipt.slot !== height) throw new Error("The transaction slot changed.");
    if (!transfer || transfer.token || transfer.to !== account || transfer.from === account || transfer.value === 0n) return null;
    return { id, amount: transfer.value, status: receipt.finalized ? "Finalized" : "Confirmed" };
  }
  const target = account.toLowerCase();
  if (receipt.height !== height || receipt.to?.toLowerCase() !== target || receipt.from.toLowerCase() === target
    || receipt.value !== amount || receipt.value === 0n) throw new Error("Sepolia providers disagree on the transfer.");
  return { id, amount: receipt.value, status: "Confirmed" };
}

export async function incomingSince(chain: Chain, input: string, start: number, signal: AbortSignal,
  request: typeof fetch = fetch) {
  const account = receiveAddress(chain, input);
  count(start);
  const entries = await recentActivity(chain, account, signal, request);
  const credits: Incoming[] = [];
  let incomplete = entries.length >= activityLimit && entries.every(e => e.height === null || e.height > start);
  for (const entry of entries) {
    if (entry.height === null || entry.height <= start || entry.status === "Failed") continue;
    try {
      const result = await credit(entry, account, signal, request);
      if (result) credits.push(result);
    } catch {
      signal.throwIfAborted();
      incomplete = true;
    }
  }
  signal.throwIfAborted();
  return { credits, incomplete };
}
