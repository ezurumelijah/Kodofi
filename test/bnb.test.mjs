import { test } from "node:test";
import assert from "node:assert/strict";
import { estimate } from "../src/sepolia.ts";
import { recentActivity } from "../src/activity.ts";
import { chains, lookup } from "../src/testnets.ts";

const owner = "0x" + "5".repeat(40);
const to = "0x" + "6".repeat(40);
const hash = "0x" + "a".repeat(64);
const signal = new AbortController().signal;

test("BSC Testnet accepts zero base fee with a positive tip and rejects mainnet or Sepolia before sending", async () => {
  let chainId = "0x61";
  const sent = [];
  const provider = { request: async ({ method, params }) => {
    if (method === "eth_sendTransaction") { sent.push(params[0]); return hash; }
    return { eth_accounts: [owner], eth_chainId: chainId, eth_feeHistory: { baseFeePerGas: ["0x0", "0x0"] },
      eth_getBalance: "0xde0b6b3a7640000", eth_estimateGas: "0x5208", eth_maxPriorityFeePerGas: "0x5f5e100",
      eth_call: "0x", eth_getCode: "0x" }[method];
  } };
  const review = () => estimate(provider, owner, to, "0.01", signal, false, "bnb");
  await assert.rejects(estimate(provider, owner, to, "1", signal, true, "bnb"), /Unsupported token/);
  for (const network of ["0x38", "0xaa36a7"]) {
    chainId = "0x61";
    const quote = await review();
    chainId = network;
    await assert.rejects(quote.submit(), /Testnet/);
  }
  assert.equal(sent.length, 0);
  chainId = "0x61";
  const quote = await review();
  assert.equal(await quote.submit(), hash);
  assert.equal(sent[0].chainId, "0x61");
  assert.equal(sent[0].to, to);
  assert.equal(sent[0].data, undefined);
  assert.equal(BigInt(sent[0].value), 10n ** 16n);
  assert.equal(sent.length, 1);
});

test("BNB activity accepts out-of-order blocks, verifies receipts and omits unrelated addresses", async () => {
  const blockHash = "0x" + "b".repeat(64);
  const tx = { blockHash, hash, from: to, to: owner, value: "0x64", blockNumber: "0x31", chainId: "0x61" };
  const receipt = { ...tx, transactionHash: hash, status: "0x1", gasUsed: "0x5208", effectiveGasPrice: "0x2" };
  const request = async (url, { body }) => {
    assert.equal(url, chains.bnb.endpoint);
    const query = JSON.parse(body);
    if (Array.isArray(query)) {
      assert.equal(query.length, 32);
      return Response.json(query.reverse().map(({ params, id }) => ({ id, jsonrpc: "2.0", result: {
        number: params[0], hash: blockHash, timestamp: "0x6a", transactions: id === 1 ? [tx] : [{ from: to, to }],
      } })));
    }
    return Response.json({ id: 1, jsonrpc: "2.0", result: { eth_chainId: "0x61", eth_blockNumber: "0x31",
      eth_getTransactionByHash: tx, eth_getTransactionReceipt: receipt, eth_getBalance: "0x64" }[query.method] });
  };
  assert.equal((await lookup("bnb", "address", owner, signal, request)).units, 100n);
  assert.equal((await lookup("bnb", "tx", hash, signal, request)).receipt.bnb, true);
  const [entry] = await recentActivity("bnb", owner, signal, request);
  assert.equal(entry.amount, 100n);
  assert.equal(entry.action, "Received");
  receipt.status = "0x0";
  assert.equal((await recentActivity("bnb", owner, signal, request))[0].amount, undefined);
  receipt.blockHash = "other";
  await assert.rejects(recentActivity("bnb", owner, signal, request));
});
