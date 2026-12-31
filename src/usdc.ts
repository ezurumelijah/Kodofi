import { address } from "@solana/kit";
import { findAssociatedTokenPda, TOKEN_PROGRAM_ADDRESS } from "@solana-program/token";
import { matchesNetwork } from "./addresses.ts";
import { quantityText } from "./portfolio.ts";

// Fixed to the two test deployments published by Circle. No arbitrary calls.
export const usdc = {
  sepolia: "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238",
  devnet: address("4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU"),
};
export const usdcText = (amount: bigint) => quantityText(amount, 6) + " USDC";
const word = (value: string) => value.slice(2).toLowerCase().padStart(64, "0");
const transferTopic = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";

export function encodeUsdc(to: string, value: bigint) {
  if (!matchesNetwork(to, "ETH") || value < 1n || value >= 2n ** 256n) throw new Error("Invalid transfer.");
  return "0xa9059cbb" + word(to) + value.toString(16).padStart(64, "0");
}

export function decodeUsdc(contract: unknown, input: unknown) {
  if (typeof contract !== "string" || contract.toLowerCase() !== usdc.sepolia.toLowerCase() ||
    typeof input !== "string" || !/^0xa9059cbb0{24}[a-f0-9]{104}$/i.test(input)) return;
  return { to: "0x" + input.slice(34, 74).toLowerCase(), value: BigInt("0x" + input.slice(74)) };
}

export function usdcEvent(logs: unknown, from: string, to: string, value: bigint) {
  return Array.isArray(logs) && logs.some(log => log?.address?.toLowerCase?.() === usdc.sepolia.toLowerCase() &&
    log.removed !== true && log.topics?.length === 3 &&
    log.topics[0] === transferTopic &&
    log.topics[1] === "0x" + word(from) && log.topics[2] === "0x" + word(to) &&
    log.data === "0x" + value.toString(16).padStart(64, "0"));
}

// An ETH → USDC swap pays the sender from a pool. Only report a single
// unambiguous credit from this receipt, never the quote or total balance.
export function receivedUsdc(logs: unknown, owner: string, hash: string, blockHash: string): bigint | undefined {
  if (!Array.isArray(logs)) return;
  const recipient = "0x" + word(owner);
  let amount: bigint | undefined;
  for (const log of logs) {
    if (typeof log?.address !== "string" || log.address.toLowerCase() !== usdc.sepolia.toLowerCase() ||
      !Array.isArray(log.topics) || log.topics[0] !== transferTopic || log.topics[2] !== recipient) continue;
    if (amount !== undefined || log.removed !== false || log.transactionHash !== hash || log.blockHash !== blockHash ||
      log.topics.length !== 3 || log.topics[1] === recipient || typeof log.topics[1] !== "string" ||
      !/^0x0{24}[a-f0-9]{40}$/.test(log.topics[1]) || typeof log.data !== "string" || !/^0x[0-9a-f]{64}$/i.test(log.data)) return;
    amount = BigInt(log.data);
  }
  return amount && amount > 0n ? amount : undefined;
}

type Rpc = (method: string, params: unknown[]) => Promise<unknown>;
export async function ethUsdc(rpc: Rpc, owner: string) {
  const result = await rpc("eth_call", [{ to: usdc.sepolia, data: "0x70a08231" + word(owner) }, "latest"]);
  if (typeof result !== "string" || !/^0x[0-9a-f]{64}$/i.test(result)) throw new Error("Invalid USDC balance.");
  return BigInt(result);
}

export async function tokenAddress(owner: string) {
  const [ata] = await findAssociatedTokenPda({ owner: address(owner), mint: usdc.devnet, tokenProgram: TOKEN_PROGRAM_ADDRESS });
  return ata;
}

export async function solUsdc(rpc: Rpc, owner: string) {
  const ata = await tokenAddress(owner);
  const result = await rpc("getAccountInfo", [ata, { commitment: "confirmed", encoding: "jsonParsed" }]);
  type Account = { owner?: string; data?: { parsed?: { info?: {
    mint: string; owner: string; state: string; tokenAmount: { amount: string; decimals: number };
  } } } };
  const account = (result as { value: Account | null }).value;
  if (account === null) return { ata, balance: 0n, exists: false };
  const info = account?.data?.parsed?.info;
  if (account?.owner !== TOKEN_PROGRAM_ADDRESS || info?.owner !== owner || info.mint !== usdc.devnet ||
    info.state !== "initialized" || info.tokenAmount?.decimals !== 6 || typeof info.tokenAmount.amount !== "string" ||
    !/^\d{1,20}$/.test(info.tokenAmount.amount)) throw new Error("Invalid Devnet token account.");
  return { ata, balance: BigInt(info.tokenAmount.amount), exists: true };
}
