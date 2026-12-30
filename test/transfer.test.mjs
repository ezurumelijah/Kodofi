import { test } from "node:test";
import assert from "node:assert/strict";
import { format, project, units } from "../src/transfer.ts";
import { scenarios } from "../src/scenarios.ts";

const payment = { opening: units("1240.50"), amount: units("125") };
const block = { hash: "old", height: 101 };
const first = { kind: "included", block };
const removal = { kind: "orphaned", hash: block.hash };
const offline = { kind: "offline" };
const head = height => ({ kind: "head", height });
const snapshot = (block, head) => ({ kind: "snapshot", block, head });
const replay = (...events) => project(payment, events);

test("the opening balance excludes unobserved and unconfirmed deposits", () => {
  assert.equal(replay(head(101)).pending, 0n);
  assert.equal(replay().status, "Waiting");
  const seen = replay(first, head(102));
  assert.equal(seen.available, 1240500000n);
  assert.equal(seen.pending, 125000000n);
  assert.equal(seen.confirmations, 2);
});

test("one credit survives 1,000 duplicate callbacks before and after settlement", () => {
  const batch = Array(1000).fill(first);
  const end = replay(...batch, head(103), ...batch);
  assert.deepEqual(end, replay(first, head(103)));
  assert.equal(end.available, 1365500000n);
  assert.equal(end.pending, 0n);
});

test("a lagging or repeated head cannot add confirmations", () => {
  assert.deepEqual(replay(first, head(102), head(100), head(102)), replay(first, head(102)));
});

test("an orphaned block loses credit and stale receipts cannot revive it", () => {
  const end = replay(first, head(102), removal, first, head(120));
  assert.equal(end.pending, 0n);
  assert.equal(end.status, "Rechecking");
  assert.equal(end.available, payment.opening);
});

test("a replacement at the same height has a new confirmation count", () => {
  const next = { kind: "included", block: { hash: "new", height: 101 } };
  const history = [first, head(102), removal, next, removal, first];
  assert.equal(replay(...history).confirmations, 1);
  assert.equal(replay(...history, head(103)).available, 1365500000n);
});

test("a conflicting inclusion needs an explicit removal or snapshot", () => {
  assert.throws(() => replay(first, { kind: "included", block: { hash: "new", height: 102 } }),
    /conflicting/);
});

test("no ordinary event closes an outage, even a removal", () => {
  assert.deepEqual(replay(first, offline, head(300), removal), { ...replay(first), stale: true });
});

test("a snapshot can retract a pending receipt and restore it later", () => {
  const gap = [first, offline, snapshot(null, 105)];
  assert.equal(replay(...gap).pending, 0n);
  assert.equal(replay(...gap).stale, false);
  assert.equal(replay(...gap, first).pending, 0n);
  assert.equal(replay(...gap, snapshot(block, 105)).available, 1365500000n);
});

test("a contradiction after settlement freezes the last result for review", () => {
  for (const change of [removal, snapshot(null, 110), snapshot(block, 102)]) {
    const result = replay(first, head(103), change, snapshot(null, 120));
    assert.equal(result.status, "Review");
    assert.equal(result.available, 1365500000n);
  }
});

test("integer amounts round-trip beyond the safe floating-point range", () => {
  assert.equal(format(units("9007199254740993.000001")), "9,007,199,254,740,993.000001");
  assert.equal(format(units("0.1") + units("0.2")), "0.30");
  assert.equal(format(1n), "0.000001");
  assert.equal(format(0n), "0.00");
});

test("invalid amounts and precision are rejected without rounding", () => {
  for (const value of ["", "01", "1.", ".1", "1.0000001", "-1", "+1", "1e3", " 4", "NaN"]) {
    assert.throws(() => units(value));
  }
  assert.throws(() => project({ opening: 0n, amount: 0n }, []));
});

test("invalid block data cannot advance a receipt", () => {
  for (const value of [-1, 1.9, Infinity, 2 ** 53]) assert.throws(() => replay(head(value)));
  assert.throws(() => replay(snapshot(block, 100)));
  assert.throws(() => replay({ kind: "included", block: { hash: "", height: 100 } }));
});

for (const scenario of scenarios) {
  test(scenario.name + " ends with exactly one credit for every prefix replayed twice per event", () => {
    const events = scenario.steps.map(step => step.event);
    for (const amount of [1n, units("125"), units("9999.00005")]) {
      const transfer = { ...payment, amount };
      for (let i = 1; i <= events.length; i++) {
        const prefix = events.slice(0, i);
        const balance = project(transfer, prefix);
        assert.deepEqual(project(transfer, prefix.flatMap(e => [e, e])), balance);
        assert.ok(balance.available + balance.pending <= transfer.opening + amount);
      }
      const end = project(transfer, events);
      assert.equal(end.status, "Settled");
      assert.equal(end.available, transfer.opening + amount);
      assert.equal(end.pending, 0n);
      assert.equal(end.stale, false);
    }
  });
}
