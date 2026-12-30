import { test } from "node:test";
import assert from "node:assert/strict";
import {
  generateKeyPairSigner, getTransactionDecoder, getTransactionEncoder, signTransaction, getSignatureFromTransaction,
} from "@solana/kit";
import { estimateSol } from "../src/devnet.ts";
import { chains } from "../src/testnets.ts";
import { connectStandard } from "../src/wallets.ts";
import { pair, solanaNetwork } from "../src/walletconnect.ts";
import { EventEmitter } from "node:events";
import { examples } from "../src/addresses.ts";
import { createVault } from "../src/vault.ts";
import { localConnection } from "../src/local-wallet.ts";
import { tokenAddress, usdc } from "../src/usdc.ts";
import { TOKEN_PROGRAM_ADDRESS } from "@solana-program/token";

// Ephemeral test accounts. All network calls in this file terminate at a fixture.
const source = await generateKeyPairSigner();
const recipient = await generateKeyPairSigner();
const genesis = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
function harness() {
  const abort = new AbortController();
  const state = {
    genesis, height: 101, connected: true, balance: 5000000, fee: 5000, receiver: null,
    calls: [], prompts: 0, submissions: 0, onSign: () => {}, lost: false,
  };
  const signer = {
    active: () => state.connected,
    sign: async bytes => {
      state.prompts++;
      state.onSign(bytes);
      const signed = await signTransaction([source.keyPair], getTransactionDecoder().decode(bytes));
      return getTransactionEncoder().encode(signed);
    },
  };
  async function request(url, options) {
    assert.equal(url, "https://api.devnet.solana.com");
    assert.equal(options.redirect, "error");
    const { method, params } = JSON.parse(options.body);
    state.calls.push(method);
    let result;
    switch (method) {
      case "getGenesisHash": result = state.genesis; break;
      case "getLatestBlockhash": result = { value: { blockhash: genesis, lastValidBlockHeight: 200 } }; break;
      case "getBlockHeight": result = state.height; break;
      case "getMinimumBalanceForRentExemption": result = state.rent ?? 890880; break;
      case "getAccountInfo": result = { value: state.tokens?.[params[0]] ?? state.receiver }; break;
      case "getBalance": result = { value: state.balance }; break;
      case "simulateTransaction": {
        const tx = getTransactionDecoder().decode(Buffer.from(params[0], "base64"));
        assert.equal(Buffer.from(tx.messageBytes).toString("base64"), state.message);
        assert.equal(params[1].sigVerify, false);
        assert.deepEqual(Object.values(tx.signatures), [null]);
        result = { value: { err: state.simError ?? null, fee: state.fee } };
        break;
      }
      case "getFeeForMessage":
        state.message = params[0];
        result = { value: state.fee };
        break;
      case "sendTransaction": {
        state.submissions++;
        assert.equal(params[1].skipPreflight, false);
        assert.equal(params[1].maxRetries, 0);
        const decoded = getTransactionDecoder().decode(Buffer.from(params[0], "base64"));
        assert.equal(Buffer.from(decoded.messageBytes).toString("base64"), state.message);
        result = state.signature = getSignatureFromTransaction(decoded);
        if (state.interrupted) { abort.abort(); throw abort.signal.reason; }
        if (state.lost) throw new Error("Disconnected");
        break;
      }
      default: assert.fail(method);
    }
    return Response.json({ jsonrpc: "2.0", id: 1, result });
  }
  const estimate = (to = recipient.address, amount = "0.001") =>
    estimateSol(signer, source.address, to, amount, abort.signal, request);
  return { state, estimate, abort, signer, request };
}

function pairedDevnet(h, mode) {
  const account = solanaNetwork + ":" + source.address;
  const namespace = { methods: ["solana_signTransaction"], accounts: [account] };
  const session = { topic: "test", peer: { metadata: { name: "Test wallet" } },
    namespaces: { solana: namespace }, expiry: Math.floor(Date.now() / 1000) + 1200 };
  const client = Object.assign(new EventEmitter(), {
    session: { get: () => session },
    connect: async ({ optionalNamespaces }) => {
      assert.deepEqual(optionalNamespaces, { solana: {
        chains: ["solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1"], methods: ["solana_signTransaction"],
        events: ["chainChanged", "accountsChanged"],
      } });
      return { uri: "wc:" + "a".repeat(64) + "@2?relay-protocol=irn&symKey=" + "b".repeat(64) +
        "&expiryTimestamp=" + (Math.floor(Date.now() / 1000) + 300), approval: async () => session };
    },
    async request({ topic, chainId, request }) {
      assert.equal(topic, session.topic);
      assert.equal(chainId, solanaNetwork);
      assert.equal(request.method, "solana_signTransaction");
      assert.deepEqual(Object.keys(request.params), ["transaction"]);
      if (mode === "decline") throw { code: 4001 };
      const bytes = Buffer.from(request.params.transaction, "base64");
      const signed = new Uint8Array(await h.signer.sign(bytes));
      if (mode === "revoke") namespace.accounts = [];
      if (mode === "tamper") signed[signed.length - 1] ^= 1;
      if (mode === "invalid") return { signature: "1".repeat(64) };
      if (mode === "signature") return { signature: getSignatureFromTransaction(getTransactionDecoder().decode(signed)) };
      return { transaction: Buffer.from(signed).toString("base64") };
    },
    disconnect: async () => {},
    core: { pairing: { disconnect: async () => {} } },
  });
  const start = () => pair(client, "devnet", h.abort.signal, () => {}, () => h.state.connected = false);
  return { start, client, namespace };
}

test("WalletConnect signs reviewed Devnet SOL and USDC with both reply formats and no remote send method", async () => {
  for (const mode of ["signature", "transaction"]) {
    const h = harness();
    const wallet = await pairedDevnet(h, mode).start();
    try {
      assert.equal(wallet.address, source.address);
      assert.equal(wallet.ethereum, undefined);
      assert.equal(wallet.paired.chain, "devnet");
      const sender = await tokenAddress(source.address);
      h.state.tokens = { [sender]: { owner: TOKEN_PROGRAM_ADDRESS, data: { parsed: { info: {
        owner: source.address, mint: usdc.devnet, state: "initialized", tokenAmount: { amount: "3000000", decimals: 6 },
      } } } } };
      for (const token of [false, true]) {
        const quote = await estimateSol(wallet.solana, wallet.address, recipient.address,
          token ? "1.25" : "0.001", h.abort.signal, h.request, token);
        assert.equal((await quote.submit()).id, h.state.signature);
        await assert.rejects(quote.submit(), /already/);
      }
      assert.equal(h.state.prompts, 2);
      assert.equal(h.state.submissions, 2);
    } finally { wallet.release(); }
  }
});

test("WalletConnect never submits altered, declined, unauthorized or incorrectly signed Devnet transfers", async () => {
  for (const mode of ["tamper", "decline", "revoke", "invalid"]) {
    const h = harness();
    const wallet = await pairedDevnet(h, mode).start();
    try {
      const quote = await estimateSol(wallet.solana, wallet.address, recipient.address, "0.001", h.abort.signal, h.request);
      await assert.rejects(quote.submit(), mode === "decline" ? /declined/ : mode === "tamper" ? /differs/ : /sign/i);
      assert.equal(h.state.submissions, 0);
    } finally { wallet.release(); }
  }
});

test("WalletConnect requires a case-sensitive Devnet account and rejects other networks and signing methods", async () => {
  for (const change of [ns => ns.accounts = ["solana:mainnet:" + source.address],
    ns => ns.methods = ["solana_signAndSendTransaction"], ns => ns.accounts = [solanaNetwork + ":" + "1".repeat(32)]]) {
    const f = pairedDevnet(harness());
    change(f.namespace);
    await assert.rejects(f.start(), /Devnet/);
  }
  for (const event of [{ name: "accountsChanged", data: [source.address.replace(/[a-zA-Z]/, c =>
    c === c.toLowerCase() ? c.toUpperCase() : c.toLowerCase())] }, { name: "chainChanged", data: "mainnet" }]) {
    const h = harness();
    const f = pairedDevnet(h);
    const wallet = await f.start();
    try {
      f.client.emit("session_event", { topic: "test", params: { event } });
      assert.equal(wallet.solana.active(), false);
      assert.equal(h.state.connected, false);
    } finally { wallet.release(); }
  }
});

test("a changed Devnet simulation or excessive fee stops signing", async () => {
  const h = harness();
  const q = await h.estimate();
  h.state.simError = { InstructionError: [0, "InvalidArgument"] };
  await assert.rejects(q.submit(), /simulation/);
  await assert.rejects(h.estimate(), /simulation/);
  h.state.fee = 500001;
  await assert.rejects(h.estimate(), /limit/);
  assert.equal(h.state.prompts, 0);
  assert.equal(h.state.submissions, 0);
});

test("Devnet USDC includes new token account rent and a checked transfer in the reviewed message", async () => {
  const { state, signer, abort, request } = harness();
  const sender = await tokenAddress(source.address);
  const receiver = await tokenAddress(recipient.address);
  const token = owner => ({ owner: TOKEN_PROGRAM_ADDRESS, data: { parsed: { info: {
    owner, mint: usdc.devnet, state: "initialized", tokenAmount: { amount: "3000000", decimals: 6 },
  } } } });
  state.tokens = { [sender]: token(source.address) };
  const quote = () => estimateSol(signer, source.address, recipient.address, "1.25", abort.signal, request, true);
  const q = await quote();
  assert.equal(q.rent, 890880n);
  assert.equal(q.total, q.rent + q.fee);
  assert.equal(q.transfer.value, 1250000n);
  assert.equal(q.tokenBalance, 3000000n);
  await q.submit();
  assert.equal(state.submissions, 1);
  const changedRent = await quote();
  state.rent = 999999;
  await assert.rejects(changedRent.submit(), /rent changed/);
  assert.equal(state.prompts, 1);
  state.rent = 890880;
  const stale = await quote();
  state.tokens[receiver] = token(recipient.address);
  await assert.rejects(stale.submit(), /account changed/);
  const existing = await quote();
  assert.equal(existing.rent, 0n);
  await existing.submit();
  assert.equal(state.submissions, 2);
  state.tokens[sender].data.parsed.info.mint = recipient.address;
  await assert.rejects(quote(), /Invalid Devnet token/);
});

test("a local Devnet transfer requires fresh approval and verifies the reviewed signature", async () => {
  const password = crypto.randomUUID();
  const { accounts, backup } = await createVault(password);
  const { abort, request, state } = harness();
  const session = localConnection("devnet", accounts, backup, () => {});
  const quote = () => estimateSol(session.solana, session.address, recipient.address, "0.001", abort.signal, request);
  const submit = async secret => {
    const review = await quote();
    return session.local.approve(secret, abort.signal, review.expires, review.submit);
  };
  await assert.rejects((await quote()).submit(), /expired/);
  await assert.rejects(submit(password + "x"), /password/);
  assert.equal(state.submissions, 0);
  const result = await submit(password);
  assert.deepEqual(result, { id: state.signature, uncertain: false });
  assert.equal(state.submissions, 1);
  session.release();
  await assert.rejects(quote(), /changed/);
});

test("quotes exact lamports and submits the reviewed transaction once with preflight", async () => {
  const { state, estimate } = harness();
  const quote = await estimate();
  assert.equal(quote.total, 1005000n);
  assert.equal(quote.transfer.value, 1000000n);
  assert.equal(state.prompts, 0);
  const response = quote.submit();
  await assert.rejects(quote.submit(), /already/);
  const result = await response;
  assert.equal(result.id, state.signature);
  assert.equal(result.uncertain, false);
  assert.equal(state.submissions, 1);
  assert.equal(state.prompts, 1);
  assert.deepEqual(state.calls.slice(-2), ["getGenesisHash", "sendTransaction"]);
});

test("rejects unusable addresses and invalid decimals before contacting Devnet", async () => {
  const { state, estimate } = harness();
  for (const to of ["bad", examples.SOL, chains.devnet.address, source.address, "1".repeat(32)]) {
    await assert.rejects(estimate(to));
  }
  for (const amount of ["1e-9", "0.0000000001", "-1", "0", "18446744074"]) {
    await assert.rejects(estimate(recipient.address, amount));
  }
  assert.deepEqual(state.calls, []);
});

test("account, rent, fee, network and balance checks run before signing", async () => {
  for (const override of [{ fee: null }, { genesis: "mainnet" }, { balance: 1004999 },
    { balance: 1005001 }, { receiver: { owner: "token program" } }]) {
    const { state, estimate } = harness();
    Object.assign(state, override);
    await assert.rejects(estimate());
    assert.equal(state.prompts, 0);
    if (override.genesis) assert.deepEqual(state.calls, ["getGenesisHash"]);
  }
  const { state, estimate } = harness();
  await assert.rejects(estimate(recipient.address, "0.000000001"), /new account/);
  state.receiver = { owner: "1".repeat(32), executable: false, space: 0 };
  assert.equal((await estimate(recipient.address, "0.000000001")).total, 5001n);
});

test("never submits if the signer, signed message, network or block height changes", async () => {
  for (const change of [
    ({ state }) => state.height = 201,
    ({ state }) => state.connected = false,
    ({ state }) => state.genesis = "other network",
    ({ abort }) => abort.abort(),
    () => { throw { code: 4001 }; },
    (_, bytes) => { bytes[bytes.length - 1] ^= 1; },
  ]) {
    const h = harness();
    h.state.onSign = bytes => change(h, bytes);
    const quote = await h.estimate();
    await assert.rejects(quote.submit());
    assert.equal(h.state.submissions, 0);
  }
  const h = harness();
  const review = await h.estimate();
  h.state.balance = 9;
  await assert.rejects(review.submit(), /Insufficient/);
  assert.equal(h.state.prompts, 0);
});

test("an expired review cannot prompt Phantom or submit a late approval", async t => {
  const now = t.mock.method(Date, "now", () => 1000);
  const h = harness();
  const quote = await h.estimate();
  now.mock.mockImplementation(() => quote.expires);
  await assert.rejects(quote.submit(), /expired/);
  assert.equal(h.state.prompts, 0);
  const next = await h.estimate();
  h.state.onSign = () => now.mock.mockImplementation(() => next.expires);
  await assert.rejects(next.submit(), /expired/);
  assert.equal(h.state.prompts, 1);
  assert.equal(h.state.submissions, 0);
});

test("an invalid signature cannot be broadcast and a lost response preserves the signature", async () => {
  const h = harness();
  const sign = h.signer.sign;
  h.signer.sign = async bytes => {
    const signed = await sign(bytes);
    signed[1] ^= 1;
    return signed;
  };
  await assert.rejects((await h.estimate()).submit(), /signature/);
  assert.equal(h.state.submissions, 0);
  h.signer.sign = sign;
  h.state.lost = true;
  const result = await (await h.estimate()).submit();
  assert.deepEqual(result, { id: h.state.signature, uncertain: true });
  assert.equal(h.state.submissions, 1);
});

test("interrupting a Devnet submission keeps the signature available for lookup", async () => {
  const h = harness();
  h.state.interrupted = true;
  const result = await (await h.estimate()).submit();
  assert.deepEqual(result, { id: h.state.signature, uncertain: true });
  assert.equal(h.state.submissions, 1);
});

test("Wallet Standard binds the Phantom prompt to the selected Devnet account and releases on change", async () => {
  const chain = "solana:devnet";
  const feature = "solana:signTransaction";
  const account = { address: source.address, chains: [chain], features: [feature] };
  let event, changed = false;
  const wallet = { chains: [chain], accounts: [account], features: {
    "standard:connect": { connect: async () => ({ accounts: [account] }) },
    "standard:events": { on: (_, listener) => { event = listener; return () => { event = null; }; } },
    [feature]: { supportedTransactionVersions: ["legacy"], signTransaction: async input => {
      assert.equal(input.account, account);
      assert.equal(input.chain, chain);
      return [{ signedTransaction: input.transaction }];
    } },
  } };
  const connection = await connectStandard(wallet, () => { changed = true; });
  await connection.solana.sign(new Uint8Array(2));
  event({ accounts: [] });
  assert.equal(changed, true);
  assert.equal(event, null);
  await assert.rejects(connection.solana.sign(new Uint8Array(2)));
  wallet.chains = ["solana:mainnet"];
  await assert.rejects(connectStandard(wallet, assert.fail), /Devnet/);
});
