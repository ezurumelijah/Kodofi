import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium, webkit, firefox } from "playwright-core";
import { fulfillPrices, spotUrl } from "./spot-fixture.mjs";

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
      if (route.request().url() === spotUrl) return fulfillPrices(route);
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

test("hosted recovery page never creates phrase inputs or enables a generator", async () => {
  const tool = await readFile("dist/recovery.html", "utf8");
  await withProfile("chrome", 360, async p => {
    await p.click("#net-connect");
    await p.click("#recovery-guide summary");
    assert.equal(await p.getAttribute("#recovery-tool", "download"), "Kodofi-recovery.html");
    await p.route(site + "recovery.html", route => route.fulfill({ contentType: "text/html", body: tool }));
    await p.goto(site + "recovery.html");
    assert(await p.isVisible("#blocked"));
    assert.equal(await p.locator("textarea, input, button").count(), 0);
  });
});

test("offline phrase confirmation, recovery, password change and import into a clean wallet", async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  const password = crypto.randomUUID();
  let wallet;
  try {
    const p = await browser.newPage({ offline: true, viewport: { width: 320, height: 800 } });
    p.setDefaultTimeout(8000);
    const errors = [];
    p.on("pageerror", e => errors.push(e.name));
    p.on("request", r => { if (!r.url().startsWith("file:")) errors.push("Unexpected request"); });
    await p.goto(new URL("../dist/recovery.html", import.meta.url).href);
    await p.click("#generate");
    assert.equal(await p.locator("#words li").count(), 12);
    const unrelated = (await p.locator("#words li").allTextContents()).join(" ");
    await p.evaluate(() => window.dispatchEvent(new Event("pagehide")));
    assert.equal(await p.locator("#words li").count(), 0);
    await p.selectOption("#size", "24");
    await p.click("#generate");
    const words = (await p.locator("#words li").allTextContents()).join(" ");
    assert.equal(words.split(" ").length, 24);
    assert(await p.evaluate(() => document.body.scrollWidth <= innerWidth));
    await p.click("#recorded");
    assert.equal(await p.locator("#words li").count(), 0);
    await p.fill("#password", password);
    await p.fill("#confirm", password);
    await p.fill("#phrase", "invalid");
    await p.click("#seal");
    assert.match(await p.innerText("#error"), /spelling/);
    assert(await p.isHidden("#ready"));
    await p.fill("#phrase", unrelated);
    await p.click("#seal");
    assert.match(await p.innerText("#error"), /do not match/);
    assert(await p.isHidden("#ready"));
    async function prepare() {
      await p.click("#seal");
      await p.waitForSelector("#download");
      assert(await p.evaluate(() => Array.from(document.querySelectorAll("textarea, input")).every(i => !i.value)));
      assert(await p.evaluate(() => document.body.scrollWidth <= innerWidth));
      return p.locator("dd").allTextContents();
    }
    async function download() {
      const waiting = p.waitForEvent("download");
      await p.click("#download");
      const buffer = await readFile(await (await waiting).path());
      assert(!buffer.includes(words) && !buffer.includes(password));
      return buffer;
    }
    await p.fill("#phrase", words);
    const addresses = await prepare();
    const buffer = await download();
    await p.click("#reset");
    await p.click("#restore");
    await p.fill("#phrase", words);
    await p.fill("#password", password);
    await p.fill("#confirm", password);
    assert.deepEqual(await prepare(), addresses);
    await p.click("#reset");
    await p.click("#change");
    await p.setInputFiles("#source", { name: "backup.json", mimeType: "application/json", buffer });
    const replacement = crypto.randomUUID();
    await p.fill("#current", password);
    await p.fill("#password", replacement);
    await p.fill("#confirm", replacement);
    assert.deepEqual(await prepare(), addresses);
    wallet = { addresses, password: replacement, buffer: await download() };
    assert(await p.evaluate(() => !localStorage.length && !sessionStorage.length));
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
  await withProfile("chrome", 360, async p => {
    await p.click("#net-connect");
    await inspect(p, wallet, true);
    await p.click("#local-save");
    await p.waitForSelector("#local-use");
  });
});

for (const [index, source] of names.entries()) {
  const target = names[(index + 1) % names.length];
  test("encrypted backup from " + source + " restores in fresh " + target + " profile only after confirmation", async () => {
    const wallet = await withProfile(source, 1100, create);
    await withProfile(target, 360, async p => {
      // Intercept the public probes when the restored account opens on Wallet.
      for (const origin of ["https://ethereum-sepolia.publicnode.com/", "https://sepolia.drpc.org/"]) {
        await p.route(origin, r => {
          assert.equal(r.request().postDataJSON().method, "eth_chainId");
          return r.abort();
        });
      }
      await p.route("https://eth-sepolia.blockscout.com/api/v2/blocks/0", r => r.abort());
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
      await p.click("#net-receive");
      assert.equal(await p.textContent("#receive-address"), wallet.addresses[0]);
      assert(await p.isHidden("#connect-prompt"));
      await p.click("#net-send");
      assert.equal(await p.textContent("#sepolia-from"), wallet.addresses[0]);
      await p.click("#wallet-return");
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
