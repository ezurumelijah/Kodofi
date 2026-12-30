import { test } from "node:test";
import assert from "node:assert/strict";
import { chains, publicId, explorerLink, lookup } from "../src/testnets.ts";
import { matchesNetwork } from "../src/addresses.ts";
import { usdc, encodeUsdc, tokenAddress } from "../src/usdc.ts";
import { TOKEN_PROGRAM_ADDRESS } from "@solana-program/token";

const identity = {
  sepolia: "0xaa36a7",
  devnet: "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG",
  signet: "00000008819873e925422c1ff0f99f7cc9bbb232af63a077a480a3633bee1ef6",
};
function fixture(chain, kind, responses, genesis = identity[chain]) {
  const id = chains[chain][kind];
  const expected = [genesis, ...responses];
  const calls = [];
  const signal = new AbortController().signal;
  const request = async (url, options) => {
    assert.equal(options.signal, signal);
    assert.equal(options.credentials, "omit");
    assert.equal(options.referrerPolicy, "no-referrer");
    assert.equal(options.redirect, "error");
    assert.ok(url.startsWith(chains[chain].endpoint));
    const next = expected.shift();
    assert.notEqual(next, undefined);
    if (options.body) {
      const body = JSON.parse(options.body);
      calls.push(body.method);
      assert.equal(url, chains[chain].endpoint);
      if (body.method === "getSignatureStatuses") assert.deepEqual(body.params, [[id], { searchTransactionHistory: true }]);
      return Response.json({ id: 1, jsonrpc: "2.0", result: next });
    }
    calls.push(url.slice(chains[chain].endpoint.length));
    return next instanceof Response ? next : typeof next === "string" ? new Response(next) : Response.json(next);
  };
  return { calls, result: lookup(chain, kind, id, signal, request) };
}

test("validate testnet addresses, hashes and explorer destinations before making requests", async () => {
  for (const [chain, sample] of Object.entries(chains)) {
    for (const kind of ["address", "tx"]) {
      const id = sample[kind];
      assert.equal(publicId(chain, kind, " " + id), id);
      const link = new URL(explorerLink(chain, kind, id));
      assert.equal(link.origin, new URL(sample.explorer).origin);
      assert.ok(link.pathname.endsWith("/" + kind + "/" + id));
      assert.equal(link.search, chain === "devnet" ? "?cluster=devnet" : "");
      for (const bad of [id + "/../", "https://example.com", "KODO-USDC-SOL-ACED8220", id.slice(0, -10)]) {
        let contacted = false;
        await assert.rejects(lookup(chain, kind, bad, new AbortController().signal, () => { contacted = true; }), /valid/);
        assert.equal(contacted, false);
      }
    }
  }
});

test("Signet allows test prefixes and keeps mainnet validation separate", () => {
  const main = "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa";
  for (const addr of [chains.signet.address, "mipcBbFg9gMiCh81Kj8tqqdgoZub1ZJRfn"]) {
    assert.equal(publicId("signet", "address", addr), addr);
    assert.equal(matchesNetwork(addr, "BTC"), false);
  }
  assert.throws(() => publicId("signet", "address", main));
  assert.equal(publicId("signet", "address", chains.signet.address.toUpperCase()), chains.signet.address);
});

test("no public identifier is sent until the endpoint matches the selected testnet", async () => {
  for (const chain of Object.keys(chains)) {
    const { calls, result } = fixture(chain, "address", [], "wrong");
    await assert.rejects(result, /identity/);
    assert.equal(calls.length, 1);
  }
});

test("canceling during the identity check prevents the next request", async () => {
  const controller = new AbortController();
  let calls = 0;
  const request = async () => {
    calls++;
    controller.abort();
    return Response.json({ id: 1, jsonrpc: "2.0", result: identity.sepolia });
  };
  await assert.rejects(lookup("sepolia", "address", chains.sepolia.address, controller.signal, request), { name: "AbortError" });
  assert.equal(calls, 1);
});

test("Sepolia uses integer wei and differentiates a pending transaction from a missing one", async () => {
  const { result, calls } = fixture("sepolia", "address", ["0x10000000000000001"]);
  assert.equal((await result).units, 18446744073709551617n);
  assert.deepEqual(calls, ["eth_chainId", "eth_getBalance"]);
  assert.equal((await fixture("sepolia", "tx", [null, null]).result).status, "Not found");
  const tx = { hash: chains.sepolia.tx, blockNumber: null };
  assert.equal((await fixture("sepolia", "tx", [null, tx]).result).status, "Pending");
});

test("a reverted Sepolia transaction is failed even with multiple confirmations", async () => {
  const common = { from: chains.sepolia.address, to: "0x" + "2".repeat(40), blockNumber: "0xa", blockHash: "0x" + "a".repeat(64) };
  const receipt = { ...common, transactionHash: chains.sepolia.tx, status: "0x0", gasUsed: "0x5208", effectiveGasPrice: "0xa" };
  const tx = { ...common, hash: chains.sepolia.tx, value: "0x1" };
  const result = await fixture("sepolia", "tx", [receipt, "0xc", tx]).result;
  assert.equal(result.status, "Failed");
  assert.equal(result.confirmations, 3);
  assert.equal(result.receipt.fee, 210000n);
  assert.equal(result.receipt.value, 1n);
  await assert.rejects(fixture("sepolia", "tx", [receipt, "0xc", { ...tx, chainId: "0x1" }]).result);
  await assert.rejects(fixture("sepolia", "tx", [receipt, "0xc", { ...tx, blockHash: "0x" + "b".repeat(64) }]).result);
  await assert.rejects(fixture("sepolia", "tx", [receipt, "0x9"]).result);
  await assert.rejects(fixture("sepolia", "tx", [{ ...receipt, transactionHash: "wrong" }]).result);
});

test("USDC receipts match contract logs on Sepolia and associated accounts on Devnet", async () => {
  const from = chains.sepolia.address;
  const to = "0x" + "a".repeat(40);
  const common = { from, to: usdc.sepolia, blockNumber: "0x2", blockHash: "0x" + "a".repeat(64) };
  const tx = { ...common, hash: chains.sepolia.tx, value: "0x0", input: encodeUsdc(to, 17n) };
  const log = { address: common.to, topics: ["0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef",
    "0x" + from.slice(2).padStart(64, "0"), "0x" + to.slice(2).padStart(64, "0")], data: "0x" + "11".padStart(64, "0") };
  const eth = logs => fixture("sepolia", "tx", [{ ...common, logs, transactionHash: chains.sepolia.tx,
    status: "0x1", gasUsed: "0x1", effectiveGasPrice: "0x1" }, "0x3", tx]).result;
  assert.deepEqual((await eth([log])).receipt.token, { to, value: 17n });
  assert.equal((await eth([])).receipt.token, undefined);
  const authority = chains.devnet.address;
  const owner = "1".repeat(32);
  const info = { authority, source: await tokenAddress(authority), destination: await tokenAddress(owner),
    mint: usdc.devnet, tokenAmount: { amount: "77", decimals: 6 } };
  const record = { slot: 85, meta: { err: null, fee: 5000, postTokenBalances: [{ accountIndex: 0, mint: usdc.devnet, owner }] },
    transaction: { signatures: [chains.devnet.tx], message: { accountKeys: [{ pubkey: info.destination }],
      instructions: [{ programId: TOKEN_PROGRAM_ADDRESS, parsed: { type: "transferChecked", info } }] } } };
  const sol = () => fixture("devnet", "tx", [{ value: [{ confirmationStatus: "finalized", confirmations: null, err: null, slot: 85 }] }, record]).result;
  assert.deepEqual((await sol()).receipt.transfer, { from: authority, to: owner, token: true, value: 77n });
  info.mint = authority;
  assert.equal((await sol()).receipt.transfer, undefined);
});

test("Devnet handles finality, failed instructions, unknown signatures and unsafe numbers", async () => {
  const get = (tx, record = null) => fixture("devnet", "tx", [{ value: [tx] }, record]).result;
  const tx = { confirmationStatus: "finalized", confirmations: null, err: null, slot: 85 };
  assert.equal((await get(null)).status, "Not found");
  assert.deepEqual(await get(tx), { kind: "tx", status: "Finalized", detail: "Slot 85" });
  const record = { slot: 85, meta: { err: null, fee: 5000 }, transaction: { signatures: [chains.devnet.tx],
    message: { instructions: [{ programId: "1".repeat(32), parsed: { type: "transfer",
      info: { source: chains.devnet.address, destination: "1".repeat(32), lamports: 17 } } }] } } };
  assert.equal((await get(tx, record)).receipt.transfer.value, 17n);
  await assert.rejects(get(tx, { ...record, slot: 84 }));
  await assert.rejects(get(tx, { ...record, meta: { fee: 5000, err: "failure" } }));
  assert.equal((await get({ ...tx, err: { InstructionError: [1, "error"] } })).status, "Failed");
  assert.equal((await get({ ...tx, confirmationStatus: "confirmed", confirmations: 7 })).confirmations, 7);
  await assert.rejects(fixture("devnet", "address", [{ context: { slot: 1 }, value: 2 ** 54 }]).result);
  assert.equal((await fixture("devnet", "address", [{ context: { slot: 1 }, value: 0 }]).result).units, 0n);
});

test("Signet reports confirmed outputs and counts the inclusion block once", async () => {
  const addr = { address: chains.signet.address, chain_stats: { funded_txo_sum: 943, spent_txo_sum: 623 },
    mempool_stats: { funded_txo_sum: 500, spent_txo_sum: 0 } };
  assert.equal((await fixture("signet", "address", [addr]).result).units, 320n);
  const tx = { txid: chains.signet.tx, status: { confirmed: true, block_height: 500 } };
  assert.equal((await fixture("signet", "tx", [tx, "500"]).result).confirmations, 1);
  assert.equal((await fixture("signet", "tx", [{ ...tx, status: { confirmed: false } }]).result).status, "Pending");
  assert.equal((await fixture("signet", "tx", [new Response("", { status: 404 })]).result).status, "Not found");
  await assert.rejects(fixture("signet", "tx", [new Response("", { status: 429 })]).result, /limit/);
});
