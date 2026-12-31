import { examples } from "./addresses.ts";
import { feeLimits } from "./safety.ts";
import { assetFor, parseAmount } from "./payments.ts";
import { quantityText } from "./portfolio.ts";
import { chains, hex, publicId, evmIds, type EvmChain } from "./testnets.ts";
import { AccountChanged, checkEthereum, WrongNetwork, type Ethereum } from "./wallets.ts";
import { encodeUsdc, ethUsdc, usdc } from "./usdc.ts";

export const ethText = (wei: bigint) => quantityText(wei, 18) + " ETH";
const encode = (wei: bigint) => "0x" + wei.toString(16);
const same = (left: string, right: string) => left.toLowerCase() === right.toLowerCase();
export const reviewLifetime = 90_000;

export class TransferError extends Error {}
export class UncertainSubmission extends TransferError {
  readonly hash?: string;
  constructor(hash?: string) {
    super("No reliable transaction ID returned. Check wallet activity before trying again. The transaction may already be submitted.");
    if (hash) this.hash = hash;
  }
}

function requireTransfer(condition: unknown, message: string): asserts condition {
  if (!condition) throw new TransferError(message);
}

function recipient(text: string, from: string, chain: EvmChain) {
  const to = text.trim();
  requireTransfer(/^0x[0-9a-fA-F]{40}$/.test(to), "Enter a 0x address with 40 hexadecimal digits.");
  try {
    publicId(chain, "address", to);
  } catch {
    throw new TransferError("Check the capitalization of the recipient address.");
  }
  requireTransfer(!/^0x0{40}$/.test(to), "Choose a recipient other than the zero address.");
  requireTransfer(!/^0x0{36}dead$/i.test(to), "This is a commonly used burn address. Choose another recipient.");
  requireTransfer(!same(from, to), "Enter a different recipient from the connected account.");
  requireTransfer(!same(to, examples.ETH) && !same(to, chains.sepolia.address) && !same(to, chains.bnb.address),
    "Choose your own test recipient. Kodofi examples are for lookups and simulation.");
  return to;
}

export async function verifySigner(provider: Ethereum, from: string, signal: AbortSignal, chain: EvmChain) {
  try {
    await checkEthereum(provider, from, signal, chain);
  } catch (error) {
    if (error instanceof AccountChanged) throw new TransferError("Account changed. Reconnect your wallet and review again.");
    if (error instanceof WrongNetwork) throw new TransferError("Select " + (chain === "sepolia" ? "Ethereum Sepolia" : chains.bnb.label) + " and reconnect your wallet.");
    throw error;
  }
}

export async function estimateFees(provider: Pick<Ethereum, "request">, base: { from: string; to: string; value: string; data?: string },
  chain: EvmChain, buffer: boolean, signal: AbortSignal) {
  const [gasResult, history, priorityResult] = await Promise.all([
    provider.request({ method: "eth_estimateGas", params: [{ ...base }] }),
    provider.request({ method: "eth_feeHistory", params: ["0x1", "latest", []] }),
    provider.request({ method: "eth_maxPriorityFeePerGas" }),
  ]);
  signal.throwIfAborted();
  const fees = (history as { baseFeePerGas?: unknown } | null)?.baseFeePerGas;
  requireTransfer(Array.isArray(fees) && fees.length === 2, "Missing network base fee. Estimate again.");
  const estimate = hex(gasResult);
  const gas = buffer ? (estimate * 12n + 9n) / 10n : estimate;
  const nextBase = hex(fees[1]);
  const priority = hex(priorityResult);
  requireTransfer(estimate >= 21000n && (nextBase > 0n || (chain === "bnb" && priority > 0n)), "Invalid gas estimate. Estimate again.");
  // Allow room for a base fee increase. These exact limits are sent to the
  // wallet for final review, which can still reject or edit the request.
  const maxPrice = 2n * nextBase + priority;
  const estimatedFee = estimate * (nextBase + priority);
  const maxFee = gas * maxPrice;
  requireTransfer(maxFee <= feeLimits[chain], "Maximum fee exceeds Kodofi’s 0.01 test " + chains[chain].asset + " limit.");
  return { gas, priority, maxPrice, estimatedFee, maxFee };
}

export type Transfer = Readonly<{ from: string; to: string; value: bigint; token?: boolean }>;
export type Quote = Awaited<ReturnType<typeof estimate>>;

// Keep the exact reviewed transaction and its provider together. A quote can
// prompt a wallet at most once, including when it rejects or loses the response.
export async function estimate(provider: Ethereum, account: string, destination: string, amount: string,
  signal: AbortSignal, token = false, chain: EvmChain = "sepolia") {
  requireTransfer(!token || chain === "sepolia", "Unsupported token network.");
  const net = chains[chain];
  const currency = net.label + " " + net.asset;
  const from = publicId(chain, "address", account);
  const to = recipient(destination, from, chain);
  let value: bigint;
  try {
    value = parseAmount(amount, assetFor(token ? "USDC" : "ETH"));
  } catch (reason) {
    throw new TransferError((reason as Error).message);
  }
  requireTransfer(!same(to, usdc.sepolia), "Choose a wallet address instead of the USDC contract.");
  const transfer = Object.freeze({ from, to, value, ...(token ? { token } : {}) });
  const native = token ? 0n : value;
  const base = token ? { from, to: usdc.sepolia, value: "0x0", data: encodeUsdc(to, value) }
    : { from, to, value: encode(value) };
  const tokens = () => ethUsdc((_, params) => provider.request({ method: "eth_call", params }), from);
  const balance = async () => hex(await provider.request({ method: "eth_getBalance", params: [from, "pending"] }));
  await verifySigner(provider, from, signal, chain);
  const available = await balance();
  requireTransfer(available > native, "Insufficient " + currency + " for the amount and gas.");
  const tokenBalance = token ? await tokens() : undefined;
  requireTransfer(tokenBalance === undefined || tokenBalance >= value, "Insufficient Sepolia USDC.");
  signal.throwIfAborted();
  const { gas, priority, maxPrice, estimatedFee, maxFee } = await estimateFees(provider, base, chain, token, signal);
  const total = native + maxFee;
  requireTransfer(available >= total, "Insufficient " + currency + " for the amount and maximum fee.");
  async function simulate() {
    signal.throwIfAborted();
    try {
      const [result, code] = await Promise.all([
        provider.request({ method: "eth_call", params: [{ ...base, gas: encode(gas) }, "pending"] }),
        provider.request({ method: "eth_getCode", params: [to, "pending"] }),
      ]);
      if (typeof code !== "string" || !/^0x([a-f0-9]{2})*$/i.test(code) ||
        typeof result !== "string" || !/^0x([a-f0-9]{2})*$/i.test(result) ||
        (token && !/^0x0{63}1$/.test(result))) throw new Error();
      return code;
    } catch {
      throw new TransferError(net.label + " simulation failed or was unavailable. Check the recipient and estimate again.");
    }
  }
  const code = await simulate();
  signal.throwIfAborted();
  const expires = Date.now() + reviewLifetime;
  let consumed = false;

  async function submit() {
    requireTransfer(!consumed, "Already requested. Check your wallet activity.");
    consumed = true;
    const fresh = () => requireTransfer(Date.now() < expires, "Estimate expired. Review a fresh estimate.");
    fresh();
    await verifySigner(provider, from, signal, chain);
    requireTransfer(await balance() >= total, "Wallet balance changed. Review a fresh estimate.");
    if (token) requireTransfer(await tokens() >= value, "USDC balance changed. Review again.");
    requireTransfer(await simulate() === code, "Recipient code changed. Review again.");
    await verifySigner(provider, from, signal, chain);
    fresh();
    signal.throwIfAborted();
    let hash: unknown;
    try {
      hash = await provider.request({ method: "eth_sendTransaction", params: [{
        ...base, chainId: evmIds[chain], type: "0x2", gas: encode(gas),
        maxPriorityFeePerGas: encode(priority), maxFeePerGas: encode(maxPrice),
      }] });
    } catch (reason) {
      if (reason instanceof TransferError) throw reason;
      if ((reason as { code?: unknown } | null)?.code === 4001) {
        throw new TransferError("Wallet request declined. Review again when ready.");
      }
      throw new UncertainSubmission();
    }
    if (typeof hash !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(hash)) throw new UncertainSubmission();
    return hash.toLowerCase();
  }
  return Object.freeze({ transfer, gas, available, estimatedFee, maxFee, total, tokenBalance, contract: code !== "0x", expires, submit });
}
