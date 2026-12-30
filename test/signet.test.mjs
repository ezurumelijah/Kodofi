import { test } from "node:test";
import assert from "node:assert/strict";
import { Transaction, TEST_NETWORK } from "@scure/btc-signer";
import { hex } from "@scure/base";
import { localConnection } from "../src/local-wallet.ts";
import { createVault } from "../src/vault.ts";
import { estimateBtc } from "../src/signet.ts";
import { chains } from "../src/testnets.ts";

const password = crypto.randomUUID();
const { accounts, backup } = await createVault(password);
const recipient = (await createVault(password)).accounts.signet;
const genesis = "00000008819873e925422c1ff0f99f7cc9bbb232af63a077a480a3633bee1ef6";

function fixture() {
  const wallet = localConnection("signet", accounts, backup, () => {});
  const controller = new AbortController();
  const { signal } = controller;
  const previous = new Transaction();
  previous.addOutputAddress(wallet.address, 100000n, TEST_NETWORK);
  previous.addOutputAddress(wallet.address, 10000n, TEST_NETWORK);
  previous.addOutputAddress(recipient, 100000n, TEST_NETWORK);
  previous.addInput({ txid: "1".repeat(64), index: 0, finalScriptSig: new Uint8Array([1, 1]) });
  const state = { genesis, lost: false, submitted: [], coins: [100000, 10000].map((value, vout) =>
    ({ txid: previous.id, value, vout, status: { confirmed: true } })) };
  async function request(url, options) {
    const endpoint = chains.signet.endpoint;
    assert.ok(url.startsWith(endpoint));
    switch (url.slice(endpoint.length)) {
      case "/block-height/0": return new Response(state.genesis);
      case "/address/" + wallet.address + "/utxo": return Response.json(state.coins);
      case "/tx/" + previous.id + "/hex": return new Response(previous.hex);
      case "/tx": {
        assert.equal(options.method, "POST");
        assert.equal(options.headers["Content-Type"], "text/plain");
        const tx = Transaction.fromRaw(hex.decode(options.body));
        state.submitted.push(tx);
        if (state.interrupted) { controller.abort(); throw signal.reason; }
        if (state.lost) throw new Error();
        return new Response(tx.id);
      }
      default: assert.fail(url);
    }
  }
  const quote = (amount = "0.0005", to = recipient) => estimateBtc(wallet.bitcoin, wallet.address, to, amount, signal, request);
  const send = (q, secret = password) => wallet.local.approve(secret, signal, q.expires, q.submit);
  return { quote, send, state, wallet };
}

test("Signet sends only reviewed outputs and returns exact change to the local sender", async () => {
  const { quote, state, send } = fixture();
  const q = await quote("0.00104");
  assert.equal(q.inputCount, 2);
  assert.equal(q.fee + q.change, 6000n);
  assert.equal(state.submitted.length, 0);
  const result = await send(q);
  const [tx] = state.submitted;
  assert.deepEqual(result, { id: tx.id, uncertain: false });
  assert.equal(tx.getOutputAddress(0, TEST_NETWORK), recipient);
  assert.equal(tx.getOutput(0).amount, 104000n);
  assert.equal(tx.getOutputAddress(1, TEST_NETWORK), accounts.signet);
  assert.equal(tx.getOutput(1).amount, q.change);
  assert.equal(tx.outputsLength, 2);
  assert.equal(tx.getInput(0).finalScriptWitness.length, 2);
  assert.ok(q.fee >= BigInt(tx.vsize) * 2n);
  await assert.rejects(send(q), /already/);
  assert.equal(state.submitted.length, 1);
});

test("interrupting Signet submission retains the transaction ID without rebroadcast", async () => {
  const { quote, send, state } = fixture();
  state.interrupted = true;
  const result = await send(await quote());
  assert.deepEqual(result, { id: state.submitted[0].id, uncertain: true });
  assert.equal(state.submitted.length, 1);
});

test("Signet folds small change into reviewed fees and tracks ambiguous responses", async () => {
  const { quote, send, state } = fixture();
  state.lost = true;
  const q = await quote("0.000995");
  assert.equal(q.fee, 500n);
  assert.equal(q.change, 0n);
  const result = await send(q);
  assert.deepEqual(result, { id: state.submitted[0].id, uncertain: true });
  assert.equal(state.submitted[0].outputsLength, 1);
  assert.equal(state.submitted.length, 1);
});

test("Signet excludes mainnet, dust, examples, wrong chains, altered or unconfirmed inputs", async () => {
  const { quote, state } = fixture();
  for (const to of [accounts.signet, chains.signet.address, "1BoatSLRHtKNngkdXEeobR76b53LETtpyT"]) {
    await assert.rejects(quote("0.0005", to));
  }
  await assert.rejects(quote("0.00000001"), /546/);
  state.genesis = "other";
  await assert.rejects(quote(), /identity/);
  state.genesis = genesis;
  state.coins[0].value++;
  await assert.rejects(quote(), /verification/);
  state.coins[0].value--;
  state.coins[0].vout = 2;
  await assert.rejects(quote(), /verification/);
  state.coins[0].status.confirmed = false;
  await assert.rejects(quote(), /Insufficient/);
});

test("Signet refuses stale inputs, unsigned requests, invalid passwords and locked sessions", async () => {
  const { quote, state, send, wallet } = fixture();
  await assert.rejects((await quote()).submit(), /expired/);
  await assert.rejects(send(await quote(), password + "!"), /password/);
  const stale = await quote();
  state.coins[0].status.confirmed = false;
  await assert.rejects(send(stale), /changed/);
  wallet.release();
  await assert.rejects(quote(), /locked/);
  assert.equal(state.submitted.length, 0);
});
