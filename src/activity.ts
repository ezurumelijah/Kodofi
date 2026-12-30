import { chains, count, networkClient, object, publicId, reader, type Chain } from "./testnets.ts";

export const activityLimit = 10;
export const providers = { sepolia: "Blockscout", devnet: "Solana RPC", signet: "Blockstream" } as const;
const sepoliaGenesis = "0x25a5cc106eea7138acab33231d7160d69cb777ee0c2c553fcddf5138993e6dd9";

export type Entry = Readonly<{
  chain: Chain;
  id: string;
  time: number | null;
  height: number | null;
  status: "Confirmed" | "Finalized" | "Failed" | "Pending";
  action: "Sent" | "Received" | "Self" | "Contract" | "Transaction" | "Net credit" | "Net debit" | "No change";
  amount?: bigint;
}>;

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error("Unexpected account history. Try refreshing later.");
}

function identifier(chain: Chain, value: unknown) {
  check(typeof value === "string");
  return publicId(chain, "tx", value);
}

function timestamp(value: unknown) {
  if (value === null) return null;
  const time = typeof value === "string" ? Date.parse(value) : count(value) * 1000;
  check(Number.isFinite(new Date(time).getTime()) && time >= 0);
  return time;
}

function ethereum(data: unknown, address: string): Entry {
  const tx = object(data);
  const party = (party: unknown) => {
    const hash = object(party).hash;
    check(typeof hash === "string");
    return publicId("sepolia", "address", hash).toLowerCase();
  };
  const from = party(tx.from);
  const to = tx.to === null ? null : party(tx.to);
  const account = address.toLowerCase();
  check(from === account || to === account);
  const pending = tx.status === null && tx.block_number === null && tx.result === "pending";
  check(pending || tx.status === "ok" || tx.status === "error");
  const height = pending ? null : count(tx.block_number);
  check(typeof tx.value === "string" && /^\d{1,78}$/.test(tx.value));
  const value = BigInt(tx.value);
  const status = pending ? "Pending" : tx.status === "error" ? "Failed" : "Confirmed";
  const confirmed = status === "Confirmed";
  const contractCall = typeof tx.raw_input === "string" && /^0x[\da-f]{8}/i.test(tx.raw_input);
  const action = to === null || (contractCall && (!confirmed || value === 0n)) ? "Contract"
    : !confirmed || value === 0n ? "Transaction" : from === to ? "Self" : from === account ? "Sent" : "Received";
  return {
    chain: "sepolia", id: identifier("sepolia", tx.hash).toLowerCase(), time: timestamp(tx.timestamp), height,
    status, action, ...(confirmed && value > 0n ? { amount: value } : {}),
  };
}

function solana(data: unknown): Entry {
  const tx = object(data);
  check("err" in tx && (tx.confirmationStatus === "finalized" || tx.confirmationStatus === "confirmed"));
  // A signature can reference the account without moving SOL. Only a transaction
  // lookup can identify the transfer instructions and fee.
  return {
    chain: "devnet", id: identifier("devnet", tx.signature), time: timestamp(tx.blockTime), height: count(tx.slot),
    status: tx.err !== null ? "Failed" : tx.confirmationStatus === "finalized" ? "Finalized" : "Confirmed",
    action: "Transaction",
  };
}

function bitcoin(data: unknown, address: string): Entry {
  const tx = object(data);
  const status = object(tx.status);
  check(typeof status.confirmed === "boolean" && Array.isArray(tx.vin) && Array.isArray(tx.vout));
  let matched = false;
  const owned = (value: unknown) => {
    const output = object(value);
    if (output.scriptpubkey_address !== address) return 0n;
    matched = true;
    return BigInt(count(output.value));
  };
  let delta = 0n;
  for (const input of tx.vin) {
    const vin = object(input);
    if (vin.is_coinbase !== true) delta -= owned(vin.prevout);
  }
  for (const output of tx.vout) delta += owned(output);
  check(matched);
  // Compute the change for this address only, including any change outputs.
  return {
    chain: "signet", id: identifier("signet", tx.txid),
    height: status.confirmed ? count(status.block_height) : null,
    time: status.confirmed ? timestamp(status.block_time) : null,
    status: status.confirmed ? "Confirmed" : "Pending",
    action: delta < 0n ? "Net debit" : delta > 0n ? "Net credit" : "No change",
    amount: delta < 0n ? -delta : delta,
  };
}

export async function recentActivity(chain: Chain, input: string, signal: AbortSignal,
  request: typeof fetch = fetch): Promise<Entry[]> {
  const address = publicId(chain, "address", input);
  let records: unknown;
  if (chain === "sepolia") {
    const read = reader(chains.sepolia.explorer + "/api/v2", providers.sepolia, signal, request);
    const genesis = object(await (await read("/blocks/0"))!.json());
    if (genesis.hash !== sepoliaGenesis) throw new Error("Blockscout network did not match Sepolia.");
    records = object(await (await read("/addresses/" + address + "/transactions"))!.json()).items;
  } else {
    const { rpc, read } = await networkClient(chain, signal, request);
    records = chain === "devnet"
      ? await rpc("getSignaturesForAddress", [address, { commitment: "confirmed", limit: activityLimit }])
      : await (await read("/address/" + address + "/txs"))!.json();
  }
  signal.throwIfAborted();
  check(Array.isArray(records));
  const unique = new Map<string, Entry>();
  for (const record of records.slice(0, activityLimit)) {
    const entry = chain === "sepolia" ? ethereum(record, address)
      : chain === "devnet" ? solana(record) : bitcoin(record, address);
    if (!unique.has(entry.id)) unique.set(entry.id, entry);
  }
  return [...unique.values()];
}

export function newestFirst(a: Entry, b: Entry) {
  const order = (entry: Entry) => entry.time ?? (entry.status === "Pending" ? Number.MAX_SAFE_INTEGER : -1);
  return order(b) - order(a);
}
