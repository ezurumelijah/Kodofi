import { test } from "node:test";
import assert from "node:assert/strict";
import { address, assetFor, canReplay, confirm, networks, parseAmount, readRequest,
  review, routes, spendable, startSession } from "../src/payments.ts";
import { assets, balanceHistory, OPENING_USDC, portfolio, quantityText } from "../src/portfolio.ts";
import { project, units } from "../src/transfer.ts";

const session = startSession("B00CDA7A");
const receipt = project({ opening: OPENING_USDC, amount: units("125") }, []);
const draft = { direction: "send", symbol: "USDC", network: "SOL", amount: "15.25",
  recipient: "KODO-USDC-SOL-ABC12345" };
const preview = (fields = {}, s = session, r = receipt) => review({ ...draft, ...fields }, s, r);

test("only supported demo requests cross the recipient boundary", () => {
  const result = readRequest(" KODO-USDC-SOL-ABC12345?amount=0.000001 ");
  assert.equal(result.amount, "0.000001");
  assert.equal(result.network, "SOL");
  for (const value of ["0x123", "https://example.com", "KODO-BTC-ETH-ABC12345",
    "KODO-USDC-SOL-XYZ00000", "KODO-USDC-BTC-ABC12345", draft.recipient + "?amount=1&amount=2",
    draft.recipient + "?amount=1.0000001", "KODO-X-SOL-ABC12345"]) {
    assert.throws(() => readRequest(value));
  }
  assert.throws(() => preview({ recipient: "KODO-USDC-SOL-B00CDA7A" }), /own/);
  assert.throws(() => preview({ recipient: "KODO-ETH-ETH-ABC12345" }), /different asset/);
  assert.throws(() => preview({ network: "ETH" }), /Solana/);
  assert.throws(() => preview({ recipient: draft.recipient + "?amount=123" }), /differs/);
  assert.throws(() => preview({ direction: "receive" }), /own receive/);
});

test("amount validation preserves 18 decimal places and refuses rounding", () => {
  assert.equal(parseAmount("0.000000000000000001", assetFor("ETH")), 1n);
  assert.equal(parseAmount("0.00000001", assetFor("BTC")), 1n);
  for (const value of ["", "0", "0.00", "1,000", "1e5", "1.1234567", "-1", "1.", "1000001"]) {
    assert.throws(() => preview({ amount: value }));
  }
});

test("review is read-only, cancel costs nothing and duplicate confirmation cannot debit twice", () => {
  const quote = preview();
  assert.deepEqual(session.changes, {});
  assert.equal(quote.remaining, OPENING_USDC - units("15.25"));
  assert.equal(quote.fee, 5000n);
  const updated = confirm(quote, session, receipt);
  assert.deepEqual(updated.changes, { USDC: -15250000n, SOL: -5000n });
  assert.equal(confirm(quote, updated, receipt), updated);
  assert.equal(updated.entries.length, 1);
  assert.throws(() => confirm({ ...quote, fee: 0n }, session, receipt), /Review/);
  assert.throws(() => confirm(quote, session, { ...receipt, stale: true }), /current/);
});

test("Max accounts for native fees and emptied positions do not break the portfolio", () => {
  let current = session;
  for (const symbol of ["USDC","SOL","BTC","ETH","AVAX"]) {
    const asset = assetFor(symbol);
    const network = routes[symbol][0];
    const max = spendable(asset, network, current, receipt);
    const value = quantityText(max, asset.decimals).replaceAll(",", "");
    const recipient = address(asset, network, "ACBD1234");
    const next = preview({ symbol, network, recipient, amount: value }, current);
    assert.equal(next.remaining, 0n);
    current = confirm(next, current, receipt);
    assert.equal(spendable(asset, network, current, receipt), 0n);
    if (symbol === "SOL") assert.throws(() => preview({ symbol, network, recipient, amount: "1" }, current));
  }
  const wallet = { ...receipt, changes: current.changes };
  assert.equal(portfolio(wallet).total, 0n);
  assert.equal(balanceHistory("30D", wallet).at(-1).cents, 0n);
});

test("USDC needs native funds and does not silently switch networks", () => {
  const noGas = { ...session, changes: { SOL: -assetFor("SOL").balance } };
  assert.throws(() => preview({}, noGas), /Insufficient SOL/);
  const ethereum = preview({ network: "ETH", recipient: "KODO-USDC-ETH-ABC12345" }, noGas);
  assert.equal(ethereum.fee, networks.ETH.fee);
});

test("deposit limits do not trap funds when Max spends accumulated balances", () => {
  const receive = { direction: "receive", recipient: "KODO-USDC-SOL-B00CDA7A" };
  assert.throws(() => preview({ ...receive, amount: "1000001" }), /simulated deposit/);
  const funded = confirm(preview({ ...receive, amount: "1000000" }), session, receipt);
  const send = preview({ amount: "1001240.5" }, funded);
  assert.equal(send.remaining, 0n);
});

test("a deposit that funded a send cannot be silently rewound", () => {
  const settled = { ...receipt, status: "Settled", available: OPENING_USDC + units("125") };
  const quote = preview({ amount: "1300" }, session, settled);
  assert.throws(() => preview({ amount: "1300" }), /Insufficient/);
  const after = confirm(quote, session, settled);
  assert.ok(!canReplay(after, receipt));
  assert.ok(canReplay(after, settled));
});

test("simulated receipts increase only the selected asset and the final chart point", () => {
  for (const asset of assets) {
    for (const network of routes[asset.symbol]) {
      const request = preview({ direction: "receive", symbol: asset.symbol, network,
        recipient: address(asset, network, session.account), amount: "1" });
      const { changes } = confirm(request, session, receipt);
      assert.equal(request.fee, 0n);
      assert.equal(changes[asset.symbol], 10n ** BigInt(asset.decimals));
      const after = balanceHistory("24H", { ...receipt, changes });
      const before = balanceHistory("24H", receipt);
      assert.deepEqual(after.slice(0, -1), before.slice(0, -1));
      assert.equal(after.at(-1).cents - before.at(-1).cents, asset.price);
    }
  }
});
