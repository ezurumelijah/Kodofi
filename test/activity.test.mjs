import { test } from "node:test";
import assert from "node:assert/strict";
import { activityPage, activityLimit, newestFirst, recentActivity } from "../src/activity.ts";
import { chains } from "../src/testnets.ts";

const genesis = {
  bnb: "0x61",
  sepolia: { hash: "0x25a5cc106eea7138acab33231d7160d69cb777ee0c2c553fcddf5138993e6dd9" },
  devnet: "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG",
  signet: "00000008819873e925422c1ff0f99f7cc9bbb232af63a077a480a3633bee1ef6",
};

function fixture(chain, records, identity = genesis[chain], address = chains[chain].address) {
  const controller = new AbortController();
  const calls = [];
  const request = async (url, options) => {
    assert.equal(options.credentials, "omit");
    assert.equal(options.referrerPolicy, "no-referrer");
    assert.equal(options.cache, "no-store");
    assert.equal(options.redirect, "error");
    assert.equal(options.signal, controller.signal);
    const body = options.body && JSON.parse(options.body);
    calls.push(body || url);
    const result = calls.length === 1 ? identity : chain === "sepolia" ? { items: records } : records;
    if (result instanceof Response) return result;
    if (chain === "bnb") {
      assert.equal(url, chains.bnb.endpoint);
      if (Array.isArray(body)) return Response.json(body.map(({ id, params }) => ({ id, jsonrpc: "2.0",
        result: { number: params[0], transactions: records } })));
      return Response.json({ jsonrpc: "2.0", id: 1, result: calls.length === 1 ? identity : "0x2f" });
    }
    if (chain === "devnet") {
      assert.equal(url, chains.devnet.endpoint);
      return Response.json({ jsonrpc: "2.0", id: 1, result });
    }
    return typeof result === "string" ? new Response(result) : Response.json(result);
  };
  return { calls, controller, result: recentActivity(chain, address, controller.signal, request) };
}

const from = { hash: chains.sepolia.address };
const to = { hash: "0x" + "1".repeat(40) };
const eth = {
  hash: chains.sepolia.tx, from, to, timestamp: "2026-07-01T16:20:00.000000Z",
  status: "ok", result: "success", block_number: 500, value: "1234567890123456789",
};
const sol = { signature: chains.devnet.tx, slot: 184, confirmationStatus: "finalized", blockTime: 1200, err: null };
const output = value => ({ scriptpubkey_address: chains.signet.address, value });
const btc = {
  txid: chains.signet.tx, status: { confirmed: true, block_time: 900, block_height: 450 },
  vin: [{ prevout: output(1200) }, { prevout: output(600) }],
  vout: [output(300), output(100), { scriptpubkey_address: "other", value: 1200 }],
};

test("validate the network and public address before sharing any account history request", async () => {
  for (const chain of Object.keys(chains)) {
    const bad = fixture(chain, [], undefined, "../secret");
    await assert.rejects(bad.result, /valid/);
    assert.deepEqual(bad.calls, []);
    const wrong = fixture(chain, [], { hash: "other" });
    await assert.rejects(wrong.result, /network|identity/i);
    assert.equal(wrong.calls.length, 1);
    assert(!JSON.stringify(wrong.calls).includes(chains[chain].address));
    const late = fixture(chain, []);
    late.controller.abort();
    await assert.rejects(late.result, { name: "AbortError" });
    assert.equal(late.calls.length, 1);
    assert.deepEqual(await fixture(chain, []).result, []);
  }
});

test("Blockscout keeps integer wei, direction and time, without claiming failed or pending ETH moved", async () => {
  const { calls, result } = fixture("sepolia", [eth, eth]);
  assert.deepEqual(await result, [{
    id: eth.hash, chain: "sepolia", time: Date.parse(eth.timestamp), height: 500, amount: 1234567890123456789n,
    action: "Sent", status: "Confirmed",
  }]);
  assert.deepEqual(calls, ["/blocks/0", "/addresses/" + from.hash + "/transactions"]
    .map(path => chains.sepolia.explorer + "/api/v2" + path));
  const read = async changes => (await fixture("sepolia", [{ ...eth, ...changes }]).result)[0];
  assert.equal((await read({ from: to, to: from })).action, "Received");
  assert.equal((await read({ to: from })).action, "Self");
  assert.equal((await read({ value: "0" })).action, "Transaction");
  assert.equal((await read({ value: "0", raw_input: "0x12345678" })).action, "Contract");
  const failed = await read({ status: "error" });
  assert.equal(failed.status, "Failed");
  assert.equal(failed.amount, undefined);
  const pending = await read({ result: "pending", status: null, block_number: null, timestamp: null });
  assert.equal(pending.status, "Pending");
  assert.equal(pending.amount, undefined);
  assert.equal(pending.time, null);
});

test("Solana signatures include account references without claiming SOL payment amounts", async () => {
  const { result, calls } = fixture("devnet", [sol]);
  assert.deepEqual(await result, [{
    id: sol.signature, chain: "devnet", action: "Transaction", status: "Finalized", time: 1200000, height: 184,
  }]);
  assert.equal(calls[0].method, "getGenesisHash");
  assert.equal(calls[1].method, "getSignaturesForAddress");
  assert.deepEqual(calls[1].params, [chains.devnet.address, { limit: activityLimit, commitment: "confirmed" }]);
  const [failed] = await fixture("devnet", [{ ...sol, blockTime: null, err: { code: 1 } }]).result;
  assert.equal(failed.status, "Failed");
  assert.equal(failed.time, null);
});

test("Signet nets all owned inputs and outputs and handles coinbase and pending records", async () => {
  const { result, calls } = fixture("signet", [btc]);
  assert.deepEqual(await result, [{
    id: btc.txid, chain: "signet", time: 900000, action: "Net debit", amount: 1400n, status: "Confirmed", height: 450,
  }]);
  assert.equal(calls[1], chains.signet.endpoint + "/address/" + chains.signet.address + "/txs");
  const [credit] = await fixture("signet", [{ ...btc, vin: [{ is_coinbase: true, prevout: null }] }]).result;
  assert.equal(credit.amount, 400n);
  assert.equal(credit.action, "Net credit");
  const [pending] = await fixture("signet", [{ ...btc, status: { confirmed: false } }]).result;
  assert.equal(pending.status, "Pending");
  assert.equal(pending.time, null);
});

test("reject unrelated, malformed and unsafe records and distinguish errors from empty histories", async () => {
  for (const [chain, record] of [
    ["sepolia", { ...eth, from: to }], ["sepolia", { ...eth, value: "1e5" }],
    ["sepolia", { ...eth, status: "unknown" }], ["devnet", { ...sol, signature: "bad" }],
    ["devnet", { ...sol, blockTime: Number.MAX_SAFE_INTEGER }], ["devnet", { ...sol, confirmationStatus: null }],
    ["signet", { ...btc, vin: [], vout: [] }], ["signet", { ...btc, vin: [{ prevout: null }] }],
    ["signet", { ...btc, vout: [output(1.1)] }],
  ]) await assert.rejects(fixture(chain, [record]).result);
  await assert.rejects(fixture("devnet", new Response("", { status: 429 })).result, /limit/);
});

test("cap history per network and place pending records first and unknown times last", async () => {
  const rows = Array.from({ length: 20 }, (_, i) => ({ ...eth, hash: "0x" + i.toString(16).padStart(64, "0") }));
  assert.equal((await fixture("sepolia", rows).result).length, activityLimit);
  const entries = [
    { status: "Finalized", time: null }, { status: "Confirmed", time: 5 },
    { status: "Pending", time: null }, { status: "Failed", time: 30 },
  ];
  assert.deepEqual(entries.sort(newestFirst).map(e => e.status), ["Pending", "Failed", "Confirmed", "Finalized"]);
});

test("Sepolia pages use validated Blockscout cursors and keep all 50 rows while Receive stays bounded", async () => {
  const signal = new AbortController().signal;
  const items = Array.from({ length: 50 }, (_, i) => ({ ...eth, hash: "0x" + i.toString(16).padStart(64, "0") }));
  const urls = [];
  const fetchPage = async url => {
    urls.push(url);
    if (url.endsWith("/blocks/0")) return Response.json(genesis.sepolia);
    return Response.json({ items, next_page_params: { index: 0, block_number: 42, value: "10000",
      fee: "123", hash: items.at(-1).hash, filter: "fake", url: "https://invalid.test" } });
  };
  const page = cursor => activityPage("sepolia", from.hash, signal, cursor, fetchPage);
  const first = await page();
  assert.equal(first.rows.length, 50);
  assert.equal((await page(first.next)).next, undefined);
  assert.equal(urls.length, 4);
  assert.equal(urls[2], urls[0]);
  assert.equal(urls[3], urls[1] + "?block_number=42&index=0&fee=123&value=10000&hash=" + items.at(-1).hash);
  await assert.rejects(page({ chain: "signet", before: btc.txid }));
  assert.equal(urls.length, 4);
});

test("Solana and Signet continue from the last signature or last confirmed transaction", async () => {
  const signal = new AbortController().signal;
  const solRows = Array.from({ length: 10 }, () => sol);
  const solRequest = async (_, opts) => {
    const { method, params } = JSON.parse(opts.body);
    const result = method === "getGenesisHash" ? genesis.devnet : params[1].before ? [] : solRows;
    if (params[1]?.before) assert.equal(params[1].before, sol.signature);
    return Response.json({ jsonrpc: "2.0", id: 1, result });
  };
  const first = await activityPage("devnet", chains.devnet.address, signal, undefined, solRequest);
  assert.equal(first.next.before, sol.signature);
  assert.deepEqual(await activityPage("devnet", chains.devnet.address, signal, first.next, solRequest), { rows: [] });
  const confirmed = Array.from({ length: 25 }, (_, i) => ({ ...btc, txid: i.toString(16).padStart(64, "0") }));
  const signetRequest = async url => {
    if (url.endsWith("/block-height/0")) return new Response(genesis.signet);
    if (url.endsWith("/txs")) return Response.json([...confirmed, { ...btc, status: { confirmed: false } }]);
    assert(url.endsWith("/txs/chain/" + confirmed.at(-1).txid));
    return Response.json([]);
  };
  const next = (await activityPage("signet", chains.signet.address, signal, undefined, signetRequest)).next;
  assert.equal(next.before, confirmed.at(-1).txid);
  assert.deepEqual(await activityPage("signet", chains.signet.address, signal, next, signetRequest), { rows: [] });
});

test("BNB pagination resumes mid-block without skipping transfers and detects a changed block", async () => {
  const signal = new AbortController().signal;
  let hash = eth.hash;
  const txs = Array.from({ length: 11 }, (_, i) => ({ from: from.hash, to: to.hash, blockNumber: "0x32",
    blockHash: hash, hash: "0x" + i.toString(16).padStart(64, "0"), value: "0x1" }));
  const request = async (_, opts) => {
    const data = JSON.parse(opts.body);
    if (Array.isArray(data)) return Response.json(data.map(({ id, params: [number] }) => ({
      id, jsonrpc: "2.0", result: { number, hash, timestamp: "0x1", transactions: number === "0x32" ? txs : [] },
    })));
    const result = data.method === "eth_chainId" ? genesis.bnb : data.method === "eth_blockNumber" ? "0x32" :
      { blockHash: hash, blockNumber: "0x32", transactionHash: data.params[0], status: "0x1" };
    return Response.json({ jsonrpc: "2.0", id: 1, result });
  };
  const page = cursor => activityPage("bnb", from.hash, signal, cursor, request);
  const first = await page();
  assert.equal(first.rows.length, 10);
  const second = await page(first.next);
  assert.deepEqual(second.rows.map(row => row.id), [txs[10].hash]);
  assert.equal(second.next.height, 18);
  assert.deepEqual(await page(second.next), { rows: [] });
  hash = txs[0].hash;
  await assert.rejects(page(first.next), /history/);
});
