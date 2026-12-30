import { test } from "node:test";
import assert from "node:assert/strict";
import { activity, csv, filterRows, receiptText } from "../src/history.ts";
import { balanceAt, newWallet } from "../src/storage.ts";
import { confirm, review } from "../src/payments.ts";

const initial = newWallet();
const midnight = new Date(2026, 11, 30).getTime();
const replay = { ...initial.replay, time: midnight - 1 };
const state = balanceAt(replay);
const recipient = "0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed";
const draft = { direction: "send", recipient, network: "ETH", symbol: "ETH", amount: "0.000000000000000001" };
const preview = review(draft, initial.session, state);
const session = confirm(preview, initial.session, state, midnight);
const rows = activity({ replay, session }, state);
const all = { search: "", from: "", to: "", asset: "", type: "", status: "" };
const select = changes => filterRows(rows, { ...all, ...changes });

test("history filters combine metadata, local calendar boundaries and partial addresses", () => {
  assert.deepEqual(select({ search: "ETHereum #1 0x5aa", type: "Sent", asset: "ETH",
    from: "2026-12-30", to: "2026-12-30", status: "Completed" }), [rows[0]]);
  assert.deepEqual(select({ to: "2026-12-29" }), [rows[1]]);
  assert.deepEqual(select({ search: "DUPLICATE", type: "Deposit", status: "Confirming" }), [rows[1]]);
  assert.deepEqual(select({ search: "ETH", asset: "SOL" }), []);
  assert.deepEqual(select({ from: "2026-12-30", to: "2026-12-29" }), []);
});

test("the simulator contributes one row, ordered by last change even when stale", () => {
  const offline = { ...replay, time: midnight + 1, active: 2, cursor: 1 };
  const result = activity({ session, replay: offline }, balanceAt(offline));
  assert.equal(result.length, 2);
  assert.equal(result[0].status, "Stale");
  assert.equal(result[1].id, "#1");
  assert.match(receiptText(result[0]), /1 of 3 confirmations/);
});

test("filtered CSV and receipts preserve exact decimals, fees and simulation labels", () => {
  const file = csv(select({ asset: "ETH" }));
  assert.equal(file.trim().split("\r\n").length, 2);
  assert.doesNotMatch(file, /USDC/);
  const receipt = receiptText(rows[0]);
  for (const text of [file, receipt]) {
    assert.ok(text.includes("Simulation"));
    assert.ok(text.includes("0.000000000000000001"));
    assert.ok(text.includes("0.00065"));
    assert.ok(text.includes("0x5aAeb6…1BeAed"));
    assert.ok(!text.includes(recipient));
  }
  assert.ok(receipt.includes("2.124349999999999999 ETH"));
  assert.ok(csv([{ ...rows[0], amount: "1,200.12", network: 'Test, "route"' }])
    .includes('"1200.12","Test, ""route"""'));
});
