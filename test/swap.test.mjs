import { test } from "node:test";
import assert from "node:assert/strict";
import { Transaction } from "micro-eth-signer";
import { createVault } from "../src/vault.ts";
import { localConnection } from "../src/local-wallet.ts";
import { sepoliaId, chains } from "../src/testnets.ts";
import { usdc } from "../src/usdc.ts";
import { quoteSwap, reviewSwap, router, quoter, swapStatus, reviewedSwap } from "../src/swap.ts";

const owner = "0x" + "5".repeat(40);
const id = "0x" + "c".repeat(64);
const blockHash = "0x" + "b".repeat(64);
const word = n => BigInt(n).toString(16).padStart(64, "0");
const words = (...ns) => "0x" + ns.map(word).join("");
const signal = new AbortController().signal;
function setup() {
  const state = { chain: sepoliaId, address: owner, allowance: 0n, sends: [], balance: "0xde0b6b3a7640000",
    output: 1000000, receipts: null, calls: [], signed: [] };
  const request = async ({ method, params = [] }) => {
    state.calls.push(method);
    switch (method) {
      case "eth_accounts": return [state.address];
      case "eth_chainId": return state.chain;
      case "eth_blockNumber": return "0x32";
      case "eth_getBalance": return state.balance;
      case "eth_getTransactionCount": return "0x1";
      case "eth_estimateGas": return "0x186a0";
      case "eth_maxPriorityFeePerGas": return "0x1";
      case "eth_feeHistory": return { baseFeePerGas: ["0x2", "0x2"] };
      case "eth_call": {
        const [{ to, data }] = params;
        if (to === quoter) {
          assert.equal(params[1], "0x32");
          assert.equal(data.slice(0, 10), "0xc6a5026a");
          const fee = Number("0x" + data.slice(202, 266));
          return fee === 10000 ? "0x" : words(fee === 500 ? 1000000 : 800000, 34, 1, 100000);
        }
        if (to === router) return words(32, 2, 64, 128, 32, state.output, 0);
        assert.equal(to, usdc.sepolia);
        if (data.startsWith("0xdd62ed3e")) return words(state.allowance);
        if (data.startsWith("0x70a08231")) return words(2000000);
        if (data.startsWith("0x095ea7b3")) return words(1);
        assert.fail("Unexpected contract call");
      }
      case "eth_sendTransaction":
        state.sends.push(params[0]);
        if (state.reject) throw { code: 4001 };
        return id;
      case "eth_sendRawTransaction": {
        const tx = Transaction.fromHex(params[0]);
        state.signed.push(tx);
        return tx.hash;
      }
      case "eth_getTransactionReceipt": return state.receipts;
      case "eth_getTransactionByHash": return state.tx;
      default: assert.fail(method);
    }
  };
  const rpc = async (url, options) => {
    assert.equal(url, chains.sepolia.endpoint);
    const result = await request(JSON.parse(options.body));
    return Response.json({ result, id: 1, jsonrpc: "2.0" });
  };
  const quote = (input = "ETH") => quoteSwap(input, input === "ETH" ? "0.001" : "1", signal, rpc);
  const provider = { request };
  const review = async input => reviewSwap(provider, owner, await quote(input), signal);
  return { state, provider, quote, review, rpc };
}

test("quotes compare four pools at one block, use exact units and require Sepolia", async () => {
  const { quote, state, rpc } = setup();
  await assert.rejects(quoteSwap("USDC", "0.0000001", signal, rpc), /decimal/);
  await assert.rejects(quoteSwap("ETH", "0", signal, rpc), /greater/);
  assert.equal(state.calls.length, 0);
  const q = await quote();
  assert.equal(q.pools, 3);
  assert.equal(q.fee, 500);
  assert.equal(q.amount, 1000000000000000n);
  assert.equal(q.minimum, 995000n);
  assert.equal(q.expected, 1000000n);
  assert(!state.calls.includes("eth_accounts"));
  state.chain = "0x1";
  await assert.rejects(quote(), /identity/);
  assert.equal(state.calls.at(-1), "eth_chainId");
});

test("ETH swap fixes recipient, minimum, refund and deadline and submits only once", async () => {
  const { state, review, rpc } = setup();
  const r = await review();
  const { tx } = r;
  assert.equal(r.step, "swap");
  assert.equal(tx.to, router);
  assert.equal(tx.chainId, sepoliaId);
  assert.equal(tx.from, owner);
  assert.equal(BigInt(tx.value), r.quote.amount);
  assert.ok(tx.data.startsWith("0x5ae401dc" + word(r.deadline)));
  assert.ok(tx.data.includes("04e45aaf"));
  assert.ok(tx.data.includes(word(owner) + word(r.quote.amount) + word(r.quote.minimum)));
  assert.ok(tx.data.includes("12210e8a"));
  assert.ok(!reviewedSwap(tx, owner));
  assert.equal(state.sends.length, 0);
  assert.equal(await r.submit(), id);
  await assert.rejects(r.submit(), /Already/);
  assert.deepEqual(state.sends, [tx]);
  assert.ok(!reviewedSwap(tx, owner));
  assert.equal(await swapStatus(r, id, signal, rpc), "pending");
  const shared = { blockHash, blockNumber: "0x34", from: owner, to: router };
  state.receipts = { ...shared, transactionHash: id, status: "0x1" };
  state.tx = { ...shared, hash: id, value: tx.value, input: tx.data, chainId: sepoliaId };
  assert.equal(await swapStatus(r, id, signal, rpc), "confirmed");
  state.receipts.status = "0x0";
  assert.equal(await swapStatus(r, id, signal, rpc), "failed");
  state.tx.input = "0x";
  await assert.rejects(swapStatus(r, id, signal, rpc), /match/);
});

test("USDC resets a different allowance, approves the exact input, and unwraps ETH to the same owner", async () => {
  const { state, review } = setup();
  state.allowance = 10n;
  const reset = await review("USDC");
  assert.equal(reset.step, "reset");
  assert.equal(reset.tx.data, "0x095ea7b3" + word(router) + word(0));
  await reset.submit();
  state.allowance = 0n;
  const approve = await review("USDC");
  assert.equal(approve.step, "approve");
  assert.equal(approve.tx.to, usdc.sepolia);
  assert.equal(approve.tx.data, "0x095ea7b3" + word(router) + word(1000000));
  await approve.submit();
  assert.equal(state.sends.length, 2);
  state.allowance = 1000000n;
  const trade = await review("USDC");
  assert.equal(trade.step, "swap");
  assert.equal(trade.tx.value, "0x0");
  assert.ok(trade.tx.data.includes(word(router) + word(1000000) + word(trade.quote.minimum)));
  assert.ok(trade.tx.data.includes("49404b7c" + word(trade.quote.minimum) + word(owner)));
  await trade.submit();
  assert.equal(state.sends.length, 3);
});

test("changes to allowance, simulation, balance, account or chain prevent wallet submission", async () => {
  for (const change of [{ allowance: 1n }, { output: 994999 }, { balance: "0x0" }, { address: router }, { chain: "0x1" }]) {
    const { review, state } = setup();
    state.allowance = 1000000n;
    const r = await review("USDC");
    Object.assign(state, change);
    await assert.rejects(r.submit());
    assert.equal(state.sends.length, 0);
  }
});

test("forged, expired, cancelled and declined reviews cannot submit again", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const { provider, quote, state, review } = setup();
  const q = await quote();
  await assert.rejects(reviewSwap(provider, owner, { ...q, minimum: 0n }, signal), /expired/);
  const stop = new AbortController();
  const r = await reviewSwap(provider, owner, q, stop.signal);
  stop.abort();
  await assert.rejects(r.submit(), { name: "AbortError" });
  const old = await review();
  t.mock.timers.tick(61000);
  await assert.rejects(old.submit(), /expired/);
  assert.equal(state.sends.length, 0);
  state.reject = true;
  const rejected = await review();
  await assert.rejects(rejected.submit(), /declined/);
  await assert.rejects(rejected.submit(), /Already/);
  assert.equal(state.sends.length, 1);
});

test("a disposable local account signs only the exact reviewed call with broadcast intercepted", async () => {
  const { rpc, state, quote } = setup();
  const password = crypto.randomUUID();
  const { accounts, backup } = await createVault(password);
  const wallet = localConnection("sepolia", accounts, backup, () => {}, rpc);
  const q = await quote();
  const r = await reviewSwap(wallet.ethereum, wallet.address, q, signal);
  const approve = submit => wallet.local.approve(password, signal, q.expires, submit);
  await assert.rejects(approve(() => wallet.ethereum.request({ method: "eth_sendTransaction", params: [{ ...r.tx }] })));
  assert.equal(state.signed.length, 0);
  await approve(r.submit);
  assert.equal(state.signed.length, 1);
  const [signed] = state.signed;
  assert.equal(signed.sender, accounts.sepolia);
  assert.equal(signed.raw.data, r.tx.data);
  assert.equal(signed.raw.to.toLowerCase(), router.toLowerCase());
  assert.equal(signed.raw.value, q.amount);
  wallet.release();
});
