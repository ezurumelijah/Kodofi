import { test } from "node:test";
import assert from "node:assert/strict";
import {
  assets, balanceHistory, changeBps, dollars, END, history, HOUR, OPENING_USDC,
  balanceText, percent, periods, portfolio, quantityText, quote, valueInCents, weights,
} from "../src/portfolio.ts";
import { project, units } from "../src/transfer.ts";
import { scenarios } from "../src/scenarios.ts";

const opening = { available: OPENING_USDC };

test("USD pricing rounds once per position and preserves large base units", () => {
  assert.equal(valueInCents(4999n, 6, 100n), 0n);
  assert.equal(valueInCents(5000n, 6, 100n), 1n);
  assert.equal(valueInCents(2125000000000000000n, 18, 345862n), 734957n);
  assert.equal(valueInCents(9007199254740993000000000000000000n, 18, 100n), 900719925474099300n);
  assert.throws(() => valueInCents(-1n, 6, 100n));
});

test("amount display handles losses, tiny quantities, whole units and zero change", () => {
  assert.equal(dollars(-100001n), "−$1,000.01");
  assert.equal(balanceText(1n, 18), "< 0.000001");
  assert.equal(balanceText(999999999999999999n, 18), "≈ 1");
  assert.equal(balanceText(2013000000n, 9), "2.013");
  assert.equal(quantityText(1n, 18), "0.000000000000000001");
  assert.equal(quantityText(28000000000000000000n, 18), "28");
  assert.equal(quantityText(1240500000n, 6), "1,240.5");
  assert.equal(percent(changeBps(20000n, 19999n)), "−0.01%");
  assert.equal(percent(changeBps(20000n, 20001n)), "+0.01%");
  assert.equal(percent(changeBps(1n, 1n)), "0.00%");
  assert.throws(() => changeBps(0n, 1n));
});

test("allocation totals 100.0% with deterministic ties and small positions", () => {
  assert.deepEqual(weights([1n, 1n, 1n, 0n]), [334, 333, 333, 0]);
  assert.deepEqual(weights([1n, 10000n]), [0, 1000]);
  assert.throws(() => weights([0n]));
  assert.throws(() => weights([1n, -1n]));
  const { holdings, total } = portfolio(opening);
  assert.equal(holdings.reduce((sum, h) => sum + h.share, 0), 1000);
  assert.equal(total, 2493608n);
  assert.equal(holdings.reduce((sum, h) => sum + h.value, 0n), total);
});

test("all chart windows have exact UTC endpoints, consistent prices and reconciled totals", () => {
  const end = portfolio(opening).total;
  const known = new Map();
  for (const [period, { hours }] of Object.entries(periods)) {
    const series = balanceHistory(period, opening);
    assert.equal(series[0].time, END - hours * HOUR);
    assert.deepEqual(series.at(-1), { time: END, cents: end });
    const prices = assets.map(asset => history(period, ago => quote(asset, ago)));
    for (const [i, { time, cents }] of series.entries()) {
      if (i > 0) assert.ok(series[i - 1].time < time);
      if (known.has(time)) assert.equal(known.get(time), cents);
      known.set(time, cents);
      const expected = assets.reduce((sum, asset, j) => sum +
        valueInCents(asset.balance, asset.decimals, prices[j][i].cents), 0n);
      assert.equal(cents, expected);
    }
  }
});

for (const scenario of scenarios) {
  test(scenario.name + " only affects the final portfolio value after settlement", () => {
    const before = balanceHistory("7D", opening);
    const events = [];
    for (const step of scenario.steps) {
      events.push(step.event);
      const state = project({ opening: OPENING_USDC, amount: units("125") }, events);
      const { total, holdings } = portfolio(state);
      const after = balanceHistory("7D", state);
      assert.deepEqual(after.slice(0, -1), before.slice(0, -1));
      assert.equal(after.at(-1).cents, total);
      assert.equal(total, state.status === "Settled" ? 2506108n : 2493608n);
      assert.equal(holdings.find(h => h.asset.symbol === "USDC").quantity, state.available);
      assert.equal(holdings.reduce((sum, h) => sum + h.share, 0), 1000);
    }
  });
}
