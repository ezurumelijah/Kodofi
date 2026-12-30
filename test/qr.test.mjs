import { test } from "node:test";
import assert from "node:assert/strict";
import { qrPixels, decodeRequest } from "../src/qr.ts";
import { assets } from "../src/portfolio.ts";
import { address, routes } from "../src/payments.ts";

test("a saved QR image can round-trip all seven asset and network combinations", () => {
  for (const asset of assets) {
    for (const network of routes[asset.symbol]) {
      const wallet = address(asset, network, "DECA1234");
      const amount = "0." + "1".padStart(asset.decimals, "0");
      const { pixels, size } = qrPixels(wallet + "?amount=" + amount);
      const request = decodeRequest(pixels, size, size);
      assert.deepEqual(request, { asset, network, amount, recipient: wallet });
    }
  }
});

test("QR codes can omit an amount and unrelated images are rejected", () => {
  const { pixels, size } = qrPixels("KODO-BTC-BTC-ABCDEF12");
  assert.equal(decodeRequest(pixels, size, size).amount, "");
  assert.throws(() => qrPixels("https://example.com"));
  assert.throws(() => decodeRequest(new Uint8ClampedArray(40000), 100, 100), /No QR/);
});
