import { test } from "node:test";
import assert from "node:assert/strict";
import { encode } from "uqr";
import { readRequest, review, routes, startSession } from "../src/payments.ts";
import { examples } from "../src/addresses.ts";
import { qrPixels, decodeRequest } from "../src/qr.ts";
import { project, units } from "../src/transfer.ts";

// Public examples from ERC-55, Solana's native mint, and BIP-350.
const eth = "0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed";
const sol = "So11111111111111111111111111111111111111112";
const btc = "bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0";
const route = network => ({ network, symbol: network });

test("each send sample matches the selected route and cannot become a receive QR", () => {
  for (const [symbol, networks] of Object.entries(routes)) {
    for (const network of networks) {
      const example = examples[network];
      assert.equal(readRequest(example, { symbol, network }).recipient, example);
      assert.throws(() => qrPixels(example));
    }
  }
});

test("EVM mixed case follows ERC-55 and the user selects the network", () => {
  for (const network of ["ETH", "AVAX"]) {
    const selected = { symbol: "USDC", network };
    assert.equal(readRequest(eth, selected).network, network);
    assert.equal(readRequest(eth.toLowerCase(), selected).amount, "");
    for (const bad of [eth.replace("A", "a"), eth.slice(2), eth + "0", sol, "ethereum:" + eth]) {
      assert.throws(() => readRequest(bad, selected));
    }
  }
});

test("Solana requires a 32-byte base58 address", () => {
  assert.equal(readRequest(sol, route("SOL")).recipient, sol);
  for (const bad of [sol.slice(1), sol.replace("o", "0"), eth, btc, "1".repeat(33)]) {
    assert.throws(() => readRequest(bad, route("SOL")));
  }
});

test("Bitcoin checks mainnet prefixes, legacy checksums and witness variants", () => {
  const good = [btc, "BC1QW508D6QEJXTDG4Y5R3ZARVARY0C5XW7KV8F3T4",
    "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa", "3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy"];
  for (const text of good) {
    assert.equal(readRequest(text, route("BTC")).recipient, text);
    assert.throws(() => readRequest(text.slice(0, -1) + "x", route("BTC")));
  }
  for (const bad of ["mipcBbFg9gMiCh81Kj8tqqdgoZub1ZJRfn", btc.replace("bc", "Bc"),
    "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kemeawh", btc.slice(0, -6) + "h2y7hd", sol]) {
    assert.throws(() => readRequest(bad, route("BTC")));
  }
});

test("public addresses are permitted only for simulated sends with an explicit route", () => {
  const session = startSession("DECA1234");
  const state = project({ opening: units("100"), amount: units("2") }, []);
  for (const [network, recipient] of [["ETH", eth], ["SOL", sol], ["BTC", btc]]) {
    const draft = { ...route(network), recipient, direction: "send", amount: "0.001" };
    assert.equal(review(draft, session, state).draft.recipient, recipient);
    assert.throws(() => review({ ...draft, direction: "receive" }, session, state));
    assert.throws(() => qrPixels(recipient));
    assert.throws(() => readRequest(recipient));
  }
});

test("an externally generated raw QR requires the correct send route", () => {
  const { data, size } = encode(btc, { border: 4 });
  const width = size * 5;
  const pixels = new Uint8ClampedArray(width * width * 4).fill(255);
  for (let i = 0; i < width * width; i++) {
    if (data[Math.floor(i / width / 5)][Math.floor(i % width / 5)]) pixels.fill(0, i * 4, i * 4 + 3);
  }
  assert.equal(decodeRequest(pixels, width, width, route("BTC")).recipient, btc);
  assert.throws(() => decodeRequest(pixels, width, width, route("ETH")));
});
