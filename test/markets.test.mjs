import { test } from "node:test";
import assert from "node:assert/strict";
import { performance, position, priceSeries, prices } from "../src/markets.ts";

const now = Date.UTC(2026, 11, 1, 12, 35);
const raw = Array.from({ length: 350 }, (_, i) => [Date.UTC(2026, 11, 1, 12 - i) / 1000, 0, 0, 0, 22.999]);
const ticker = { price: "21.50", time: new Date(now - 1000).toISOString() };

test("normalize reverse order, reject stale, missing and malformed samples", () => {
  const data = priceSeries(raw, ticker, "24H", now);
  assert.equal(data.length, 25);
  assert.equal(data[0].cents, 2300n);
  assert.equal(data.at(-1).cents, 2150n);
  for (const rows of [[], raw.slice(5), [raw[4], ...raw], [[1]], [...raw, [0, 1, 2, 3, NaN]]]) {
    assert.throws(() => priceSeries(rows, ticker, "24H", now));
  }
  assert.throws(() => priceSeries(raw, ticker, "24H", now + 16 * 60000));
  assert.throws(() => priceSeries(raw, { ...ticker, price: "NaN" }, "24H", now));
});

test("use exact quantities and exclude partial or mismatched portfolio totals", () => {
  const items = [position("ETH", "2", "18.55"), position("BTC", "0.1", "99.99")];
  const data = priceSeries(raw, ticker, "24H", now);
  const q = new Map([["ETH", data]]);
  assert.equal(performance(items, q), undefined);
  q.set("BTC", data);
  assert.equal(performance(items, q).value, 4515n);
  assert.equal(performance(items, q).cost, 4710n);
  assert.equal(performance(items, q).pnl, -195n);
  q.set("BTC", data.slice(1));
  assert.equal(performance(items, q), undefined);
  for (const s of ["-1", "1e3", "0", ".1", "1.123456789"]) assert.throws(() => position("BTC", s, "10"));
});

test("an unavailable price feed cannot be replaced with a fictional price", async () => {
  await assert.rejects(prices("BTC", "7D", new AbortController().signal, async (url, opts) => {
    assert.equal(opts.credentials, "omit");
    assert.match(url, /^https:\/\/api\.exchange\.coinbase\.com\/products\/BTC-USD\//);
    return new Response(null, { status: 429 });
  }), /unavailable/);
});
