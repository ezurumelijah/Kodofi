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
  const review = async input => reviewSwap(provider, owner, await quote(input), signal, rpc);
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

test("a signing-only extension can review 0.01 ETH with 0.05 ETH, using Sepolia reads at review and submission", async () => {
  const { provider, state, rpc } = setup();
  state.balance = "0xb1a2bc2ec50000";
  const extension = [];
  const signingOnly = { request(options) {
    extension.push(options.method);
    assert.ok(["eth_accounts", "eth_chainId", "eth_sendTransaction"].includes(options.method));
    return provider.request(options);
  } };
  const reads = [];
  const read = (url, options) => {
    const { method } = JSON.parse(options.body);
    assert.ok(!/send|accounts|sign/i.test(method));
    reads.push(method);
    return rpc(url, options);
  };
  const q = await quoteSwap("ETH", "0.01", signal, rpc);
  const r = await reviewSwap(signingOnly, owner, q, signal, read);
  assert.equal(BigInt(r.tx.value), 10n ** 16n);
  assert.equal(extension.includes("eth_sendTransaction"), false);
  assert.equal(reads[0], "eth_chainId");
  reads.length = 0;
  await r.submit();
  assert.deepEqual(reads, ["eth_chainId", "eth_getBalance", "eth_call"]);
  assert.equal(extension.at(-1), "eth_sendTransaction");
  assert.equal(state.sends.length, 1);
});

test("wrong network, failed reads and simulation errors stop before the wallet prompt", async () => {
  for (const [failure, message] of [["eth_chainId", /verify Sepolia/], ["eth_getBalance", /ETH balance/],
    ["eth_estimateGas", /network fee/], ["eth_feeHistory", /network fee/], ["eth_call", /simulation failed/]]) {
    const { provider, state, rpc, quote } = setup();
    const q = await quote();
    const methods = [];
    const read = (url, options) => {
      const { method } = JSON.parse(options.body);
      methods.push(method);
      if (method !== failure) return rpc(url, options);
      if (failure === "eth_chainId") return Response.json({ id: 1, jsonrpc: "2.0", result: "0x1" });
      throw new Error("untrusted provider message");
    };
    await assert.rejects(reviewSwap(provider, owner, q, signal, read), message);
    if (failure === "eth_chainId") assert.deepEqual(methods, ["eth_chainId"]);
    assert.equal(state.sends.length, 0);
  }
});

test("signer and public endpoint must both stay on Sepolia before a swap can be submitted", async () => {
  for (const change of ["wallet", "node", "account"]) {
    const { provider, state, rpc, quote } = setup();
    let changed = false;
    const read = (url, options) => changed && change === "node"
      ? Response.json({ id: 1, jsonrpc: "2.0", result: "0x1" }) : rpc(url, options);
    const review = await reviewSwap(provider, owner, await quote(), signal, read);
    changed = true;
    if (change === "account") state.address = router;
    if (change === "wallet") state.chain = "0x1";
    await assert.rejects(review.submit(), /Select Ethereum Sepolia|Account changed|verify Sepolia/);
    assert.equal(state.sends.length, 0);
  }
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
  assert.deepEqual(await swapStatus(r, id, signal, rpc), { status: "pending" });
  const shared = { blockHash, blockNumber: "0x34", from: owner, to: router };
  state.receipts = { ...shared, transactionHash: id, status: "0x1" };
  state.tx = { ...shared, hash: id, value: tx.value, input: tx.data, chainId: sepoliaId };
  assert.deepEqual(await swapStatus(r, id, signal, rpc), { status: "confirmed" });
  state.receipts.status = "0x0";
  assert.deepEqual(await swapStatus(r, id, signal, rpc), { status: "failed" });
  state.tx.input = "0x";
  await assert.rejects(swapStatus(r, id, signal, rpc), /match/);
});

test("USDC received comes from the matching pool transfer, never an estimate or an unrelated log", async () => {
  const { state, review, rpc } = setup();
  const r = await review();
  const shared = { blockHash, blockNumber: "0x34", from: owner, to: router };
  state.tx = { ...shared, hash: id, value: r.tx.value, input: r.tx.data, chainId: sepoliaId };
  const log = { address: usdc.sepolia.toLowerCase(), transactionHash: id, blockHash, removed: false,
    topics: ["0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef", words(1234), words(owner)],
    data: words(1000501) };
  const result = (logs, status = "0x1") => {
    state.receipts = { ...shared, transactionHash: id, status, logs };
    return swapStatus(r, id, signal, rpc);
  };
  assert.deepEqual(await result([{ address: router }, log]), { status: "confirmed", usdcReceived: 1000501n });
  assert.deepEqual(await result([log], "0x0"), { status: "failed" });
  for (const change of [{ address: router }, { blockHash: id }, { transactionHash: blockHash }, { removed: true },
    { data: words(r.quote.minimum - 1n) }, { data: "0xinvalid" }, { topics: [...log.topics.slice(0, 2), words(999)] }]) {
    assert.deepEqual(await result([{ ...log, ...change }]), { status: "confirmed" });
  }
  assert.deepEqual(await result([log, log]), { status: "confirmed" });
});

test("a USDC approval or reset needs a matching permission event for this router and never counts as ETH received", async () => {
  const { state, review, rpc } = setup();
  const shared = { blockHash, blockNumber: "0x34", from: owner, to: usdc.sepolia };
  for (const amount of [1000000n, 0n]) {
    const r = await review("USDC");
    state.tx = { ...shared, hash: id, value: r.tx.value, input: r.tx.data, chainId: sepoliaId };
    const log = { address: usdc.sepolia, transactionHash: id, blockHash, removed: false, data: words(amount),
      topics: ["0x8c5be1e5ebec7d5bd14f71427d1e84f3dd0314c0f7b2291e5b200ac8c7c3b925", words(owner), words(router)] };
    state.receipts = { ...shared, transactionHash: id, status: "0x1", logs: [log] };
    assert.deepEqual(await swapStatus(r, id, signal, rpc), { status: "confirmed", usdcApproved: amount });
    for (const change of [{ address: router }, { data: words(42) }, { removed: true }, { blockHash: id },
      { topics: [log.topics[0], words(321), words(router)] }, { topics: [log.topics[0], words(owner), words(123)] }]) {
      state.receipts.logs = [{ ...log, ...change }];
      await assert.rejects(swapStatus(r, id, signal, rpc), /permission/);
    }
    state.allowance = 10n;
  }
});

test("USDC to ETH verifies the exact USDC spend and native ETH credit to the sender before gas", async () => {
  const { state, review, rpc } = setup();
  state.allowance = 1000000n;
  const r = await review("USDC");
  const shared = { blockHash, blockNumber: "0x34", from: owner, to: router };
  state.tx = { ...shared, hash: id, value: r.tx.value, input: r.tx.data, chainId: sepoliaId };
  const transfer = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
  const paid = { address: usdc.sepolia, transactionHash: id, blockHash, removed: false, data: words(1000000),
    topics: [transfer, words(owner), words(1234)] };
  const credit = { ...paid, address: "0xfffffffffffffffffffffffffffffffffffffffe", data: words(1000200),
    topics: [transfer, words(router), words(owner)] };
  const result = (logs, status = "0x1") => {
    state.receipts = { ...shared, transactionHash: id, status, logs };
    return swapStatus(r, id, signal, rpc);
  };
  assert.deepEqual(await result([paid, credit]), { status: "confirmed",
    reverseSwap: { usdcPaid: 1000000n, ethReceived: 1000200n } });
  assert.deepEqual(await result([paid, credit], "0x0"), { status: "failed" });
  for (const logs of [[paid], [credit], [paid, credit, credit], [{ ...paid, data: words(1) }, credit]]) {
    assert.deepEqual(await result(logs), { status: "confirmed" });
  }
  for (const change of [{ address: router }, { removed: true }, { blockHash: id }, { transactionHash: blockHash },
    { data: words(r.quote.minimum - 1n) }, { topics: [transfer, words(123), words(owner)] },
    { topics: [transfer, words(router), words(123)] }]) {
    assert.deepEqual(await result([paid, { ...credit, ...change }]), { status: "confirmed" });
  }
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
  const { provider, quote, state, review, rpc } = setup();
  const q = await quote();
  await assert.rejects(reviewSwap(provider, owner, { ...q, minimum: 0n }, signal, rpc), /expired/);
  const stop = new AbortController();
  const r = await reviewSwap(provider, owner, q, stop.signal, rpc);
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
  const r = await reviewSwap(wallet.ethereum, wallet.address, q, signal, rpc);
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
