import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium, webkit, firefox } from "playwright-core";

const site = "https://kodofi.test/";
const html = await readFile("dist/index.html", "utf8");
const engines = { chrome: chromium, webkit, firefox };
const names = (process.env.KODOFI_RECOVERY_BROWSERS ?? "chrome").split(",");

async function withProfile(name, width, check) {
  const browser = await engines[name].launch(name === "chrome" ? { channel: "chrome" } : {});
  try {
    const p = await browser.newPage({ viewport: { width, height: 820 }, acceptDownloads: true });
    const errors = [];
    p.on("pageerror", e => errors.push(e.name));
    p.setDefaultTimeout(12000);
    await p.route("**/*", route => {
      if (route.request().url() === site) return route.fulfill({ contentType: "text/html", body: html });
      errors.push("Unexpected external request");
      return route.abort();
    });
    await p.goto(site);
    const output = await check(p);
    assert.deepEqual(errors, []);
    return output;
  } finally { await browser.close(); }
}

async function create(p) {
  const password = crypto.randomUUID();
  await p.click("#net-connect");
  await p.click("#local-open");
  await p.fill("#local-password", password);
  await p.fill("#local-confirm", password);
  await p.click("#local-submit");
  await p.waitForSelector("#local-download");
  const addresses = await p.locator("#local-addresses code").allTextContents();
  assert.equal(addresses.length, 3);
  const download = p.waitForEvent("download");
  await p.click("#local-download");
  const buffer = await readFile(await (await download).path());
  assert(!buffer.includes(password));
  for (const address of addresses) assert(!buffer.includes(address));
  return { password, buffer, addresses };
}

async function inspect(p, wallet, wrongFirst = false) {
  await p.click("#local-restore");
  await p.setInputFiles("#local-file", { name: "backup.json", mimeType: "application/json", buffer: wallet.buffer });
  if (wrongFirst) {
    await p.fill("#local-password", crypto.randomUUID());
    await p.click("#local-submit");
    await p.waitForFunction(() => document.querySelector("#wallet-message").textContent.includes("Could not unlock"));
    assert.equal(await p.inputValue("#local-password"), "");
    assert(await p.isHidden("#local-ready"));
  }
  await p.fill("#local-password", wallet.password);
  await p.click("#local-submit");
  await p.waitForSelector("#local-done");
  assert.equal(await p.inputValue("#local-file"), "");
  assert.equal(await p.inputValue("#local-password"), "");
  assert(await p.isHidden("#local-use"));
  assert.deepEqual(await p.locator("#local-addresses code").allTextContents(), wallet.addresses);
  assert(await p.locator("#wallet-dialog").evaluate(d => d.scrollWidth <= d.clientWidth));
}

for (const [index, source] of names.entries()) {
  const target = names[(index + 1) % names.length];
  test("encrypted backup from " + source + " restores in fresh " + target + " profile only after confirmation", async () => {
    const wallet = await withProfile(source, 1100, create);
    await withProfile(target, 360, async p => {
      await p.click("#net-connect");
      await inspect(p, wallet, true);
      assert(await p.isVisible("#local-save"));
      await p.click("#local-done");
      await p.waitForSelector("#local-open");
      assert.match(await p.textContent("#local-open"), /Create/);
      assert(await p.isHidden("#local-account"));
      await inspect(p, wallet);
      await p.click("#local-save");
      await p.waitForSelector("#local-use");
      await p.click("#local-use");
      assert.equal(await p.inputValue("#net-input"), wallet.addresses[0]);
      await p.reload();
      assert.equal(await p.inputValue("#net-input"), "");
      await p.click("#net-connect");
      await inspect(p, wallet);
      assert.match(await p.textContent("#local-result"), /matches Account 1/);
      assert(await p.isHidden("#local-save"));
      await p.click("#local-done");
      await p.waitForSelector("#local-open");
      assert.equal(await p.locator("#local-account option").count(), 1);
      await p.click("#local-open");
      await p.fill("#local-password", wallet.password);
      await p.click("#local-submit");
      await p.waitForSelector("#wallet-dialog", { state: "hidden" });
      assert.equal(await p.inputValue("#net-input"), wallet.addresses[0]);
    });
  });
}
