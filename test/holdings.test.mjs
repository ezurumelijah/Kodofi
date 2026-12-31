import { test } from "node:test";
import assert from "node:assert/strict";
import { holdings } from "../src/holdings.ts";

const prices = new Map(Object.entries({ ETH: 2000, SOL: 100, BTC: 50000, BNB: 400, USDC: 0.9996 })
  .map(([symbol, usd]) => [symbol, { usd }]));

test("total assets aggregate USDC once and weight the five supported assets by value", () => {
  const balances = new Map([
    ["sepolia", { native: 5n * 10n ** 16n, usdc: 12500000n }],
    ["devnet", { native: 1000000000n, usdc: 87500000n }],
    ["signet", { native: 200000n }],
    ["bnb", { native: 250000000000000000n }],
  ]);
  const result = holdings(balances, prices);
  assert.equal(result.total, 49996n);
  assert.equal(result.assets.length, 5);
  assert.equal(result.assets.reduce((sum, row) => sum + row.share, 0), 1000);
  assert.equal(result.assets.reduce((sum, row) => sum + row.cents, 0n), result.total);
  assert.deepEqual(result.assets.at(-1), { symbol: "USDC", units: 100000000n, cents: 9996n, decimals: 6, share: 200 });
});

test("a missing balance or price never produces a partial dollar total", () => {
  const incomplete = new Map([["sepolia", { native: 10n ** 18n }]]);
  assert.equal(holdings(incomplete, prices).loading, true);
  incomplete.get("sepolia").usdc = null;
  assert.deepEqual(holdings(incomplete, prices).missing, ["Sepolia USDC balance"]);
  incomplete.get("sepolia").usdc = 0n;
  const noPrices = holdings(incomplete, new Map());
  assert.equal(noPrices.total, undefined);
  assert.deepEqual(noPrices.missing, ["ETH price"]);
  assert.equal(holdings(incomplete, prices).total, 200000n);
  incomplete.get("sepolia").native = 0n;
  assert.deepEqual(holdings(incomplete, new Map()).assets, []);
  incomplete.get("sepolia").native = 1n;
  assert.equal(holdings(incomplete, prices).total, 0n);
  assert.equal(holdings(incomplete, prices).assets[0].units, 1n);
});
