import { test } from "node:test";
import { EventEmitter } from "node:events";
import assert from "node:assert/strict";
import { pair, pairingDetails, proposal, network } from "../src/walletconnect.ts";
import { encodeUsdc, usdc } from "../src/usdc.ts";
import { quoteSwap, reviewSwap, quoter, router } from "../src/swap.ts";
import { sepoliaId, chains } from "../src/testnets.ts";
import { estimate } from "../src/sepolia.ts";

const from = "0x" + "5".repeat(40);
const to = "0x" + "2".repeat(40);
const topic = "a".repeat(64);
const pairing = "b".repeat(64);
const uri = () => "wc:" + pairing + "@2?relay-protocol=irn&symKey=" + "c".repeat(64) +
  "&expiryTimestamp=" + (Math.floor(Date.now() / 1000) + 300);

function fixture(chain = "sepolia") {
  const bnb = chain === "bnb";
  const controller = new AbortController();
  const state = { changed: 0, sessions: [], pairings: [], requests: [], reads: [] };
  const session = {
    topic, expiry: Math.floor(Date.now() / 1000) + 86400,
    namespaces: { eip155: { methods: ["eth_sendTransaction"], accounts: [(bnb ? "eip155:97" : network) + ":" + from] } },
    peer: { metadata: { name: "Demo\u202eWallet" } },
  };
  const client = Object.assign(new EventEmitter(), {
    session: { get: id => { assert.equal(id, topic); return session; } },
    connect: async params => {
      const expected = structuredClone(proposal);
      if (bnb) expected.optionalNamespaces.eip155.chains = ["eip155:97"];
      assert.deepEqual(params, expected);
      return { uri: uri(), approval: async () => session };
    },
    request: async params => { state.requests.push(params); return "0x" + "f".repeat(64); },
    disconnect: async ({ topic }) => { state.sessions.push(topic); },
    core: { pairing: { disconnect: async ({ topic }) => { state.pairings.push(topic); } } },
  });
  const read = async (url, options) => {
    assert.equal(url, chains[chain].endpoint);
    const { method, params } = JSON.parse(options.body);
    state.reads.push(method);
    const data = { eth_blockNumber: "0x123", eth_chainId: state.chain ?? (bnb ? "0x61" : sepoliaId), eth_getBalance: "0xde0b6b3a7640000",
      eth_estimateGas: "0x5208", eth_maxPriorityFeePerGas: "0x1", eth_feeHistory: { baseFeePerGas: ["0x1", "0x2"] },
      eth_getCode: "0x", eth_call: params[0]?.gas ? params[0].data ? "0x" + "0".repeat(63) + "1" : "0x" : "0x" + "f".repeat(64) };
    if (method === "eth_call" && [quoter, router].includes(params[0].to)) {
      const words = params[0].to === quoter ? [1000000, 1, 1, 100000] : [32, 2, 64, 128, 32, 1000000, 0];
      data.eth_call = "0x" + words.map(v => v.toString(16).padStart(64, "0")).join("");
    }
    return Response.json({ id: 1, jsonrpc: "2.0", result: data[method] });
  };
  const start = (display = () => {}) => pair(client, chain, controller.signal, display, () => state.changed++, read);
  return { client, controller, session, state, start, read };
}

test("WalletConnect BNB requests only chain 97 and sends a native transaction on that chain", async () => {
  const f = fixture("bnb");
  const wallet = await f.start();
  const q = await estimate(wallet.ethereum, from, to, "0.01", f.controller.signal, false, "bnb");
  await q.submit();
  assert.equal(f.state.requests.length, 1);
  assert.equal(f.state.requests[0].chainId, "eip155:97");
  assert.equal(f.state.requests[0].request.params[0].chainId, "0x61");
  wallet.release();
});

test("WalletConnect forwards only the reviewed Sepolia swap once, rejecting copies and retries", async () => {
  const f = fixture();
  const { signal } = f.controller;
  const wallet = await f.start();
  const quote = await quoteSwap("ETH", "0.001", signal, f.read);
  const review = await reviewSwap(wallet.ethereum, from, quote, signal, f.read);
  const send = tx => wallet.ethereum.request({ method: "eth_sendTransaction", params: [tx] });
  await assert.rejects(send(Object.freeze({ ...review.tx })), /Unsupported/);
  assert.equal(f.state.requests.length, 0);
  await review.submit();
  await assert.rejects(send(review.tx), /Unsupported/);
  assert.equal(f.state.requests.length, 1);
  assert.equal(f.state.requests[0].chainId, network);
  assert.equal(f.state.requests[0].request.params[0].to, router);
  wallet.release();
});

test("WalletConnect default proposal only allows Sepolia transactions and checks the private QR lifetime", () => {
  assert.equal(network, "eip155:11155111");
  assert.deepEqual(proposal, { optionalNamespaces: { eip155: {
    chains: [network], methods: ["eth_sendTransaction"], events: ["chainChanged", "accountsChanged"],
  } } });
  assert.equal(pairingDetails(uri()).topic, pairing);
  for (const invalid of ["https://example.org", uri().replace("@2", "@1"), uri().replace("irn", "http"),
    uri().replace("symKey", "other"), uri().replace(/Timestamp=\d+/, "Timestamp=1")]) {
    assert.throws(() => pairingDetails(invalid));
  }
});

test("cancellation ignores and disconnects late approvals, including before a code is shown", async () => {
  for (const before of [false, true]) {
    const f = fixture();
    let displayed = false;
    const attempt = f.start(() => { displayed = true; f.controller.abort(); });
    if (before) f.controller.abort();
    await assert.rejects(attempt, { name: "AbortError" });
    assert.equal(displayed, !before);
    assert.deepEqual(f.state.pairings, [pairing]);
    assert.deepEqual(f.state.sessions, [topic]);
    assert.equal(f.client.eventNames().length, 0);
  }
});

test("disconnect releases both the signing session and its pairing exactly once", async () => {
  const f = fixture();
  const wallet = await f.start();
  wallet.release();
  wallet.release();
  assert.deepEqual(f.state.sessions, [topic]);
  assert.deepEqual(f.state.pairings, [pairing]);
  assert.equal(f.client.eventNames().length, 0);
  await assert.rejects(wallet.ethereum.request({ method: "eth_accounts" }), { name: "AbortError" });
});

test("wrong chain, zero account, missing permission and expired sessions cannot connect", async () => {
  for (const change of [s => s.namespaces.eip155.accounts = ["eip155:1:" + from],
    s => s.namespaces.eip155.accounts = [network + ":0x" + "0".repeat(40)],
    s => s.namespaces.eip155.methods = ["personal_sign"], s => s.expiry = 1]) {
    const f = fixture();
    change(f.session);
    await assert.rejects(f.start());
    assert.deepEqual(f.state.sessions, [topic]);
    assert.deepEqual(f.state.requests, []);
  }
});

test("account, network, permission, expiry and remote disconnect events invalidate only their own session", async () => {
  for (const [event, params] of [["session_event", { event: { name: "chainChanged", data: "0x1" } }],
    ["session_event", { event: { name: "accountsChanged", data: [] } }],
    ["session_update", { namespaces: {} }], ["session_delete", {}], ["session_expire", {}]]) {
    const f = fixture();
    const wallet = await f.start();
    assert.equal(wallet.paired.name, "DemoWallet");
    f.client.emit(event, { topic: "other", params });
    assert.equal(f.state.changed, 0);
    f.client.emit(event, { topic, params });
    f.client.emit(event, { topic, params });
    assert.equal(f.state.changed, 1);
    assert.deepEqual(f.state.pairings, [pairing]);
    assert.deepEqual(f.client.eventNames(), []);
    await assert.rejects(wallet.ethereum.request({ method: "eth_accounts" }));
  }
});

test("both ETH and USDC use checked public reads and one approved WalletConnect method", async () => {
  for (const token of [false, true]) {
    const f = fixture();
    const wallet = await f.start();
    try {
      const quote = await estimate(wallet.ethereum, from, to, "0.001", f.controller.signal, token);
      assert.deepEqual(f.state.requests, []);
      assert.equal(await quote.submit(), "0x" + "f".repeat(64));
      await assert.rejects(quote.submit());
      assert.equal(f.state.requests.length, 1);
      const { request, topic: id, chainId } = f.state.requests[0];
      assert.equal(chainId, network);
      assert.equal(id, topic);
      assert.equal(request.method, "eth_sendTransaction");
      const [tx] = request.params;
      assert.equal(tx.from, from);
      assert.equal(tx.chainId, sepoliaId);
      assert.equal(tx.to, token ? usdc.sepolia : to);
      assert.equal(tx.data, token ? encodeUsdc(to, 1000n) : undefined);
      assert.equal(f.state.reads[0], "eth_chainId");
    } finally { wallet.release(); }
    assert.deepEqual(f.state.sessions, [topic]);
  }
});

test("unsupported methods, stale permissions, edited requests and wrong RPC chain fail closed", async () => {
  const f = fixture();
  const wallet = await f.start();
  try {
    for (const method of ["personal_sign", "eth_sign", "eth_requestAccounts", "wallet_switchEthereumChain"]) {
      await assert.rejects(wallet.ethereum.request({ method }));
    }
    const tx = { from, to, value: "0x1", chainId: sepoliaId, gas: "0x5208", type: "0x2",
      maxPriorityFeePerGas: "0x1", maxFeePerGas: "0x2" };
    for (const edit of [{ from: to }, { chainId: "0x1" }, { data: "0x1234" }, { value: "0x0" }, { nonce: 1 }]) {
      await assert.rejects(wallet.ethereum.request({ method: "eth_sendTransaction", params: [{ ...tx, ...edit }] }));
    }
    f.state.chain = "0x1";
    await assert.rejects(wallet.ethereum.request({ method: "eth_getBalance" }), /identity/);
    assert.deepEqual(f.state.reads, ["eth_chainId"]);
    f.session.namespaces.eip155.accounts = [];
    await assert.rejects(wallet.ethereum.request({ method: "eth_sendTransaction", params: [tx] }));
    assert.equal(f.state.changed, 1);
    assert.deepEqual(f.state.requests, []);
  } finally { wallet.release(); }
});
