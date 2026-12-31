import { chains, count, hex, networkClient, object, publicId, reader, type Chain } from "./testnets.ts";
import { usdc } from "./usdc.ts";
import { router, swapDetails, type SwapDetails } from "./swap-receipt.ts";

export const activityLimit = 10;
export const providers = { sepolia: "Blockscout", devnet: "Solana RPC", signet: "Blockstream", bnb: "BNB Chain" } as const;
const sepoliaGenesis = "0x25a5cc106eea7138acab33231d7160d69cb777ee0c2c553fcddf5138993e6dd9";

export type Entry = Readonly<SwapDetails & {
  chain: Chain;
  id: string;
  time: number | null;
  height: number | null;
  status: "Confirmed" | "Finalized" | "Failed" | "Pending";
  action: "Sent" | "Received" | "Self" | "Contract" | "Transaction" | "Net credit" | "Net debit" | "No change" | "Swap" | "Approval" | "Allowance reset";
  amount?: bigint;
  swapContract?: string;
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
    ...(confirmed && from === account && (to === router.toLowerCase() || (to === usdc.sepolia.toLowerCase() &&
      value === 0n && typeof tx.raw_input === "string" && /^0x095ea7b3/i.test(tx.raw_input))) ? { swapContract: to } : {}),
  };
}

// Enrich only the wallet overview. Receive monitoring never needs swap lookups.
export async function swapActivity(rows: Entry[], address: string, signal: AbortSignal, request = fetch): Promise<Entry[]> {
  if (!rows.some(row => row.swapContract)) return rows;
  const owner = publicId("sepolia", "address", address).toLowerCase();
  const { rpc } = await networkClient("sepolia", signal, request);
  const enrich = async (row: Entry): Promise<Entry> => {
    if (!row.swapContract || row.chain !== "sepolia" || row.status !== "Confirmed") return row;
    try {
      const receipt = object(await rpc("eth_getTransactionReceipt", [row.id]));
      if (receipt.status !== "0x1" || receipt.transactionHash !== row.id ||
        typeof receipt.from !== "string" || receipt.from.toLowerCase() !== owner ||
        typeof receipt.to !== "string" || receipt.to.toLowerCase() !== row.swapContract || Number(hex(receipt.blockNumber)) !== row.height ||
        typeof receipt.blockHash !== "string" || !/^0x[a-f0-9]{64}$/.test(receipt.blockHash)) return row;
      const details = swapDetails(receipt.logs, owner, row.swapContract, row.amount ?? 0n, row.id, receipt.blockHash);
      if (details.usdcApproved !== undefined) {
        return { ...row, action: details.usdcApproved ? "Approval" : "Allowance reset", ...details };
      }
      if (details.usdcReceived || details.reverseSwap) return { ...row, action: "Swap", ...details };
    } catch { /* Leave the original ETH record available for inspection. */ }
    return row;
  };
  // Bound parallel receipt reads on pages with many contract interactions.
  const results: Entry[] = [];
  for (let i = 0; i < rows.length; i += 5) {
    if (signal.aborted) return results.concat(rows.slice(i));
    results.push(...await Promise.all(rows.slice(i, i + 5).map(enrich)));
  }
  return results;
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

// The BSC public RPC has no address index. Read a bounded window of blocks,
// then verify the matching transactions against their receipts.
type Blocks = { chain: "bnb"; height: number; skip: number; blockHash?: string };
export type Cursor = Blocks | { chain: "sepolia"; params: string } | { chain: "devnet" | "signet"; before: string };
export type ActivityPage = { rows: Entry[]; next?: Cursor };

async function bnbActivity(address: string, signal: AbortSignal, request: typeof fetch, cursor?: Blocks): Promise<ActivityPage> {
  const { rpc, read } = await networkClient("bnb", signal, request);
  const tip = cursor?.height ?? count(Number(hex(await rpc("eth_blockNumber"))));
  const owner = address.toLowerCase();
  const heights = Array.from({ length: Math.min(32, tip + 1) }, (_, i) => tip - i);
  const batch = heights.map((n, i) => ({ jsonrpc: "2.0", id: i + 1, method: "eth_getBlockByNumber",
    params: ["0x" + n.toString(16), true] }));
  const data = await (await read("", JSON.stringify(batch)))!.json();
  check(Array.isArray(data) && data.length === heights.length);
  const rows: Entry[] = [];
  for (const [i, height] of heights.entries()) {
    const reply = data.find(item => item?.id === i + 1);
    check(reply?.jsonrpc === "2.0" && !reply.error);
    const block = object(reply.result);
    check(hex(block.number) === BigInt(height) && Array.isArray(block.transactions));
    if (i === 0 && cursor?.blockHash) check(cursor.blockHash === block.hash);
    for (let index = i === 0 ? cursor?.skip ?? 0 : 0; index < block.transactions.length; index++) {
      const tx = block.transactions[index];
      if (tx.from?.toLowerCase() !== owner && tx.to?.toLowerCase() !== owner) continue;
      const id = identifier("bnb", tx.hash);
      const receipt = object(await rpc("eth_getTransactionReceipt", [id]));
      check(receipt.transactionHash === id && receipt.blockHash === block.hash && receipt.blockNumber === block.number &&
        tx.blockHash === block.hash && (receipt.status === "0x0" || receipt.status === "0x1"));
      const amount = hex(tx.value);
      const failed = receipt.status === "0x0";
      const action = failed || amount === 0n ? "Contract" : tx.from === tx.to ? "Self" :
        tx.from.toLowerCase() === owner ? "Sent" : "Received";
      rows.push({ chain: "bnb", id, time: timestamp(Number(hex(block.timestamp))), height, action,
        status: failed ? "Failed" : "Confirmed", ...(!failed && amount > 0n ? { amount } : {}) });
      if (rows.length === activityLimit) {
        if (index + 1 < block.transactions.length) {
          check(typeof block.hash === "string" && /^0x[a-f0-9]{64}$/i.test(block.hash));
          return { rows, next: { chain: "bnb", height, skip: index + 1, blockHash: block.hash } };
        }
        return height ? { rows, next: { chain: "bnb", height: height - 1, skip: 0 } } : { rows };
      }
    }
  }
  return tip >= 32 ? { rows, next: { chain: "bnb", height: tip - 32, skip: 0 } } : { rows };
}

// Keep Blockscout's pagination on the fixed address endpoint. Accept only
// documented cursor fields, never a URL or arbitrary provider query options.
function nextParams(raw: unknown) {
  if (!raw || typeof raw !== "object") return;
  const fields = object(raw);
  const params = new URLSearchParams();
  for (const key of ["block_number", "index", "items_count", "fee", "value", "hash", "inserted_at"]) {
    const value = fields[key];
    if (value == null || !["string", "number"].includes(typeof value)) continue;
    const text = String(value);
    if (key === "hash" ? /^0x[0-9a-f]{64}$/i.test(text) :
      key === "inserted_at" ? /^[0-9T:.Z+-]{10,40}$/.test(text) : /^[0-9]{1,78}$/.test(text)) params.set(key, text);
  }
  if (params.has("block_number") && params.has("index")) return params.toString();
}

export async function activityPage(chain: Chain, input: string, signal: AbortSignal, cursor?: Cursor,
  request: typeof fetch = fetch, monitor = false): Promise<ActivityPage> {
  const address = publicId(chain, "address", input);
  check(!cursor || cursor.chain === chain);
  if (chain === "bnb") return bnbActivity(address, signal, request, cursor?.chain === "bnb" ? cursor : undefined);
  let records: unknown;
  let next: Cursor | undefined;
  if (chain === "sepolia") {
    const read = reader(chains.sepolia.explorer + "/api/v2", providers.sepolia, signal, request);
    const genesis = object(await (await read("/blocks/0"))!.json());
    if (genesis.hash !== sepoliaGenesis) throw new Error("Blockscout network did not match Sepolia.");
    const params = cursor?.chain === "sepolia" ? cursor.params : "";
    const path = "/addresses/" + address + "/transactions" + (params ? "?" + params : "");
    const result = object(await (await read(path))!.json());
    records = result.items;
    const following = nextParams(result.next_page_params);
    if (following && following !== params) next = { chain, params: following };
  } else {
    const { rpc, read } = await networkClient(chain, signal, request);
    const before = cursor && "before" in cursor ? publicId(chain, "tx", cursor.before) : undefined;
    records = chain === "devnet"
      ? await rpc("getSignaturesForAddress", [address, { commitment: "confirmed", limit: activityLimit, ...(before ? { before } : {}) }])
      : await (await read("/address/" + address + "/txs" + (before ? "/chain/" + before : "")))!.json();
  }
  signal.throwIfAborted();
  check(Array.isArray(records));
  const limit = chain === "sepolia" ? 50 : chain === "signet" ? 75 : activityLimit;
  if (!monitor) check(records.length <= limit);
  const unique = new Map<string, Entry>();
  for (const record of records.slice(0, monitor ? activityLimit : limit)) {
    const entry = chain === "sepolia" ? ethereum(record, address)
      : chain === "devnet" ? solana(record) : bitcoin(record, address);
    if (!unique.has(entry.id)) unique.set(entry.id, entry);
  }
  const rows = [...unique.values()];
  const confirmed = rows.filter(row => row.status === "Confirmed");
  if (chain === "devnet" && records.length === activityLimit || chain === "signet" && confirmed.length >= 25) {
    const before = (chain === "devnet" ? rows : confirmed).at(-1)?.id;
    if (before && !(cursor && "before" in cursor && cursor.before === before)) next = { chain, before };
  }
  return next ? { rows, next } : { rows };
}

export async function recentActivity(chain: Chain, input: string, signal: AbortSignal,
  request: typeof fetch = fetch): Promise<Entry[]> {
  return (await activityPage(chain, input, signal, undefined, request, true)).rows;
}

export function newestFirst(a: Entry, b: Entry) {
  const order = (entry: Entry) => entry.time ?? (entry.status === "Pending" ? Number.MAX_SAFE_INTEGER : -1);
  return order(b) - order(a);
}
