import { test } from "node:test";
import assert from "node:assert/strict";
import { addCustom, address, displayUnits, ids, networks, scan, symbol, totals } from "../src/tokens.ts";

const wallet = "0x" + "3".repeat(40);
const fake = "0x" + "4".repeat(40);
const word = n => BigInt(n).toString(16).padStart(64, "0");
const code = s => "0x" + word(32) + word(s.length) + Buffer.from(s).toString("hex").padEnd(64, "0");
function fixture(network, wrong = false) {
  const calls = [];
  const request = async (url, options) => {
    assert.equal(url, networks[network].url);
    assert.equal(options.redirect, "error");
    const { method, params } = JSON.parse(options.body);
    calls.push({ method, params });
    let result;
    if (method === "eth_chainId") result = wrong ? "0x1" : networks[network].id;
    else if (method === "eth_blockNumber") result = "0x1ff";
    else if (method === "eth_getBalance") result = "0x4";
    else if (method === "eth_getLogs") {
      const query = params[0];
      assert.equal(Number(query.toBlock) - Number(query.fromBlock), 199);
      result = [{ address: fake, topics: query.topics, data: "0x" + word(1) }];
    } else {
      assert.equal(method, "eth_call");
      assert.equal(params[1], "0x1ff");
      const { data, to } = params[0];
      if (data === "0x95d89b41") result = code("USDC");
      else if (data === "0x313ce567") result = "0x" + word(6);
      else {
        assert.equal(data, "0x70a08231" + word(wallet));
        result = "0x" + word(to === fake ? 90000000000 : 7);
      }
    }
    return Response.json({ jsonrpc: "2.0", id: 1, result });
  };
  return { request, calls };
}

test("validate each chain before revealing a wallet and never send a write method", async () => {
  for (const network of ids) {
    const f = fixture(network, true);
    await assert.rejects(scan(network, wallet, [], new AbortController().signal, f.request), /identity/);
    assert.deepEqual(f.calls, [{ method: "eth_chainId", params: [] }]);
  }
});

test("manual and discovered lookalike tokens cannot inflate known totals or mask a partial result", async () => {
  const watch = addCustom([], "sepolia", fake);
  const rows = await Promise.all(ids.map(key => scan(key, wallet, watch, new AbortController().signal, fixture(key).request)));
  for (const row of rows) {
    assert.deepEqual(row.issues, []);
    assert.equal(row.tokens.length, 3);
    assert.equal(row.tokens.at(-1).known, false);
    assert.equal(row.tokens.at(-1).symbol, "USDC");
  }
  assert.deepEqual([...totals(rows).values()], [12n, 21n, 21n]);
  assert.equal(totals(rows.slice(1)).size, 0);
  rows[0].tokens.shift();
  assert(!totals(rows).has("USDC"));
});

test("reject duplicate contracts, untrusted symbols and zero addresses", () => {
  assert.throws(() => address("0x" + "0".repeat(40)));
  assert.throws(() => addCustom([], "op", networks.op.usdc));
  assert.throws(() => addCustom(addCustom([], "base", fake), "base", fake));
  assert.equal(symbol(code("ABC")), "ABC");
  assert.equal(symbol("0x" + Buffer.from("ABC").toString("hex").padEnd(64, "0")), "ABC");
  assert.equal(displayUnits(234n, 0), "234");
  for (const value of [code("<svg>"), code("eth\u202e"), "0xab", "0x" + word(1)]) assert.throws(() => symbol(value));
});
