import { base58 } from "@scure/base";
import { matchesNetwork } from "./addresses.ts";
import { decodeUsdc, receivedUsdc, tokenAddress, usdc, usdcEvent } from "./usdc.ts";
import { TOKEN_PROGRAM_ADDRESS, ASSOCIATED_TOKEN_PROGRAM_ADDRESS } from "@solana-program/token";

export const chains = {
  sepolia: {
    name: "Ethereum", label: "Sepolia", asset: "ETH", decimals: 18, wallet: "Ethereum wallet",
    endpoint: "https://ethereum-sepolia.publicnode.com", service: "PublicNode", explorer: "https://eth-sepolia.blockscout.com",
    address: "0xde420d5537c608da2065ccd2e675d4ef4275f117",
    tx: "0x20a8123bf3eceddecdfbcbad5dd72e39283018ea5cf4acc304e29135a1fdebe9",
  },
  devnet: {
    name: "Solana", label: "Devnet", asset: "SOL", decimals: 9, wallet: "Phantom or Solflare",
    endpoint: "https://api.devnet.solana.com", service: "Solana RPC", explorer: "https://explorer.solana.com",
    address: "So11111111111111111111111111111111111111112",
    tx: "2W5eVPsDp4GyzidqmSMAawCaPYRvVUpawRJNwh9MUHovjut9Ai9MspXeEbcd6KBFX9n1MkbsaLkuCfzjquJPPesK",
  },
  signet: {
    name: "Bitcoin", label: "Signet", asset: "BTC", decimals: 8, wallet: "UniSat",
    endpoint: "https://blockstream.info/signet/api", service: "Blockstream", explorer: "https://blockstream.info/signet",
    address: "tb1pvhu96rrd0f3kz8a5l7hdntrfj9vmmfk0tszf4arx2kujs6zz82dqxflggf",
    tx: "0fc137db6b6b483e27c1cac2e6dc446bedcdb86a7fc5ae851d45a9f569526e17",
  },
  bnb: {
    name: "BNB", label: "BSC Testnet", asset: "BNB", decimals: 18, wallet: "BNB Smart Chain wallet",
    endpoint: "https://bsc-testnet-dataseed.bnbchain.org", service: "BNB Chain", explorer: "https://testnet.bscscan.com",
    address: "0x0000000000000000000000000000000000001000",
    tx: "0x243679508f52bb014692daea3910992ebfdb4116871171522827000aa0bd8d93",
  },
} as const;
export type Chain = keyof typeof chains;
export function networkName(chain: Chain) {
  const net = chains[chain];
  return chain === "bnb" ? "BNB Smart Chain Testnet" : net.name + " " + net.label;
}
export type Kind = "address" | "tx";
export const sepoliaId = "0xaa36a7";
export const evmIds = { sepolia: sepoliaId, bnb: "0x61" } as const;
export type EvmChain = keyof typeof evmIds;
export function isEvm(chain: Chain): chain is EvmChain {
  return chain === "sepolia" || chain === "bnb";
}
export const devnetGenesis = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
const signetGenesis = "00000008819873e925422c1ff0f99f7cc9bbb232af63a077a480a3633bee1ef6";

export function validAccount(chain: Chain, text: string) {
  return matchesNetwork(text, chain === "signet" ? "signet" : isEvm(chain) ? "ETH" : "SOL");
}

function validTransaction(chain: Chain, text: string) {
  if (isEvm(chain)) return /^0x[0-9a-fA-F]{64}$/.test(text);
  if (chain === "signet") return /^[0-9a-fA-F]{64}$/.test(text);
  return /^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(text) && base58.decode(text).length === 64;
}

export function publicId(chain: Chain, kind: Kind, input: string) {
  const text = input.trim();
  if (kind === "address" ? !validAccount(chain, text) : !validTransaction(chain, text)) {
    const label = kind === "address" ? "public address" : chain === "devnet" ? "transaction signature" : "transaction ID";
    throw new Error("Enter a valid " + chains[chain].label + " " + label + " or try the example.");
  }
  if (kind === "tx" && chain !== "devnet" || chain === "signet" && /^tb1/i.test(text)) return text.toLowerCase();
  return text;
}

export function explorerLink(chain: Chain, kind: Kind, input: string) {
  const id = publicId(chain, kind, input);
  return chains[chain].explorer + "/" + kind + "/" + id + (chain === "devnet" ? "?cluster=devnet" : "");
}

export type DevnetReceipt = Readonly<{
  signature: string; slot: number; fee: bigint; failed: boolean; finalized: boolean;
  transfer?: { from: string; to: string; value: bigint; token?: boolean };
}>;

export type SepoliaReceipt = Readonly<{
  bnb?: true;
  token?: { to: string; value: bigint };
  usdcReceived?: bigint;
  hash: string; from: string; to: string | null; value: bigint; fee: bigint;
  gas: bigint; height: number; blockHash: string; confirmations: number; failed: boolean;
}>;

export type Reading =
  | { kind: "address"; units: bigint; basis: string }
  | { kind: "tx"; status: "Confirmed" | "Finalized" | "Processed" | "Failed" | "Pending" | "Not found";
      detail: string; confirmations?: number; receipt?: SepoliaReceipt | DevnetReceipt };

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error("Unexpected network response. Try refreshing in a moment.");
}

export function object(data: unknown) {
  check(data && typeof data === "object" && !Array.isArray(data));
  return data as Record<string, unknown>;
}

export function count(value: unknown) {
  check(typeof value === "number" && Number.isSafeInteger(value) && value >= 0);
  return value;
}

export function hex(value: unknown) {
  check(typeof value === "string" && /^0x[0-9a-fA-F]{1,64}$/.test(value));
  return BigInt(value);
}

function inclusion(height: number, tip: number, failed = false): Extract<Reading, { kind: "tx" }> {
  check(tip >= height);
  return { kind: "tx", status: failed ? "Failed" : "Confirmed", detail: "Block " + height.toLocaleString("en-US"),
    confirmations: tip - height + 1 };
}

const missing: Reading = { kind: "tx", status: "Not found", detail: "No record returned. Check the network or try again later." };
const pending: Reading = { kind: "tx", status: "Pending", detail: "Waiting for inclusion in a block." };

export function reader(endpoint: string, label: string, signal: AbortSignal, request: typeof fetch) {
  return async function read(path: string, body?: string, contentType = "application/json") {
    signal.throwIfAborted();
    const response = await request(endpoint + path, {
      signal, cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer", redirect: "error",
      ...(body ? { method: "POST", headers: { "Content-Type": contentType }, body } : {}),
    });
    if (response.status === 429) throw new Error("Request limit reached. Wait a minute before refreshing.");
    if (response.status === 404 && path.startsWith("/tx/")) return null;
    if (!response.ok) throw new Error(label + " is unavailable right now. Try again later.");
    return response;
  };
}

// Check chain identity before sending any account or transaction data.
export async function networkClient(chain: Chain, signal: AbortSignal, request: typeof fetch = fetch) {
  const { endpoint, label } = chains[chain];
  const read = reader(endpoint, label, signal, request);
  async function rpc(method: string, params: unknown[] = []): Promise<unknown> {
    const response = await read("", JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }));
    check(response);
    const reply = object(await response.json());
    if (reply.error) throw new Error(label + " could not complete this lookup. Try again later.");
    check(reply.id === 1 && reply.jsonrpc === "2.0" && "result" in reply);
    return reply.result;
  }
  const identity = isEvm(chain) ? await rpc("eth_chainId") === evmIds[chain]
    : chain === "devnet" ? await rpc("getGenesisHash") === devnetGenesis
    : (await (await read("/block-height/0"))!.text()).trim() === signetGenesis;
  if (!identity) throw new Error("Network identity did not match " + label + ". Lookup stopped.");
  return { rpc, read };
}

export async function lookup(chain: Chain, kind: Kind, input: string, signal: AbortSignal,
  request: typeof fetch = fetch): Promise<Reading> {
  const id = publicId(chain, kind, input);
  const { rpc, read } = await networkClient(chain, signal, request);

  if (isEvm(chain)) {
    if (kind === "address") {
      return { kind, units: hex(await rpc("eth_getBalance", [id, "latest"])), basis: "Latest block" };
    }
    const result = await rpc("eth_getTransactionReceipt", [id]);
    if (result === null) {
      const tx = await rpc("eth_getTransactionByHash", [id]);
      if (tx === null) return missing;
      const known = object(tx);
      check(known.hash === id.toLowerCase() && known.blockNumber === null);
      return pending;
    }
    const receipt = object(result);
    check(receipt.transactionHash === id.toLowerCase() && (receipt.status === "0x0" || receipt.status === "0x1"));
    const height = count(Number(hex(receipt.blockNumber)));
    const tip = count(Number(hex(await rpc("eth_blockNumber"))));
    check(tip >= height);
    const tx = object(await rpc("eth_getTransactionByHash", [id]));
    check(tx.hash === receipt.transactionHash && tx.blockHash === receipt.blockHash &&
      typeof tx.blockHash === "string" && /^0x[0-9a-fA-F]{64}$/.test(tx.blockHash) &&
      tx.blockNumber === receipt.blockNumber && (tx.chainId == null || tx.chainId === evmIds[chain]));
    check(typeof tx.from === "string" && validAccount(chain, tx.from) && tx.from === receipt.from);
    check((tx.to === null || typeof tx.to === "string" && validAccount(chain, tx.to)) && tx.to === receipt.to);
    const gas = hex(receipt.gasUsed);
    const token = chain === "sepolia" && hex(tx.value) === 0n ? decodeUsdc(tx.to, tx.input) : undefined;
    const credit = chain === "sepolia" && receipt.status === "0x1" && hex(tx.value) > 0n
      ? receivedUsdc(receipt.logs, tx.from, id.toLowerCase(), tx.blockHash) : undefined;
    const record: SepoliaReceipt = {
      ...(chain === "bnb" ? { bnb: true as const } : {}),
      ...(credit ? { usdcReceived: credit } : {}),
      ...(token && (receipt.status === "0x0" || usdcEvent(receipt.logs, tx.from, token.to, token.value)) ? { token } : {}),
      hash: id.toLowerCase(), from: tx.from, to: tx.to, value: hex(tx.value),
      fee: gas * hex(receipt.effectiveGasPrice), gas, height, blockHash: tx.blockHash,
      confirmations: tip - height + 1, failed: receipt.status === "0x0",
    };
    return { ...inclusion(height, tip, record.failed), receipt: record };
  }

  if (chain === "devnet") {
    if (kind === "address") {
      const result = object(await rpc("getBalance", [id, { commitment: "finalized" }]));
      const slot = count(object(result.context).slot);
      return { kind, units: BigInt(count(result.value)), basis: "Finalized at slot " + slot.toLocaleString("en-US") };
    }
    const { value } = object(await rpc("getSignatureStatuses", [[id], { searchTransactionHistory: true }]));
    check(Array.isArray(value) && value.length === 1);
    if (value[0] === null) return missing;
    const tx = object(value[0]);
    const state = tx.confirmationStatus;
    check("err" in tx && (state === "processed" || state === "confirmed" || state === "finalized"));
    const status = tx.err !== null ? "Failed" : state === "finalized" ? "Finalized" : state === "confirmed" ? "Confirmed" : "Processed";
    const slot = count(tx.slot);
    let receipt: DevnetReceipt | undefined;
    if (state !== "processed") {
      const result = await rpc("getTransaction", [id, {
        encoding: "jsonParsed", commitment: state, maxSupportedTransactionVersion: 0,
      }]);
      if (result !== null) receipt = await devnetReceipt(result, id, slot, tx.err !== null, state === "finalized");
    }
    return { kind, status, detail: "Slot " + slot.toLocaleString("en-US"), ...(receipt ? { receipt } : {}),
      ...(tx.confirmations === null ? {} : { confirmations: count(tx.confirmations) }) };
  }

  if (kind === "address") {
    const result = object(await (await read("/address/" + id))!.json());
    check(result.address === id);
    const stats = object(result.chain_stats);
    const units = BigInt(count(stats.funded_txo_sum)) - BigInt(count(stats.spent_txo_sum));
    check(units >= 0n);
    return { kind, units, basis: "Confirmed outputs only" };
  }
  // /status alone can return confirmed=false even for an unknown transaction.
  const result = await read("/tx/" + id);
  if (result === null) return missing;
  const tx = object(await result.json());
  const status = object(tx.status);
  check(tx.txid === id && typeof status.confirmed === "boolean");
  if (!status.confirmed) return pending;
  const height = (await (await read("/blocks/tip/height"))!.text()).trim();
  check(/^\d+$/.test(height));
  return inclusion(count(status.block_height), count(Number(height)));
}

async function devnetReceipt(data: unknown, signature: string, slot: number, failed: boolean, finalized: boolean): Promise<DevnetReceipt> {
  const result = object(data);
  const meta = object(result.meta);
  const tx = object(result.transaction);
  check(result.slot === slot && Array.isArray(tx.signatures) && tx.signatures[0] === signature);
  check("err" in meta && (meta.err !== null) === failed);
  const summary = { signature, slot, failed, finalized, fee: BigInt(count(meta.fee)) };
  // Accept a direct payment, optionally preceded by creation of the recipient ATA.
  const instructions = object(tx.message).instructions;
  if (Array.isArray(instructions) && instructions.length <= 2 && instructions.at(-1)?.programId === TOKEN_PROGRAM_ADDRESS) {
    const { type, info } = instructions.at(-1).parsed ?? {};
    if (type !== "transferChecked" || info?.mint !== usdc.devnet || info.tokenAmount?.decimals !== 6 ||
      typeof info.tokenAmount.amount !== "string" ||
      !/^\d{1,20}$/.test(info.tokenAmount.amount) || typeof info.authority !== "string") return summary;
    const keys = object(tx.message).accountKeys;
    if (!Array.isArray(keys) || !Array.isArray(meta.postTokenBalances)) return summary;
    const destination = meta.postTokenBalances.find(item => item.mint === usdc.devnet &&
      keys[item.accountIndex]?.pubkey === info.destination)?.owner;
    if (typeof destination !== "string" || !validAccount("devnet", destination) || !validAccount("devnet", info.authority) ||
      await tokenAddress(destination) !== info.destination || await tokenAddress(info.authority) !== info.source) return summary;
    if (instructions.length === 2 && (instructions[0].programId !== ASSOCIATED_TOKEN_PROGRAM_ADDRESS ||
      instructions[0].parsed?.info?.account !== info.destination)) return summary;
    return { ...summary, transfer: { from: info.authority, to: destination, value: BigInt(info.tokenAmount.amount), token: true } };
  }
  if (!Array.isArray(instructions) || instructions.length !== 1) return summary;
  const instruction = object(instructions[0]);
  if (instruction.programId !== "11111111111111111111111111111111" || !instruction.parsed) return summary;
  const parsed = object(instruction.parsed);
  if (parsed.type !== "transfer") return summary;
  const { source, destination, lamports } = object(parsed.info);
  check(typeof source === "string" && validAccount("devnet", source));
  check(typeof destination === "string" && validAccount("devnet", destination));
  return { ...summary, transfer: { from: source, to: destination, value: BigInt(count(lamports)) } };
}
