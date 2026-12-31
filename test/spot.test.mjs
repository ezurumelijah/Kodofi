import { test } from "node:test";
import assert from "node:assert/strict";
import { walletPrices } from "../src/spot.ts";
import { samplePrices, spotUrl } from "./spot-fixture.mjs";

const now = Date.UTC(2026, 11, 1);
const signal = new AbortController().signal;
const alternate = (id, symbol, age = 1000) => Response.json({ id, symbol,
  last_updated: new Date(now - age).toISOString(), quotes: { USD: { price: 124, percent_change_24h: -1 } } });

test("one fixed request fetches each market without account data or credentials", async () => {
  const calls = [];
  const prices = await walletPrices(signal, async (url, options) => {
    calls.push([url, options.credentials, options.referrerPolicy, options.redirect, options.body]);
    return Response.json(samplePrices(now));
  }, now);
  assert.deepEqual(calls, [[spotUrl, "omit", "no-referrer", "error", undefined]]);
  assert.deepEqual([...prices.keys()], ["ETH", "SOL", "BTC", "BNB", "USDC"]);
  assert.equal(prices.get("USDC").usd, 0.9999);
  assert.equal(prices.get("SOL").change, -2.4);
});

test("only missing, invalid and stale prices use the backup, which must match the asset and time", async () => {
  const data = samplePrices(now);
  data.ethereum.usd_24h_change = "unknown";
  data.solana.last_updated_at -= 601;
  data.bitcoin.last_updated_at += 110;
  data.binancecoin.usd = -1;
  delete data["usd-coin"];
  const requests = [];
  const prices = await walletPrices(signal, async url => {
    if (url === spotUrl) return Response.json(data);
    requests.push(url);
    if (url.includes("sol-solana")) return alternate("sol-solana", "SOL");
    if (url.includes("btc-bitcoin")) return alternate("btc-bitcoin", "SOL");
    if (url.includes("bnb-binance-coin")) return alternate("bnb-binance-coin", "BNB", 700000);
    return alternate("other-token", "USDC");
  }, now);
  assert.equal(requests.length, 4);
  assert(!requests.some(url => url.includes("eth-ethereum")));
  assert.equal(prices.size, 2);
  assert.equal(prices.get("ETH").change, null);
  assert.deepEqual(prices.get("SOL"), { usd: 124, change: -1, time: now - 1000, source: "CoinPaprika" });
});

test("price outages leave missing prices blank and an aborted overview cannot trigger retries", async () => {
  const prices = await walletPrices(signal, async url => {
    if (url === spotUrl) return new Response(null, { status: 429 });
    throw new Error("Offline");
  }, now);
  assert.equal(prices.size, 0);
  const controller = new AbortController();
  let requests = 0;
  await assert.rejects(walletPrices(controller.signal, async () => {
    requests++;
    controller.abort();
    return Response.json({});
  }, now), { name: "AbortError" });
  assert.equal(requests, 1);
});
