import { Transaction, TEST_NETWORK } from "@scure/btc-signer";
import { hex } from "@scure/base";
import { assetFor, parseAmount } from "./payments.ts";
import { chains, count, networkClient, object, publicId } from "./testnets.ts";
import { TransferError } from "./sepolia.ts";
import { feeLimits } from "./safety.ts";

export type BitcoinSigner = {
  active(): boolean;
  sign(transaction: Transaction): Promise<void>;
};
type Coin = { txid: string; index: number; amount: bigint };
const minOutput = 546n;
const rate = 2n;
const maxInputs = 8;

function requireBtc(valid: unknown, message: string): asserts valid {
  if (!valid) throw new TransferError(message);
}

function confirmed(raw: unknown) {
  requireBtc(Array.isArray(raw), "Invalid Signet output list.");
  const coins: Coin[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const u = object(item);
    if (object(u.status).confirmed !== true) continue;
    requireBtc(typeof u.txid === "string", "Invalid Signet output.");
    const txid = publicId("signet", "tx", u.txid);
    const index = count(u.vout);
    const amount = BigInt(count(u.value));
    const key = txid + "/" + index;
    requireBtc(!seen.has(key), "Duplicate Signet output.");
    seen.add(key);
    coins.push({ txid, index, amount });
  }
  return coins.sort((a, b) => a.amount === b.amount ? 0 : a.amount > b.amount ? -1 : 1);
}

export type BtcQuote = Awaited<ReturnType<typeof estimateBtc>>;

export async function estimateBtc(signer: BitcoinSigner, from: string, destination: string, amount: string,
  signal: AbortSignal, request: typeof fetch = fetch) {
  let to: string;
  let value: bigint;
  try {
    to = publicId("signet", "address", destination);
    value = parseAmount(amount, assetFor("BTC"));
  } catch (error) { throw new TransferError((error as Error).message); }
  requireBtc(to !== from && to !== chains.signet.address, "Choose another Signet recipient. Example addresses are unavailable.");
  requireBtc(value >= minOutput, "Send at least 546 satoshis on Signet.");
  const transfer = Object.freeze({ from, to, value });
  const path = "/address/" + publicId("signet", "address", from) + "/utxo";
  const client = () => networkClient("signet", AbortSignal.any([signal, AbortSignal.timeout(15_000)]), request);
  function active() {
    signal.throwIfAborted();
    requireBtc(signer.active(), "Wallet locked. Reconnect to review again.");
  }
  active();
  const { read } = await client();
  const coins = confirmed(await (await read(path))!.json());
  const selected: Coin[] = [];
  const tx = new Transaction({ strictPrevoutValidation: true });
  tx.addOutputAddress(to, value, TEST_NETWORK);
  const outputBytes = 9 + tx.getOutput(0).script!.length;
  let inputs = 0n;
  let fee = 0n;
  let change = 0n;
  // Conservative bound for compressed native SegWit inputs and a P2WPKH change output.
  for (const coin of coins.slice(0, maxInputs)) {
    selected.push(coin);
    inputs += coin.amount;
    const base = BigInt(11 + 69 * selected.length + outputBytes) * rate;
    if (inputs < value + base) continue;
    const remainder = inputs - value - base - 31n * rate;
    change = remainder >= minOutput ? remainder : 0n;
    fee = inputs - value - change;
    break;
  }
  requireBtc(fee > 0n, "Insufficient confirmed Signet BTC for this amount and fee using up to 8 inputs.");
  await Promise.all(selected.map(async coin => {
    const result = await read("/tx/" + coin.txid + "/hex");
    requireBtc(result, "Missing previous Signet transaction.");
    const raw = hex.decode((await result.text()).trim());
    const previous = Transaction.fromRaw(raw, { allowUnknownOutputs: true });
    const output = previous.getOutput(coin.index);
    requireBtc(previous.id === coin.txid && previous.getOutputAddress(coin.index, TEST_NETWORK) === from &&
      output.amount === coin.amount && output.script, "Signet input verification failed.");
    tx.addInput({ txid: coin.txid, index: coin.index, nonWitnessUtxo: raw,
      witnessUtxo: { amount: coin.amount, script: output.script } });
  }));
  active();
  if (change) tx.addOutputAddress(from, change, TEST_NETWORK);
  requireBtc(tx.fee === fee, "Signet fees changed. Estimate again.");
  requireBtc(fee <= feeLimits.signet, "Network fee exceeds Kodofi’s 2,000 satoshi limit.");
  const expires = Date.now() + 90_000;
  let used = false;
  function fresh() {
    active();
    requireBtc(Date.now() < expires, "Estimate expired. Review again.");
  }
  async function submit() {
    requireBtc(!used, "This review has already been used.");
    used = true;
    fresh();
    const current = await client();
    const unspent = confirmed(await (await current.read(path))!.json());
    requireBtc(selected.every(a => unspent.some(b => a.txid === b.txid && a.index === b.index && a.amount === b.amount)),
      "Signet inputs changed. Review again.");
    fresh();
    const reviewed = hex.encode(tx.unsignedTx);
    await signer.sign(tx);
    fresh();
    requireBtc(tx.isFinal && hex.encode(tx.unsignedTx) === reviewed && tx.fee === fee, "Signed transaction differs from review.");
    const id = tx.id;
    const verified = await client();
    fresh();
    try {
      const response = await verified.read("/tx", tx.hex, "text/plain");
      return { id, uncertain: (await response!.text()).trim() !== id };
    } catch {
      // Once submission starts, cancellation cannot prove the network rejected it.
      return { id, uncertain: true };
    }
  }
  return Object.freeze({ transfer, fee, change, total: value + fee, inputCount: selected.length,
    available: coins.reduce((sum, item) => sum + item.amount, 0n), expires, submit });
}
