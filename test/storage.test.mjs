import { test } from "node:test";
import assert from "node:assert/strict";
import { balanceAt, deserialize, newWallet, openWallet, serialize } from "../src/storage.ts";
import { confirm, review } from "../src/payments.ts";
import { units } from "../src/transfer.ts";

const recipient = "So11111111111111111111111111111111111111112";
const send = { direction: "send", recipient, network: "SOL", symbol: "USDC", amount: "1300" };
function funded() {
  const { replay, session } = newWallet();
  const settled = { ...replay, cursor: 3 };
  const state = balanceAt(settled);
  return { replay: settled, session: confirm(review(send, session, state), session, state, 12345) };
}

test("reload rebuilds exact balances and preserves historical quotes after editing a settled deposit", () => {
  const wallet = funded();
  const later = { ...wallet.replay, amount: units("200") };
  const state = balanceAt(later);
  const receive = { ...send, direction: "receive", amount: "1.04", recipient: "KODO-USDC-SOL-" + wallet.session.account };
  const session = confirm(review(receive, wallet.session, state), wallet.session, state);
  const raw = serialize({ session, replay: later });
  assert.equal(raw.includes(recipient), false);
  assert.equal(raw.includes("remaining"), false);
  const reloaded = deserialize(raw);
  assert.deepEqual(reloaded, { session, replay: later });
  assert.equal(reloaded.session.entries[0].remaining, units("65.50"));
  assert.equal(reloaded.session.entries[1].remaining, units("141.54"));
  assert.equal(reloaded.session.changes.SOL, -5000n);
  assert.throws(() => review(reloaded.session.entries[0].draft, session, state));
});

test("invalid saved data and rewinds that overdraw USDC fail closed", () => {
  const raw = serialize(funded());
  for (const mutate of [
    w => w.version++, w => w.account = "bad", w => w.replay.cursor = 0,
    w => w.replay.active = -1, w => w.replay.amount = "0",
    w => w.entries[0].time = "yesterday", w => w.entries[0].draft.direction = "credit",
    w => w.entries[0].draft.amount = "1e-6", w => w.entries[0].draft.network = "BTC",
    w => w.entries[0].opening = "100", w => w.entries[0].draft.recipient = "=formula",
  ]) {
    const w = JSON.parse(raw);
    mutate(w);
    assert.throws(() => deserialize(JSON.stringify(w)));
  }
});

test("a stale writer or a corrupt record cannot replace the saved wallet", () => {
  const warnings = [];
  const warn = text => warnings.push(text);
  let raw = serialize(funded());
  const storage = { getItem: () => raw, setItem: (_, next) => { raw = next; } };
  const first = openWallet(storage, warn);
  const second = openWallet(storage, warn);
  first.save(newWallet());
  const latest = raw;
  second.save(second.wallet);
  assert.equal(raw, latest);
  assert.match(warnings.pop(), /Another tab/);
  raw = "{";
  const temporary = openWallet(storage, warn);
  temporary.save(temporary.wallet);
  assert.equal(raw, "{");
  assert.match(warnings.pop(), /unavailable/);
});

test("denied storage and quota failures keep the demo usable in memory", () => {
  const denied = () => { throw new Error("Storage blocked"); };
  for (const getItem of [denied, () => null]) {
    const warnings = [];
    const tab = openWallet({ getItem, setItem: denied }, text => warnings.push(text));
    tab.save(tab.wallet);
    assert.equal(warnings.length, 1);
    assert.equal(tab.wallet.session.entries.length, 0);
  }
});
