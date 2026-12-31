import { createContract, parseAbi } from "micro-eth-signer/abi.js";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";
import { assetFor, parseAmount } from "./payments.ts";
import { estimateFees, TransferError, UncertainSubmission, verifySigner } from "./sepolia.ts";
import { hex, networkClient, object, publicId, sepoliaId } from "./testnets.ts";
import { networks } from "./tokens.ts";
import { router, swapDetails, type SwapDetails } from "./swap-receipt.ts";
import { ethUsdc, usdc } from "./usdc.ts";
import type { Ethereum } from "./wallets.ts";

// Uniswap v3 on Ethereum Sepolia. Never accept a target, recipient or
// transaction payload from an API, the address bar or an input field.
export { router };
export const quoter = "0xEd1f6473345F45b75F8179591dd5bA1888cf2FB3";
const weth = networks.sepolia.weth;
const coin = usdc.sepolia;
const fees = [100, 500, 3000, 10000];
const abi = createContract(parseAbi([
  "function quoteExactInputSingle((address tokenIn,address tokenOut,uint256 amountIn,uint24 fee,uint160 sqrtPriceLimitX96) params) returns (uint256 amountOut,uint160 afterPrice,uint32 ticks,uint256 gas)",
  "function exactInputSingle((address tokenIn,address tokenOut,uint24 fee,address recipient,uint256 amountIn,uint256 amountOutMinimum,uint160 sqrtPriceLimitX96) params) payable returns (uint256 amountOut)",
  "function multicall(uint256 deadline,bytes[] data) payable returns (bytes[] results)",
  "function unwrapWETH9(uint256 minimum,address recipient) payable",
  "function refundETH() payable",
  "function allowance(address owner,address spender) view returns (uint256)",
  "function approve(address spender,uint256 amount) returns (bool)",
]));
const data = (bytes: Uint8Array) => "0x" + bytesToHex(bytes);
const quantity = (value: bigint) => "0x" + value.toString(16);
function requireSwap(ok: unknown, message: string): asserts ok {
  if (!ok) throw new TransferError(message);
}
function returned(raw: unknown, words: number) {
  requireSwap(typeof raw === "string" && raw.length === 2 + words * 64 && /^0x[0-9a-f]+$/i.test(raw),
    "Unexpected contract response. Request a new quote.");
  return hexToBytes(raw.slice(2));
}

type Token = "ETH" | "USDC";
export type SwapQuote = Readonly<{
  input: Token; output: Token; amount: bigint; expected: bigint; minimum: bigint;
  fee: number; height: bigint; expires: number; pools: number;
}>;
const quotes = new WeakSet<SwapQuote>();
const route = (input: Token) => input === "ETH" ? { tokenIn: weth, tokenOut: coin } : { tokenIn: coin, tokenOut: weth };

export async function quoteSwap(input: Token, text: string, signal: AbortSignal, request = fetch): Promise<SwapQuote> {
  requireSwap(input === "ETH" || input === "USDC", "Choose ETH or USDC.");
  const amount = parseAmount(text, assetFor(input));
  const expires = Date.now() + 60_000;
  const { rpc } = await networkClient("sepolia", signal, request);
  const height = hex(await rpc("eth_blockNumber"));
  const results = await Promise.allSettled(fees.map(async fee => {
    const call = abi.quoteExactInputSingle!.encodeInput({ ...route(input), amountIn: amount, fee: BigInt(fee), sqrtPriceLimitX96: 0n });
    const result = await rpc("eth_call", [{ to: quoter, data: data(call) }, quantity(height)]);
    const expected = hex(data(returned(result, 4).subarray(0, 32)));
    requireSwap(expected > 0n, "Empty quote.");
    return { expected, fee };
  }));
  signal.throwIfAborted();
  const valid = results.flatMap(r => r.status === "fulfilled" ? [r.value] : []);
  const best = valid.sort((a, b) => a.expected > b.expected ? -1 : a.expected === b.expected ? 0 : 1)[0];
  requireSwap(best, "No Sepolia pool returned a quote. Try a different amount or refresh later.");
  // Round slippage down so the tolerance is never greater than 0.5%.
  const minimum = best.expected - best.expected / 200n;
  const quote: SwapQuote = Object.freeze({ ...best, input, output: input === "ETH" ? "USDC" : "ETH",
    amount, minimum, height, expires, pools: valid.length });
  quotes.add(quote);
  return quote;
}

type Step = "approve" | "reset" | "swap";
function swapCall(quote: SwapQuote, owner: string, step: Step, deadline: bigint) {
  if (step !== "swap") return { from: owner, to: coin, value: "0x0",
    data: data(abi.approve!.encodeInput({ spender: router, amount: step === "reset" ? 0n : quote.amount })) };
  const native = quote.input === "ETH";
  const swap = abi.exactInputSingle!.encodeInput({ ...route(quote.input), fee: BigInt(quote.fee),
    recipient: native ? owner : router, amountIn: quote.amount, amountOutMinimum: quote.minimum, sqrtPriceLimitX96: 0n });
  const settle = native ? abi.refundETH!.encodeInput()
    : abi.unwrapWETH9!.encodeInput({ minimum: quote.minimum, recipient: owner });
  return { from: owner, to: router, value: native ? quantity(quote.amount) : "0x0",
    data: data(abi.multicall!.encodeInput({ deadline, data: [swap, settle] })) };
}

// Only the immutable object created for a reviewed step may cross the local
// or WalletConnect signing boundary. Identical-looking caller data cannot.
const authorized = new WeakSet<object>();
export function reviewedSwap(tx: Record<string, unknown>, owner: string) {
  return tx.from === owner && tx.chainId === sepoliaId && Object.isFrozen(tx) && authorized.delete(tx);
}

// Keep provider errors out of the UI and identify the check that failed.
async function checked<T>(message: string, operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof TransferError || (error instanceof Error && error.name === "AbortError")) throw error;
    throw new TransferError(message);
  }
}

export type SwapReview = Awaited<ReturnType<typeof reviewSwap>>;
export async function reviewSwap(provider: Ethereum, account: string, quote: SwapQuote, signal: AbortSignal, request = fetch) {
  const owner = publicId("sepolia", "address", account);
  function fresh() {
    signal.throwIfAborted();
    requireSwap(quotes.has(quote) && Date.now() < quote.expires, "Quote expired. Get a fresh quote.");
  }
  // The extension checks the signer and submits the reviewed transaction. Use the
  // same Sepolia service as the quote for reads, even with a signing-only wallet.
  async function reads() {
    fresh();
    await signer();
    fresh();
    const timeout = AbortSignal.any([signal, AbortSignal.timeout(18_000)]);
    const client = await checked("Could not verify Sepolia on PublicNode. Try again in a moment.",
      () => networkClient("sepolia", timeout, request));
    fresh();
    return client.rpc;
  }
  const signer = () => checked("Could not check the connected account. Unlock your wallet and reconnect.",
    () => verifySigner(provider, owner, signal, "sepolia"));
  type Read = Awaited<ReturnType<typeof reads>>;
  const allowance = (rpc: Read) => checked("Could not read the USDC allowance. Try again in a moment.", async () => {
    if (quote.input === "ETH") return 0n;
    const raw = await rpc("eth_call", [{ to: coin,
      data: data(abi.allowance!.encodeInput({ owner, spender: router })) }, "pending"]);
    returned(raw, 1);
    return hex(raw);
  });
  const rpc = await reads();
  const granted = await allowance(rpc);
  const step: Step = quote.input === "ETH" || granted === quote.amount ? "swap" : granted ? "reset" : "approve";
  const deadline = BigInt(Math.floor(quote.expires / 1000) + 120);
  const base = swapCall(quote, owner, step, deadline);
  const cost = hex(base.value);
  async function balance(read: Read) {
    const funds = await checked("Could not read the Sepolia ETH balance. Try again in a moment.",
      async () => hex(await read("eth_getBalance", [owner, "pending"])));
    if (quote.input === "USDC" && step !== "reset") {
      const units = await checked("Could not read the Sepolia USDC balance. Try again in a moment.",
        () => ethUsdc(read, owner));
      requireSwap(units >= quote.amount, "Insufficient Sepolia USDC.");
    }
    requireSwap(funds > cost, "Insufficient Sepolia ETH for this amount and gas.");
    return funds;
  }
  const available = await balance(rpc);
  fresh();
  const { gas, maxPrice, priority, maxFee } = await checked("Sepolia could not estimate the network fee. Refresh the quote and review again.",
    () => estimateFees({ request: ({ method, params }) => rpc(method, params) }, base, "sepolia", true, signal));
  requireSwap(available >= cost + maxFee, "Insufficient Sepolia ETH for the maximum network fee.");
  const tx = Object.freeze({ ...base, gas: quantity(gas), chainId: sepoliaId, type: "0x2",
    maxFeePerGas: quantity(maxPrice), maxPriorityFeePerGas: quantity(priority) });
  const simulate = (read: Read) => checked("The Sepolia simulation failed. Refresh the quote and review again.", async () => {
    fresh();
    const raw = await read("eth_call", [{ ...base, gas: tx.gas }, "pending"]);
    if (step === "swap") {
      const outputs = abi.multicall!.decodeOutput(returned(raw, 7));
      requireSwap(Array.isArray(outputs) && outputs.length === 2 && outputs[0]?.length === 32 && outputs[1]?.length === 0 &&
        hex(data(outputs[0])) >= quote.minimum, "The exchange rate changed. Get a fresh quote.");
    } else {
      returned(raw, 1);
      requireSwap(hex(raw) === 1n, "USDC approval simulation failed.");
    }
    fresh();
  });
  await simulate(rpc);
  await signer();
  fresh();
  let used = false;
  async function submit() {
    requireSwap(!used, "Already requested. Check your wallet.");
    used = true;
    const recheck = await reads();
    requireSwap(await allowance(recheck) === granted, "USDC allowance changed. Review again.");
    requireSwap(await balance(recheck) >= cost + maxFee, "Balance changed. Review again.");
    await simulate(recheck);
    await signer();
    fresh();
    quotes.delete(quote);
    authorized.add(tx);
    try {
      const hash = await provider.request({ method: "eth_sendTransaction", params: [tx] });
      if (typeof hash !== "string" || !/^0x[0-9a-f]{64}$/i.test(hash)) throw new UncertainSubmission();
      return hash.toLowerCase();
    } catch (error) {
      if (error instanceof TransferError) throw error;
      if ((error as { code?: unknown } | null)?.code === 4001) throw new TransferError("Request declined. Nothing was resubmitted.");
      throw new UncertainSubmission();
    } finally { authorized.delete(tx); }
  }
  return Object.freeze({ quote, step, granted, tx, deadline, maxFee, submit });
}

type SwapResult = { status: "pending" | "failed" } | ({ status: "confirmed" } & SwapDetails);

export async function swapStatus(review: SwapReview, id: string, signal: AbortSignal, request = fetch): Promise<SwapResult> {
  const hash = publicId("sepolia", "tx", id);
  const { rpc } = await networkClient("sepolia", signal, request);
  const info = await rpc("eth_getTransactionReceipt", [hash]);
  if (info === null) return { status: "pending" };
  const receipt = object(info);
  const tx = object(await rpc("eth_getTransactionByHash", [hash]));
  const expected = review.tx;
  requireSwap(receipt.transactionHash === hash && tx.hash === hash && tx.blockHash === receipt.blockHash &&
    receipt.from === tx.from && receipt.to === tx.to && typeof receipt.blockNumber === "string" &&
    /^0x[0-9a-f]+$/i.test(receipt.blockNumber) && typeof tx.blockHash === "string" && /^0x[a-f0-9]{64}$/i.test(tx.blockHash) && tx.chainId === sepoliaId &&
    tx.blockNumber === receipt.blockNumber && typeof tx.from === "string" && typeof tx.to === "string" &&
    tx.from.toLowerCase() === expected.from.toLowerCase() && tx.to.toLowerCase() === expected.to.toLowerCase() &&
    hex(tx.value) === hex(expected.value) && typeof tx.input === "string" && tx.input.toLowerCase() === expected.data &&
    (receipt.status === "0x0" || receipt.status === "0x1"), "Receipt does not match the review. Check the explorer.");
  if (receipt.status === "0x0") return { status: "failed" };
  const details = swapDetails(receipt.logs, expected.from, expected.to, hex(expected.value), hash, tx.blockHash);
  if (review.step !== "swap") {
    requireSwap(details.usdcApproved === (review.step === "reset" ? 0n : review.quote.amount),
      "Could not verify the USDC permission. Check the explorer before continuing.");
    return { status: "confirmed", ...details };
  }
  if (review.quote.output === "USDC" && details.usdcReceived && details.usdcReceived >= review.quote.minimum ||
    review.quote.output === "ETH" && details.reverseSwap?.usdcPaid === review.quote.amount &&
    details.reverseSwap.ethReceived >= review.quote.minimum) return { status: "confirmed", ...details };
  return { status: "confirmed" };
}
