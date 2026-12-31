import { test } from "node:test";
import assert from "node:assert/strict";
import { compareOutput, poolImpact, priceImpact } from "../src/swap-prices.ts";

const now = Date.now();
const q = { input: "ETH", output: "USDC", amount: 10n ** 16n, expected: 330363236n,
  fee: 3000, expires: now + 60000, height: 888n };
const prices = new Map([["ETH", { usd: 1600, source: "CoinGecko", time: now }],
  ["USDC", { usd: 0.98, source: "CoinPaprika", time: now }]]);

test("market output accounts for USDC price, direction, raw units and both sides of the 5% warning", () => {
  const result = compareOutput(q, prices);
  assert.equal(result.reference, 16326531n);
  assert(result.warning && result.deviation > 190000n);
  assert.equal(result.source, "CoinGecko + CoinPaprika");
  const reverse = { ...q, input: "USDC", output: "ETH", amount: 100000000n, expected: 3000000000000000n };
  const back = compareOutput(reverse, prices);
  assert.equal(back.reference, 61250000000000000n);
  assert(back.warning && back.deviation < -9000n);
  for (const expected of [950000n, 950001n, 1000000n, 1049999n, 1050000n]) {
    const result = compareOutput({ ...q, amount: 612500000000000n, expected }, prices);
    assert.equal(result.reference, 1000000n);
    assert.equal(result.warning, expected === 950000n || expected === 1050000n);
  }
});

test("missing or stale prices never become a zero quote or replace the Sepolia output", () => {
  assert.equal(compareOutput(q, new Map()), undefined);
  for (const usd of [0, Infinity, NaN, 1e-11]) {
    assert.equal(compareOutput(q, new Map([...prices, ["ETH", { time: now, usd }]])), undefined);
  }
  assert.equal(compareOutput(q, new Map([...prices, ["ETH", { time: now - 590000, usd: 1600 }]])), undefined);
  assert.equal(q.expected, 330363236n);
});

test("pool impact uses raw token order and excludes the pool fee in either direction", () => {
  const sqrt = 2n << 96n;
  const example = { ...q, amount: 4000000n };
  assert.equal(priceImpact({ ...example, expected: 997000n }, sqrt), 0n);
  assert.equal(priceImpact({ ...example, expected: 977060n }, sqrt), 200n);
  assert.equal(priceImpact({ ...example, input: "USDC", expected: 15952000n }, sqrt), 0n);
  assert.equal(priceImpact({ ...example, input: "USDC", expected: 15154400n }, sqrt), 500n);
  assert.equal(priceImpact(example, 0n), undefined);
  assert.equal(priceImpact(example, 1n << 160n), undefined);
  assert.equal(priceImpact(example, sqrt), undefined);
});

test("reads use the chosen fee and same block, reject unknown networks, empty pools and malformed slot data", async () => {
  const signal = new AbortController().signal;
  const word = n => n.toString(16).padStart(64, "0");
  const pool = "0x" + word(12);
  const slot = "0x" + [2n << 96n, 0, 0, 0, 0, 0, 1].map(word).join("");
  const example = { ...q, amount: 4000000n, expected: 977060n };
  const check = (...responses) => poolImpact(example, signal, async (url, opts) => {
    const { method, params } = JSON.parse(opts.body);
    if (method === "eth_call") {
      assert.equal(params[1], "0x378");
      if (params[0].data !== "0x3850c7bd") {
        assert(params[0].data.startsWith("0x1698ee82"));
        assert(params[0].data.endsWith(word(3000)));
      } else assert.equal(params[0].to, "0x" + pool.slice(-40));
    }
    return Response.json({ id: 1, jsonrpc: "2.0", result: responses.shift() });
  });
  assert.equal(await check("0xaa36a7", pool, slot), 200n);
  await assert.rejects(check("0x1"), /identity/);
  assert.equal(await check("0xaa36a7", "0x" + word(0)), undefined);
  assert.equal(await check("0xaa36a7", pool, "0x01"), undefined);
});
