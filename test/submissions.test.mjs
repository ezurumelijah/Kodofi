import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeSubmissions, pendingStatus, submissionLimit } from "../src/submissions.ts";
import { chains } from "../src/testnets.ts";

const now = Date.now();
const item = { chain: "sepolia", id: chains.sepolia.tx, operation: "swap", started: now };
const decode = rows => decodeSubmissions(JSON.stringify(rows), now);

test("restore only a bounded list of recent, validated transaction references on their own network", () => {
  const rows = Object.entries(chains).map(([chain, net]) => ({ chain, id: net.tx, operation: "transfer", started: now }));
  assert.deepEqual(decode(rows), rows);
  assert.deepEqual(decode([{ ...item, status: "Confirmed", review: { to: "wrong" }, account: "unexpected" }, item]), [item]);
  assert.equal(decode(Array.from({ length: submissionLimit + 1 }, (_, i) =>
    ({ ...item, id: "0x" + i.toString(16).padStart(64, "0") }))).length, submissionLimit);
  for (const change of [{ chain: "mainnet" }, { chain: "constructor" }, { chain: "bnb" }, { id: chains.signet.tx },
    { id: "invalid" }, { operation: "<b>Transfer</b>" }, { started: now + 1 }, { started: now - 86400000 }]) {
    assert.deepEqual(decode([{ ...item, ...change }]), []);
  }
  for (const bad of [null, "", "null", "{}", "wrong", "[null]", "x".repeat(10000)]) {
    assert.deepEqual(decodeSubmissions(bad), []);
  }
});

test("only unresolved submissions are resumable", () => {
  for (const state of ["Submitted", "Pending", "Processed", "Submission unconfirmed", "Check status"]) assert(pendingStatus(state));
  for (const state of ["Review mismatch", "Confirmed", "Finalized", "Failed", "Allowance reset", "100 USDC approved"]) {
    assert(!pendingStatus(state));
  }
});
