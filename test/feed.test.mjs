import { test } from "node:test";
import assert from "node:assert/strict";
import { exportActivity, searchActivity } from "../src/feed.ts";

test("a swap keeps its ETH amount and exact USDC credit searchable and exportable", () => {
  const swap = { chain: "sepolia", id: "0x" + "1".repeat(64), time: null, height: 20, amount: 10n ** 16n,
    status: "Confirmed", action: "Swap", usdcReceived: 1234567890n };
  assert.deepEqual(searchActivity([swap], "ETH USDC swap"), [swap]);
  assert.match(exportActivity([swap]), /"ETH","0.01","1234.56789"/);
});

test("an allowance never appears as a debit and reverse swaps export verified amounts before gas", () => {
  const common = { chain: "sepolia", id: "0x" + "2".repeat(64), time: null, height: 30, status: "Confirmed" };
  const approval = { ...common, action: "Approval", usdcApproved: 100000000n };
  const swap = { ...common, action: "Swap", reverseSwap: { usdcPaid: 100000000n, ethReceived: 3024150121859263n } };
  assert.deepEqual(searchActivity([approval, swap], "approval usdc"), [approval]);
  assert.deepEqual(searchActivity([approval, swap], "usdc swap"), [swap]);
  assert.match(exportActivity([approval]), /"ETH","","","100","",""/);
  assert.match(exportActivity([swap]), /"ETH","","","","100","0.003024150121859263"/);
});

test("activity search combines network, status, action and ID and exports every match with exact amounts", () => {
  const entries = Array.from({ length: 8 }, (_, index) => ({ chain: "sepolia", id: "0x" + "c".repeat(63) + index,
    time: null, height: null, amount: 1000000000000000000001n, status: "Pending", action: "Received" }));
  const sol = { chain: "devnet", id: "demo", time: 1000, height: 7, action: "Transaction", status: "Finalized" };
  const rows = [...entries, sol];
  assert.deepEqual(searchActivity(rows, "eth RECEIVED pending"), entries);
  assert.deepEqual(searchActivity(rows, "demo finalized"), [sol]);
  assert.deepEqual(searchActivity(rows, "BTC"), []);
  const csv = exportActivity(rows);
  assert.equal(csv.trim().split("\r\n").length, 10);
  assert.ok(csv.includes('"1000.000000000000000001"'));
  assert.ok(csv.includes('"1970-01-01T00:00:01.000Z","Transaction","Finalized","7","SOL",""'));
});
