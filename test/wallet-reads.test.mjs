import { test } from "node:test";
import assert from "node:assert/strict";
import { walletLookup, walletToken } from "../src/wallet-reads.ts";
import { chains, evmIds } from "../src/testnets.ts";
import { usdc } from "../src/usdc.ts";

const signal = new AbortController().signal;
const reply = result => Response.json({ jsonrpc: "2.0", id: 1, result });
const endpoint = { sepolia: "https://sepolia.drpc.org", bnb: "https://bsc-testnet.bnbchain.org" };

test("retry transient failures once, repeating identity before any wallet data on either EVM network", async () => {
  for (const chain of ["sepolia", "bnb"]) {
    const calls = [];
    const request = async (url, options) => {
      const { method, params } = JSON.parse(options.body);
      calls.push([url, method]);
      assert.equal(options.credentials, "omit");
      assert.equal(options.redirect, "error");
      if (method === "eth_chainId") { assert.deepEqual(params, []); return reply(evmIds[chain]); }
      assert.deepEqual(params, [chains[chain].address, "latest"]);
      return url === endpoint[chain] ? reply("0x123") : new Response(null, { status: 429 });
    };
    const { result, backup } = await walletLookup(chain, "address", chains[chain].address, signal, request);
    assert.equal(result.units, 291n);
    assert(backup);
    assert.deepEqual(calls, [chains[chain].endpoint, endpoint[chain]].flatMap(url => [[url, "eth_chainId"], [url, "eth_getBalance"]]));
  }
});

test("wrong networks, malformed data and cancelled requests never trigger another provider", async () => {
  for (const response of [reply("0x1"), Response.json({}), new Response(null, { status: 403 })]) {
    const urls = [];
    await assert.rejects(walletLookup("sepolia", "address", chains.sepolia.address, signal, async url => {
      urls.push(url); return response;
    }));
    assert.deepEqual(urls, [chains.sepolia.endpoint]);
  }
  const stop = new AbortController();
  const calls = [];
  await assert.rejects(walletToken("sepolia", chains.sepolia.address, stop.signal, async url => {
    calls.push(url);
    stop.abort();
    throw new TypeError();
  }), { name: "AbortError" });
  assert.deepEqual(calls, [chains.sepolia.endpoint]);
});

test("only a verified fallback receives USDC or transaction reads, never a submission", async () => {
  const calls = [];
  let wrong = true;
  const request = async (url, init) => {
    if (url !== endpoint.sepolia) throw new TypeError("offline");
    const { method, params } = JSON.parse(init.body);
    calls.push(method);
    if (method === "eth_chainId") return reply(wrong ? "0x1" : evmIds.sepolia);
    if (method === "eth_call") {
      assert.equal(params[0].to, usdc.sepolia);
      assert(params[0].data.startsWith("0x70a08231"));
      return reply("0x" + "0".repeat(63) + "5");
    }
    assert.deepEqual(params, [chains.sepolia.tx]);
    return reply(null);
  };
  await assert.rejects(walletToken("sepolia", chains.sepolia.address, signal, request), /identity/);
  assert.deepEqual(calls, ["eth_chainId"]);
  wrong = false;
  assert.equal((await walletToken("sepolia", chains.sepolia.address, signal, request)).result, 5n);
  assert.equal((await walletLookup("sepolia", "tx", chains.sepolia.tx, signal, request)).result.status, "Not found");
  assert.deepEqual(calls, ["eth_chainId", "eth_chainId", "eth_call", "eth_chainId", "eth_getTransactionReceipt", "eth_getTransactionByHash"]);
});
