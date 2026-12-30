import { test } from "node:test";
import assert from "node:assert/strict";
import { estimate, UncertainSubmission, reviewLifetime } from "../src/sepolia.ts";
import { chains, sepoliaId } from "../src/testnets.ts";
import { examples } from "../src/addresses.ts";

const from = "0x" + "1".repeat(40);
const to = "0x" + "2".repeat(40);
const hash = "0x" + "a".repeat(64);

function harness() {
  const abort = new AbortController();
  const methods = {
    eth_accounts: [from], eth_chainId: sepoliaId, eth_getBalance: "0x10000000000000000",
    eth_estimateGas: "0x5208", eth_feeHistory: { baseFeePerGas: ["0x8", "0xa"] },
    eth_maxPriorityFeePerGas: "0x2", eth_sendTransaction: hash, eth_getCode: "0x", eth_call: "0x",
  };
  const calls = [];
  const wallet = { request: async args => {
    calls.push(args);
    const response = methods[args.method];
    return typeof response === "function" ? response() : response;
  } };
  return { calls, methods, abort, sends: () => calls.filter(x => x.method === "eth_sendTransaction"),
    quote: (target = to, amount = "0.000000000000000001") => estimate(wallet, from, target, amount, abort.signal) };
}

test("one wei, exact EIP-1559 fee math and a single explicit wallet request", async () => {
  const { quote, sends, calls } = harness();
  const reviewed = await quote();
  assert.equal(reviewed.estimatedFee, 252000n);
  assert.equal(reviewed.maxFee, 462000n);
  assert.equal(reviewed.total, 462001n);
  assert.deepEqual(calls.find(x => x.method === "eth_estimateGas").params, [{ from, to, value: "0x1" }]);
  assert.equal(sends().length, 0);
  const first = reviewed.submit();
  await assert.rejects(reviewed.submit(), /Already/);
  assert.equal(await first, hash);
  assert.deepEqual(sends(), [{ method: "eth_sendTransaction", params: [{
    from, to, value: "0x1", chainId: "0xaa36a7", type: "0x2", gas: "0x5208",
    maxPriorityFeePerGas: "0x2", maxFeePerGas: "0x16",
  }] }]);
});

test("Sepolia simulation and fee cap stop failed or changed requests before the approval prompt", async () => {
  for (const [key, value] of [["eth_call", null], ["eth_getCode", "garbage"], ["eth_estimateGas", "0x10000000000000"]]) {
    const h = harness();
    h.methods[key] = value;
    await assert.rejects(h.quote(), /simulation|limit/);
    assert.equal(h.sends().length, 0);
  }
  const h = harness();
  const q = await h.quote();
  h.methods.eth_getCode = "0x60";
  await assert.rejects(q.submit(), /code changed/);
  assert.equal(h.sends().length, 0);
  assert.equal((await h.quote()).contract, true);
  await assert.rejects(h.quote("0x" + "0".repeat(36) + "dEaD"), /burn/);
});

test("invalid recipients and amounts fail before the first wallet read", async () => {
  const { calls, quote } = harness();
  for (const target of ["", "0x" + "0".repeat(40), from, examples.ETH, chains.sepolia.address,
    examples.ETH.replace("A", "a"), "ethereum:" + to, "KODO-ETH-ETH-ABC12345"]) {
    await assert.rejects(quote(target));
  }
  for (const amount of ["", "0", "-1", "1e3", "0.0000000000000000001"]) await assert.rejects(quote(to, amount));
  assert.deepEqual(calls, []);
});

test("wrong chain, switched accounts, stale balance and canceled sessions cannot send", async () => {
  for (const change of [
    h => h.methods.eth_chainId = "0x1", h => h.methods.eth_accounts = [to],
    h => h.methods.eth_getBalance = "0x1", h => h.abort.abort(),
    h => h.methods.eth_getBalance = () => { h.methods.eth_chainId = "0x1"; return "0x100000"; },
    h => h.methods.eth_chainId = () => { h.abort.abort(); return sepoliaId; },
  ]) {
    const h = harness();
    const reviewed = await h.quote();
    change(h);
    await assert.rejects(reviewed.submit());
    assert.equal(h.sends().length, 0);
  }
});

test("estimation refuses mainnet, invalid gas responses and unaffordable maximum fees", async () => {
  for (const override of [{ eth_chainId: "0x1" }, { eth_getBalance: "0x40000" }, { eth_feeHistory: {} },
    { eth_estimateGas: "0x0" }, { eth_maxPriorityFeePerGas: "not hex" }]) {
    const h = harness();
    Object.assign(h.methods, override);
    await assert.rejects(h.quote());
    assert.equal(h.sends().length, 0);
  }
});

test("expired quotes cannot reach the signing prompt", async context => {
  context.mock.timers.enable({ apis: ["Date"], now: 1000 });
  const h = harness();
  const review = await h.quote();
  context.mock.timers.tick(reviewLifetime);
  await assert.rejects(review.submit(), /expired/);
  assert.equal(h.sends().length, 0);
});

test("decline, timeout and malformed wallet result never trigger a second submission", async () => {
  for (const response of [() => { throw { code: 4001 }; }, () => { throw new Error("timeout"); }, "0xab"]) {
    const h = harness();
    h.methods.eth_sendTransaction = response;
    const reviewed = await h.quote();
    await assert.rejects(reviewed.submit(), error => /declined/.test(error.message) || error instanceof UncertainSubmission);
    await assert.rejects(reviewed.submit(), /Already/);
    assert.equal(h.sends().length, 1);
  }
});
