import { test } from "node:test";
import assert from "node:assert/strict";
import decode from "jsqr";
import { generateKeyPairSigner } from "@solana/kit";
import { chains } from "../src/testnets.ts";
import { receiveAddress, receiveUri, watchStart, incomingSince } from "../src/receive.ts";
import { receivePixels, decodeRequest } from "../src/qr.ts";

const accounts = {
  bnb: "0x" + "8".repeat(40),
  sepolia: "0x" + "3".repeat(40),
  devnet: (await generateKeyPairSigner()).address,
  signet: "mipcBbFg9gMiCh81Kj8tqqdgoZub1ZJRfn",
};
const genesis = {
  sepolia: "0xaa36a7", bnb: "0x61",
  devnet: "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG",
  signet: "00000008819873e925422c1ff0f99f7cc9bbb232af63a077a480a3633bee1ef6",
};
const explorer = { hash: "0x25a5cc106eea7138acab33231d7160d69cb777ee0c2c553fcddf5138993e6dd9" };
const signal = new AbortController().signal;
function fixture(responses) {
  const calls = [];
  const request = async (url, options) => {
    const body = options.body && JSON.parse(options.body);
    calls.push(body?.method ?? url);
    const result = responses.shift();
    if (result === undefined) throw new Error("Unexpected request");
    if (body) return Response.json({ id: 1, jsonrpc: "2.0", result });
    return typeof result === "string" ? new Response(result) : Response.json(result);
  };
  return { calls, request };
}
function check(chain, responses, start = 9) {
  return incomingSince(chain, accounts[chain], start, signal, fixture(responses).request);
}

test("receive QRs decode to exact network requests, separate from demo QR imports", () => {
  for (const [chain, account] of Object.entries(accounts)) {
    const { pixels, size } = receivePixels(chain, account);
    const uri = decode(pixels, size, size).data;
    assert.equal(uri, receiveUri(chain, account));
    const parsed = new URL(uri);
    assert.equal(parsed.protocol, { bnb: "ethereum:", sepolia: "ethereum:", devnet: "solana:", signet: "bitcoin:" }[chain]);
    assert.equal(parsed.pathname, account + (chain === "sepolia" ? "@11155111" : chain === "bnb" ? "@97" : ""));
    if (chain !== "sepolia" && chain !== "bnb") assert.equal(parsed.searchParams.get("label"), chains[chain].label + " only");
    assert.throws(() => decodeRequest(pixels, size, size));
  }
});

test("reject example, wrong-network, zero and arbitrary QR destinations", () => {
  for (const chain of Object.keys(chains)) {
    for (const address of [chains[chain].address, "https://example.com", "KODO-ETH-ETH-ABCDEF12",
      accounts[chain] + "?amount=1", "1".repeat(32), "0x" + "0".repeat(40)]) {
      assert.throws(() => receiveAddress(chain, address));
    }
  }
  assert.throws(() => receiveUri("signet", "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa"));
});

test("watching begins at a verified network block or slot without requesting account access", async () => {
  for (const chain of Object.keys(chains)) {
    const { request, calls } = fixture([genesis[chain], { bnb: "0xa", sepolia: "0xa", devnet: 10, signet: "10" }[chain]]);
    assert.equal(await watchStart(chain, signal, request), 10);
    assert.equal(calls.length, 2);
    assert(!JSON.stringify(calls).includes(accounts[chain]));
    await assert.rejects(watchStart(chain, signal, fixture(["wrong"]).request), /identity/);
  }
  await assert.rejects(watchStart("signet", signal, fixture([genesis.signet, ""]).request));
});

const hash = chains.sepolia.tx;
const from = chains.sepolia.address;
const to = accounts.sepolia;
const row = { hash, from: { hash: from }, to: { hash: to }, block_number: 10, timestamp: null, value: "19", status: "ok" };
const common = { from, to, blockNumber: "0xa", blockHash: "0x" + "b".repeat(64) };
const receipt = { ...common, status: "0x1", transactionHash: hash, gasUsed: "0x5208", effectiveGasPrice: "0xa" };
const eth = { ...common, hash, value: "0x13" };

test("Sepolia requires a matching successful receipt after the starting height and deduplicates IDs", async () => {
  const run = (change = {}, details = receipt, tx = eth) => check("sepolia",
    [explorer, { items: [{ ...row, ...change }, { ...row, ...change }] }, genesis.sepolia, details, "0xc", tx]);
  assert.deepEqual(await run(), { credits: [{ id: hash, amount: 19n, status: "Confirmed" }], incomplete: false });
  for (const change of [{ block_number: 9 }, { value: "20" }, { status: "error" }, { from: row.to },
    { from: row.to, to: row.from }, { block_number: null, status: null, result: "pending" }]) {
    assert.deepEqual((await run(change)).credits, []);
  }
  assert.deepEqual((await run({}, { ...receipt, status: "0x0" })).credits, []);
  assert.deepEqual((await run({}, { ...receipt, to: from }, { ...eth, to: from })).credits, []);
  assert.deepEqual(await run({}, { ...receipt, blockHash: "other" }), { credits: [], incomplete: true });
});

test("Devnet only credits successful direct transfers to this recipient with matching slots", async () => {
  const signature = chains.devnet.tx;
  const summary = { slot: 10, err: null, confirmationStatus: "finalized", blockTime: null, confirmations: null };
  const instruction = { programId: "1".repeat(32), parsed: {
    type: "transfer", info: { source: chains.devnet.address, destination: accounts.devnet, lamports: 12 },
  } };
  const run = (instructions, changes = {}) => check("devnet", [genesis.devnet,
    [{ signature, ...summary, ...changes }], genesis.devnet, { value: [summary] },
    { slot: 10, meta: { err: null, fee: 5000 }, transaction: { signatures: [signature], message: { instructions } } }]);
  assert.deepEqual((await run([instruction])).credits, [{ id: signature, status: "Finalized", amount: 12n }]);
  for (const changes of [{ err: {} }, { slot: 9 }, { slot: 11 }]) assert.deepEqual((await run([instruction], changes)).credits, []);
  for (const info of [{ source: accounts.devnet }, { destination: chains.devnet.address }, { lamports: 0 }]) {
    const parsed = { ...instruction.parsed, info: { ...instruction.parsed.info, ...info } };
    assert.deepEqual((await run([{ ...instruction, parsed }])).credits, []);
  }
  assert.deepEqual((await run([instruction, instruction])).credits, []);
});

test("Signet only reports new confirmed net increases after subtracting spent inputs", async () => {
  const output = value => ({ scriptpubkey_address: accounts.signet, value });
  const tx = { txid: chains.signet.tx, vin: [{ prevout: output(60) }], vout: [output(90)],
    status: { confirmed: true, block_time: 110, block_height: 10 } };
  const run = changes => check("signet", [genesis.signet, [{ ...tx, ...changes }]]);
  assert.deepEqual((await run({})).credits, [{ id: tx.txid, status: "Confirmed", amount: 30n }]);
  for (const changes of [{ vout: [output(50)] }, { status: { confirmed: false } },
    { status: { ...tx.status, block_height: 9 } }]) assert.deepEqual((await run(changes)).credits, []);
});

test("failed, cancelled or truncated reads cannot silently report a complete scan", async () => {
  await assert.rejects(check("signet", ["wrong", []]), /identity/);
  const stop = new AbortController();
  stop.abort();
  await assert.rejects(incomingSince("sepolia", to, 9, stop.signal, assert.fail), { name: "AbortError" });
  const items = Array.from({ length: 10 }, (_, i) => ({ ...row, status: "error", hash: "0x" + i.toString().padStart(64, "0") }));
  assert.deepEqual(await check("sepolia", [explorer, { items }], 9), { credits: [], incomplete: true });
  assert.deepEqual(await check("sepolia", [explorer, { items }], 10), { credits: [], incomplete: false });
});
