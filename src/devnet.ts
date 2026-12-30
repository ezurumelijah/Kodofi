import {
  address, appendTransactionMessageInstructions, assertIsFullySignedTransaction, blockhash, compileTransaction,
  createNoopSigner, createTransactionMessage, getBase64Decoder, getBase64EncodedWireTransaction,
  getPublicKeyFromAddress, getSignatureFromTransaction, getTransactionDecoder, getTransactionEncoder,
  isOffCurveAddress, pipe, setTransactionMessageFeePayer, setTransactionMessageLifetimeUsingBlockhash, verifySignature,
} from "@solana/kit";
import { getTransferSolInstruction, SYSTEM_PROGRAM_ADDRESS } from "@solana-program/system";
import { getCreateAssociatedTokenIdempotentInstruction, getTransferCheckedInstruction, getTokenSize } from "@solana-program/token";
import { solUsdc, usdc } from "./usdc.ts";
import { examples } from "./addresses.ts";
import { feeLimits } from "./safety.ts";
import { assetFor, parseAmount } from "./payments.ts";
import { TransferError } from "./sepolia.ts";
import { chains, count, networkClient, object, validAccount } from "./testnets.ts";
import type { SolanaSigner } from "./wallets.ts";

const commitment = "confirmed";
export type SolQuote = Awaited<ReturnType<typeof estimateSol>>;

function requireSol(ok: unknown, message: string): asserts ok {
  if (!ok) throw new TransferError(message);
}

export async function estimateSol(signer: SolanaSigner, from: string, destination: string, amount: string,
  signal: AbortSignal, request: typeof fetch = fetch, token = false) {
  const to = destination.trim();
  requireSol(validAccount("devnet", to), "Enter a valid Solana wallet address.");
  requireSol(to !== from && to !== examples.SOL && to !== chains.devnet.address && to !== SYSTEM_PROGRAM_ADDRESS,
    "Use another test wallet as the recipient. Sample and system addresses are unavailable.");
  const source = address(from);
  const target = address(to);
  requireSol(!isOffCurveAddress(target), "Choose a Solana wallet address instead of a program address.");
  let value: bigint;
  try {
    value = parseAmount(amount, assetFor(token ? "USDC" : "SOL"));
  } catch (error) {
    throw new TransferError((error as Error).message);
  }
  requireSol(value <= 0xffff_ffff_ffff_ffffn, "Amount exceeds the " + (token ? "USDC" : "SOL") + " transfer limit.");
  requireSol(target !== usdc.devnet, "Choose a wallet instead of a token mint.");
  const transfer = Object.freeze({ from, to, value, ...(token ? { token } : {}) });
  function active() {
    signal.throwIfAborted();
    requireSol(signer.active(), "Wallet account changed. Reconnect and review again.");
  }
  active();
  // Bound each network request separately so the user's wallet prompt has its own lifetime.
  const timedRequest: typeof fetch = (url, options) => request(url, {
    ...options, signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
  });
  const { rpc } = await networkClient("devnet", signal, timedRequest);
  const latest = object(object(await rpc("getLatestBlockhash", [{ commitment }])).value);
  const lastValidBlockHeight = count(latest.lastValidBlockHeight);
  requireSol(typeof latest.blockhash === "string", "Missing Devnet blockhash. Estimate again.");
  const lifetime = { blockhash: blockhash(latest.blockhash), lastValidBlockHeight: BigInt(lastValidBlockHeight) };
  const authority = createNoopSigner(source);
  async function tokenAccounts() {
    const [sender, recipient] = await Promise.all([solUsdc(rpc, from), solUsdc(rpc, to)]);
    requireSol(sender.balance >= value, "Insufficient Devnet USDC in your associated token account.");
    return { sender, recipient };
  }
  const accounts = token ? await tokenAccounts() : undefined;
  const create = accounts && !accounts.recipient.exists;
  const accountRent = async () => BigInt(count(await rpc("getMinimumBalanceForRentExemption", [getTokenSize(), { commitment }])));
  const rent = create ? await accountRent() : 0n;
  const instructions = accounts ? [
    ...(create ? [getCreateAssociatedTokenIdempotentInstruction({ payer: authority, ata: accounts.recipient.ata,
      owner: target, mint: usdc.devnet })] : []),
    getTransferCheckedInstruction({ source: accounts.sender.ata, destination: accounts.recipient.ata,
      mint: usdc.devnet, authority, amount: value, decimals: 6 }),
  ] : [getTransferSolInstruction({ source: authority, destination: target, amount: value })];
  const message = pipe(
    createTransactionMessage({ version: "legacy" }),
    tx => setTransactionMessageFeePayer(source, tx),
    tx => setTransactionMessageLifetimeUsingBlockhash(lifetime, tx),
    tx => appendTransactionMessageInstructions(instructions, tx),
  );
  const unsigned = compileTransaction(message);
  const encoded = getBase64Decoder().decode(unsigned.messageBytes);
  const balance = async () => BigInt(count(object(await rpc("getBalance", [source, { commitment }])).value));
  const [available, response, account, minimum] = await Promise.all([
    balance(), rpc("getFeeForMessage", [encoded, { commitment }]),
    rpc("getAccountInfo", [target, { commitment, encoding: "base64", dataSlice: { offset: 0, length: 0 } }]),
    rpc("getMinimumBalanceForRentExemption", [0, { commitment }]),
  ]);
  active();
  const receiver = object(account).value;
  const reserve = BigInt(count(minimum));
  if (receiver === null) {
    requireSol(token || value >= reserve, "A new account needs at least " + reserve + " lamports. Increase the amount.");
  } else {
    const info = object(receiver);
    requireSol(info.owner === SYSTEM_PROGRAM_ADDRESS && info.executable === false && info.space === 0,
      "Choose a standard SOL wallet. Token and program accounts are unsupported.");
  }
  const quoted = object(response).value;
  requireSol(quoted !== null, "Devnet could not quote this blockhash. Estimate again.");
  const fee = BigInt(count(quoted));
  requireSol(fee > 0n && fee <= feeLimits.devnet, "Invalid fee or over Kodofi’s 0.0005 test SOL limit.");
  requireSol(rent <= 10_000_000n, "Token account rent exceeds 0.01 test SOL.");
  const total = (token ? rent : value) + fee;
  function affordable(funds: bigint) {
    requireSol(funds >= total, "Insufficient Devnet SOL for the transfer and fee.");
    requireSol(funds === total || funds - total >= reserve, "Leave enough SOL for the sender’s rent reserve.");
  }
  affordable(available);
  const wire = getBase64EncodedWireTransaction(unsigned);
  async function simulate() {
    active();
    try {
      const result = object(object(await rpc("simulateTransaction", [wire, {
        sigVerify: false, encoding: "base64", commitment,
      }])).value);
      if (result.err !== null || (result.fee != null && BigInt(count(result.fee)) !== fee)) throw new Error();
    } catch {
      throw new TransferError("Devnet simulation failed or was unavailable. Check the recipient and estimate again.");
    }
    active();
  }
  await simulate();
  const expires = Date.now() + 60_000;
  let consumed = false;
  function checkReview() {
    active();
    requireSol(Date.now() < expires, "Estimate expired. Review again.");
  }
  async function ensureFresh() {
    checkReview();
    const height = count(await rpc("getBlockHeight", [{ commitment }]));
    requireSol(height <= lastValidBlockHeight, "Blockhash expired. Review again.");
    checkReview();
  }
  async function submit() {
    requireSol(!consumed, "This review has already been used.");
    consumed = true;
    await ensureFresh();
    affordable(await balance());
    if (accounts) {
      const again = await tokenAccounts();
      requireSol(again.recipient.exists === accounts.recipient.exists, "Recipient account changed. Review again.");
      if (create) requireSol(await accountRent() === rent, "Token account rent changed. Review again.");
    }
    await simulate();
    checkReview();
    let signedBytes: Uint8Array;
    try {
      signedBytes = await signer.sign(new Uint8Array(getTransactionEncoder().encode(unsigned)));
    } catch (reason) {
      if (reason instanceof TransferError) throw reason;
      const code = (reason as { code?: number } | null)?.code;
      throw new TransferError(code === 4001 ? "Wallet declined the request. Nothing was sent."
        : "Wallet could not sign. Check your Devnet account and try again.");
    }
    active();
    const signed = getTransactionDecoder().decode(signedBytes);
    const original = unsigned.messageBytes;
    requireSol(signed.messageBytes.length === original.length && original.every((byte, i) => signed.messageBytes[i] === byte),
      "The signed transaction differs from the review. Nothing was submitted.");
    assertIsFullySignedTransaction(signed);
    const signature = signed.signatures[source];
    requireSol(signature && await verifySignature(await getPublicKeyFromAddress(source), signature, original),
      "Could not verify the wallet signature. Nothing was submitted.");
    await ensureFresh();
    const id = getSignatureFromTransaction(signed);
    const client = await networkClient("devnet", signal, timedRequest);
    checkReview();
    // The signature already identifies the exact transaction. If the response
    // is lost, track that signature without asking the wallet to sign again.
    try {
      const response = await client.rpc("sendTransaction", [getBase64EncodedWireTransaction(signed), {
        encoding: "base64", skipPreflight: false, preflightCommitment: commitment, maxRetries: 0,
      }]);
      return { id, uncertain: response !== id };
    } catch {
      return { id, uncertain: true };
    }
  }
  return Object.freeze({ transfer, available, fee, total, tokenBalance: accounts?.sender.balance, rent, lastValidBlockHeight, expires, submit });
}
