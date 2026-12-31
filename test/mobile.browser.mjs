import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright-core";
import { fulfillPrices, spotUrl } from "./spot-fixture.mjs";
import { router } from "../src/swap-receipt.ts";
import { usdc, tokenAddress } from "../src/usdc.ts";
import { TOKEN_PROGRAM_ADDRESS } from "@solana-program/token";
import { devnetGenesis } from "../src/testnets.ts";

const site = "https://ezurumelijah.github.io/Kodofi/";
const landing = site + "?connect=metamask";
const handoff = "https://link.metamask.io/dapp/" + landing.slice("https://".length);
const solLanding = site + "?connect=solana";
const suffix = encodeURIComponent(solLanding) + "?ref=" + encodeURIComponent(site);
const appLinks = { phantom: "https://phantom.com/ul/browse/" + suffix, solflare: "https://solflare.com/ul/v1/browse/" + suffix };
const solAddress = "83astBRguLMdt2h5U1Tpdq5tjFoJ6noeGwaY3mDLVcri";
const android = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36";
const ios = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 CriOS/143.0 Mobile/15E148 Safari/604.1";
const address = "0x" + "5".repeat(40);
const html = await readFile("dist/index.html", "utf8");
let browser;
before(async () => { browser = await chromium.launch({ channel: "chrome" }); });
after(async () => { await browser?.close(); });

async function phone(t, userAgent = android, width = 390) {
  const page = await browser.newPage(userAgent === "desktop" ? { viewport: { width, height: 900 } }
    : { viewport: { width, height: 740 }, isMobile: true, hasTouch: true, userAgent });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  // Exercise the built document, blocking every external request including the app link.
  await page.route("**/*", route => {
    const url = route.request().url();
    if (url === spotUrl) return fulfillPrices(route);
    if (url === "https://sepolia.drpc.org/" || url === "https://bsc-testnet.bnbchain.org/") {
      assert.equal(route.request().postDataJSON().method, "eth_chainId");
      return route.abort();
    }
    if (url.split("?")[0] === site) return route.fulfill({ contentType: "text/html", body: html });
    if (url === handoff || Object.values(appLinks).includes(url)) return route.fulfill({ status: 204 });
    errors.push("Unexpected request to " + new URL(url).origin);
    return route.abort();
  });
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  return page;
}

test("published policy runs the built wallet but blocks unsigned inline scripts and embedded startup", async t => {
  const p = await phone(t);
  // Test a parser-inserted tag. A Playwright evaluation is already trusted by the browser.
  await p.addInitScript(() => {
    window.blockedDirectives = [];
    document.addEventListener("securitypolicyviolation", event => window.blockedDirectives.push(event.effectiveDirective));
  });
  await p.route(site, route => route.fulfill({ contentType: "text/html",
    body: html.replace("</body>", "<script>window.extraScriptRan = true</script></body>") }));
  await p.goto(site);
  await p.waitForSelector("#spot-refresh:enabled");
  assert.equal(await p.evaluate(() => document.styleSheets.length), 1);
  const policy = await p.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute("content");
  assert.match(policy, /default-src 'none'/);
  assert.match(policy, /form-action 'none'/);
  assert.doesNotMatch(policy, /unsafe-inline|unsafe-eval|\*/);
  await p.waitForFunction(() => window.blockedDirectives.length > 0);
  assert.deepEqual(await p.evaluate(() => window.blockedDirectives), ["script-src-elem"]);
  assert.equal(await p.evaluate(() => window.extraScriptRan), undefined);
  await p.goto("about:blank");
  await p.setContent('<iframe src="' + site + '"></iframe>');
  const frame = p.frameLocator("iframe");
  assert.match(await frame.locator("body").innerText(), /Open Kodofi directly/);
  assert.equal(await frame.locator("button").count(), 0);
});

// Allow only the identity probes expected on a connected Wallet overview.
// The activity tests supply full responses. Other tests exercise outages.
async function offlineWallet(p) {
  for (const url of ["https://ethereum-sepolia.publicnode.com/", "https://eth-sepolia.blockscout.com/api/v2/blocks/0",
    "https://api.devnet.solana.com/", "https://bsc-testnet-dataseed.bnbchain.org/"]) {
    await p.route(url, r => r.abort());
  }
}

// Only respond to the simulated wallet requests. No extension, keys or RPC needed.
function inject({ address, announce = false, chain = "0xaa36a7" }) {
  const events = new Map();
  const state = window.wallet = { chain, calls: [], accounts: [address], emit: (name, data) => events.get(name)?.(data) };
  const provider = {
    isMetaMask: true,
    on: (event, listener) => events.set(event, listener),
    removeListener: (event, listener) => { if (events.get(event) === listener) events.delete(event); },
    request: async ({ method, params }) => {
      state.calls.push(method);
      if (method === "eth_chainId") return state.delay ?? state.chain;
      if (method === "wallet_switchEthereumChain") {
        state.chain = params[0].chainId;
        return null;
      }
      if (method === "eth_requestAccounts" && state.error) throw { code: state.error };
      if (method === "eth_requestAccounts" || method === "eth_accounts") return state.accounts;
      if (method === "eth_getBalance") return "0xde0b6b3a7640000";
      if (method === "eth_estimateGas") return "0x5208";
      if (method === "eth_call" || method === "eth_getCode") return "0x";
      if (method === "eth_maxPriorityFeePerGas") return "0x1";
      if (method === "eth_feeHistory") return { baseFeePerGas: ["0x1", "0x2"] };
      if (method === "eth_sendTransaction") return new Promise(resolve => { state.sent = resolve; });
      throw Error("Unsupported method");
    },
  };
  if (announce) {
    window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: { provider, info: { name: "MetaMask" } } }));
  } else {
    window.ethereum = provider;
    window.dispatchEvent(new Event("ethereum#initialized"));
  }
}

for (const [platform, agent, width] of [["Android", android, 320], ["iPhone", ios, 390]]) {
  test(platform + " Chrome layout and fixed, referrer-free handoff", async t => {
    const p = await phone(t, agent, width);
    await p.addInitScript(granted => Object.defineProperty(navigator, "clipboard", {
      value: { writeText: async value => {
        if (!granted) throw Error("Clipboard blocked");
        window.copied = value;
      } },
    }), platform === "iPhone");
    await p.goto(site + "?private=draft#testnets");
    await p.tap("#net-connect");
    await p.waitForSelector("#metamask-open");
    assert.equal(await p.getAttribute("#metamask-open", "href"), handoff);
    await p.tap("#metamask-copy");
    await p.waitForSelector("#metamask-fallback");
    if (platform === "Android") {
      assert(await p.isVisible("#metamask-url"));
      assert.equal(await p.inputValue("#metamask-url"), landing);
    } else assert.equal(await p.evaluate(() => window.copied), landing);
    assert(await p.locator("#wallet-dialog").evaluate(d => d.scrollWidth <= d.clientWidth));
    const request = p.waitForRequest(handoff);
    await p.tap("#metamask-open");
    assert.equal((await (await request).allHeaders()).referer, undefined);
    await p.tap("#wallet-close");
    await p.tap("[data-chain=bnb]");
    await p.tap("#net-connect");
    assert.equal(await p.getAttribute("#metamask-open", "href"), handoff.replace("connect=metamask", "connect=bnb"));
    assert.equal(await p.inputValue("#metamask-url"), site + "?connect=bnb");
    await p.tap("#wallet-close");
    for (const chain of ["devnet", "signet"]) {
      await p.tap("[data-chain=" + chain + "]");
      await p.tap("#net-connect");
      assert(await p.isHidden("#wallet-mobile"));
      await p.tap("#wallet-close");
    }
    await p.goto(site + "?connect=bnb");
    await p.waitForSelector("#wallet-dialog[open]");
    assert.equal(await p.getAttribute("[data-chain=bnb]", "aria-pressed"), "true");
    assert.equal(p.url(), site);
  });
}

function registerSolana({ name, address, rejected = false }) {
  const state = window[name + "State"] = { prompts: 0 };
  const chains = ["solana:devnet"];
  const account = { address, chains, features: ["solana:signTransaction"] };
  const wallet = state.wallet = { name, chains, accounts: [], features: {
    "standard:connect": { connect: async () => {
      state.prompts++;
      if (rejected) throw { code: 4001 };
      wallet.accounts = [account];
      return { accounts: wallet.accounts };
    } },
    "standard:events": { on: (_, handler) => { state.listener = handler; return () => { state.listener = null; }; } },
    "solana:signTransaction": { supportedTransactionVersions: ["legacy"], signTransaction() { throw Error("Unexpected signature"); } },
  } };
  window.dispatchEvent(new CustomEvent("wallet-standard:register-wallet", {
    detail: ({ register }) => { state.remove = register(wallet); },
  }));
}

for (const [name, agent, width] of [["phantom", android, 320], ["solflare", ios, 390]]) {
  test(name + " mobile opens only the fixed Devnet URL and has a copy fallback", async t => {
    const p = await phone(t, agent, width);
    await p.addInitScript(() => Object.defineProperty(navigator, "clipboard", {
      value: { writeText: async () => { throw Error("Clipboard blocked"); } },
    }));
    await p.goto(site + "?recipient=private&amount=7#testnets");
    await p.tap("[data-chain=devnet]");
    await p.tap("#net-connect");
    await p.waitForSelector("#solana-mobile");
    assert(await p.isHidden("#metamask-open"));
    assert(await p.isVisible("#wc-open"));
    for (const [wallet, url] of Object.entries(appLinks)) assert.equal(await p.getAttribute("#" + wallet + "-open", "href"), url);
    await p.tap("#solana-copy");
    await p.waitForSelector("#solana-url");
    assert.equal(await p.inputValue("#solana-url"), solLanding);
    assert(await p.locator("#wallet-dialog").evaluate(d => d.scrollWidth <= d.clientWidth));
    const request = p.waitForRequest(appLinks[name]);
    await p.tap("#" + name + "-open");
    assert.equal((await (await request).allHeaders()).referer, undefined);
    await p.tap("#wallet-close");
    await p.tap("[data-chain=signet]");
    await p.tap("#net-connect");
    assert(await p.isHidden("#solana-mobile"));
  });
}

test("Solana in-app landing detects late wallets, respects selection and rechecks Devnet on resume", async t => {
  const p = await phone(t, ios + " Solflare");
  await offlineWallet(p);
  await p.goto(solLanding);
  await p.waitForSelector("#wallet-dialog");
  assert.equal(p.url(), site);
  assert.equal(await p.getAttribute("[data-chain=devnet]", "aria-pressed"), "true");
  assert(await p.isHidden("#solana-mobile"));
  await p.evaluate(registerSolana, { name: "Phantom", address: solAddress, rejected: true });
  await p.evaluate(registerSolana, { name: "Solflare", address: solAddress });
  await p.waitForSelector(".extension-option:nth-child(2)");
  assert.deepEqual(await p.evaluate(() => [PhantomState.prompts, SolflareState.prompts]), [0, 0]);
  await p.locator(".extension-option", { hasText: "Phantom" }).tap();
  await p.waitForSelector("#wallet-message");
  assert.match(await p.innerText("#wallet-message"), /declined/);
  await p.locator(".extension-option", { hasText: "Solflare" }).tap();
  await p.waitForSelector("#wallet-dialog", { state: "hidden" });
  assert.deepEqual(await p.evaluate(() => [PhantomState.prompts, SolflareState.prompts]), [1, 1]);
  assert.equal(await p.innerText("#local-session"), "Solflare · Devnet");
  assert.equal(await p.inputValue("#net-input"), solAddress);
  await p.tap("#net-send");
  assert(await p.isVisible("#sepolia-estimate"));
  await p.fill("#sepolia-amount", "0.123");
  await p.evaluate(() => {
    SolflareState.wallet.accounts = [];
    document.dispatchEvent(new Event("visibilitychange"));
  });
  assert.equal(await p.inputValue("#sepolia-amount"), "");
  assert(await p.isHidden("#sepolia-estimate"));
  assert.equal(await p.textContent("#net-connect"), "Connect wallet");
  assert.equal(await p.evaluate(() => SolflareState.listener), null);
});

test("a legacy Solflare connection shows read-only status and cannot request a signature", async t => {
  const p = await phone(t);
  await offlineWallet(p);
  await p.goto(site + "?connect=solana&extra=1");
  assert(await p.isHidden("#wallet-dialog"));
  await p.evaluate(address => {
    window.solflare = { connect: async () => true, publicKey: { toString: () => address }, on() {}, removeListener() {} };
  }, solAddress);
  await p.tap("[data-chain=devnet]");
  await p.tap("#net-connect");
  assert.match(await p.innerText(".extension-option"), /Read only/);
  await p.tap(".extension-option");
  await p.tap("#net-send");
  assert(await p.isHidden("#sepolia-estimate"));
  assert.match(await p.innerText("#sepolia-guide"), /read only/);
});

test("in-app landing waits for injection and explicit consent, then rechecks on resume", async t => {
  const p = await phone(t, android + " MetaMaskMobile");
  await offlineWallet(p);
  await p.goto(landing);
  await p.waitForSelector("#wallet-dialog");
  assert.equal(p.url(), site);
  assert(await p.isHidden("#wallet-mobile"));
  await p.evaluate(inject, { address, chain: "0x1" });
  await p.waitForSelector(".extension-option");
  assert.deepEqual(await p.evaluate(() => wallet.calls), []);
  await p.tap(".extension-option");
  await p.waitForSelector("#wallet-switch");
  assert.deepEqual(await p.evaluate(() => wallet.calls), ["eth_chainId"]);
  await p.tap("#wallet-switch");
  await p.waitForSelector("#wallet-dialog", { state: "hidden" });
  assert.equal(await p.inputValue("#net-input"), address);
  assert.deepEqual(await p.evaluate(() => wallet.calls), [
    "eth_chainId", "wallet_switchEthereumChain", "eth_chainId", "eth_chainId", "eth_requestAccounts", "eth_accounts", "eth_chainId",
  ]);
  await p.tap("#net-receive");
  await p.evaluate(() => {
    wallet.accounts = [];
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await p.waitForFunction(() => document.querySelector("#net-connect").textContent === "Connect wallet");
  assert.equal(await p.inputValue("#net-input"), "");
  assert.equal(await p.evaluate(() => wallet.calls.at(-1)), "eth_accounts");
  assert(!await p.locator("#receive-panel").evaluate((el, address) => el.textContent.includes(address), address));
});

test("late EIP-6963 replaces the link, supports retry and cancels a delayed preflight", async t => {
  const p = await phone(t);
  await p.goto(landing);
  await p.waitForSelector("#metamask-open");
  await p.evaluate(inject, { address, announce: true });
  await p.waitForSelector(".extension-option");
  assert(await p.isHidden("#wallet-mobile"));
  for (const [code, message] of [[4001, "declined"], [-32002, "already open"]]) {
    await p.evaluate(code => wallet.error = code, code);
    await p.tap(".extension-option");
    await p.waitForFunction(text => document.querySelector("#wallet-message").textContent.includes(text), message);
    assert.equal(await p.inputValue("#net-input"), "");
  }
  await p.evaluate(() => {
    wallet.calls = [];
    wallet.error = null;
    wallet.delay = new Promise(resolve => { wallet.resume = resolve; });
  });
  await p.tap(".extension-option");
  await p.waitForFunction(() => wallet.calls.length);
  await p.evaluate(() => {
    document.querySelector("#wallet-close").click();
    wallet.resume(wallet.chain);
  });
  assert.deepEqual(await p.evaluate(() => wallet.calls), ["eth_chainId"]);
  assert.equal(await p.inputValue("#net-input"), "");
});

test("a broken injected wallet cannot hide the link or block independent providers", async t => {
  const p = await phone(t);
  await offlineWallet(p);
  await p.addInitScript(() => Object.defineProperty(window, "ethereum", {
    get() { throw Error("Broken extension"); },
  }));
  await p.goto(landing);
  await p.waitForSelector("#metamask-open");
  await p.waitForSelector("#local-open");
  await p.evaluate(inject, { address, announce: true });
  await p.tap(".extension-option");
  await p.waitForSelector("#wallet-dialog", { state: "hidden" });
  assert.equal(await p.inputValue("#net-input"), address);
});

test("a suspended local wallet form clears credentials and enforces its deadline on return", async t => {
  const p = await phone(t);
  await p.goto(site);
  await p.tap("#net-connect");
  await p.tap("#local-open");
  await p.fill("#local-password", "test-only-input");
  await p.fill("#local-confirm", "test-only-input");
  await p.evaluate(() => {
    Object.defineProperty(document, "hidden", { value: true, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  assert.equal(await p.inputValue("#local-password"), "");
  assert.equal(await p.inputValue("#local-confirm"), "");
  await p.evaluate(() => {
    delete document.hidden;
    const future = Date.now() + 301000;
    Date.now = () => future;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  assert(await p.isHidden("#wallet-dialog"));
});

test("lookalike recipient and disproportionate gas require fresh acknowledgement after every edit", async t => {
  const p = await phone(t);
  await p.addInitScript(inject, { address });
  await p.goto(site);
  await p.tap("#net-send");
  await p.tap("#net-connect");
  await p.tap(".extension-option");
  await p.fill("#sepolia-to", "0x5555" + "4".repeat(32) + "5555");
  await p.fill("#sepolia-amount", "0.00000000000001");
  await p.tap("#sepolia-estimate");
  await p.waitForSelector("#risk-accept");
  assert.match(await p.innerText("#review-warnings"), /impersonation.*10%/s);
  assert(await p.isDisabled("#sepolia-approve"));
  await p.check("#risk-accept");
  assert(await p.isEnabled("#sepolia-approve"));
  await p.tap("#sepolia-edit");
  await p.tap("#sepolia-estimate");
  await p.waitForSelector("#risk-accept");
  assert(!await p.isChecked("#risk-accept"));
  assert(await p.isDisabled("#sepolia-approve"));
  assert(!await p.evaluate(() => wallet.calls.includes("eth_sendTransaction")));
});

test("desktop MetaMask goes straight to Receive and switches to Send without another request", async t => {
  const p = await phone(t, "desktop", 1280);
  await offlineWallet(p);
  await p.goto(site);
  await p.evaluate(inject, { address, announce: true });
  await p.click("#net-connect");
  await p.click(".extension-option");
  await p.click("#net-receive");
  await p.waitForSelector("#receive-qr");
  assert.equal(await p.innerText("#receive-address"), address);
  assert(await p.isHidden("#receive-empty"));
  assert(await p.isHidden("#connect-here"));
  assert(await p.isVisible("#net-send"));
  assert.equal(await p.getAttribute("#net-receive", "aria-current"), "page");
  await p.click("#net-send");
  assert.equal(await p.innerText("#sepolia-from"), address);
  assert.equal(await p.getAttribute("#net-send", "aria-current"), "page");
  await p.fill("#sepolia-amount", "0.123");
  await p.click("#net-receive");
  assert.equal(await p.inputValue("#sepolia-amount"), "");
  assert.equal(await p.innerText("#receive-address"), address);
  assert.equal(await p.evaluate(() => wallet.calls.filter(m => m === "eth_requestAccounts").length), 1);
  await p.evaluate(() => wallet.emit("accountsChanged", []));
  assert.equal(await p.textContent("#receive-address"), "");
  assert(await p.isHidden("#receive-qr"));
  assert.equal(await p.getAttribute("#receive-save", "href"), null);
  assert(await p.isVisible("#connect-here"));
});

test("only a Receive click can reuse a single authorized MetaMask extension and disconnect overrides it", async t => {
  const p = await phone(t, "desktop", 1240);
  await offlineWallet(p);
  await p.addInitScript(inject, { address });
  await p.goto(site);
  assert.deepEqual(await p.evaluate(() => wallet.calls), []);
  await p.click("#net-receive");
  await p.waitForSelector("#receive-qr");
  assert.equal(await p.innerText("#receive-address"), address);
  assert.deepEqual(await p.evaluate(() => wallet.calls), ["eth_chainId", "eth_accounts", "eth_accounts", "eth_chainId"]);
  await p.click("#net-connect");
  await p.click("#wallet-return");
  await p.click("#net-receive");
  assert(await p.isVisible("#connect-here"));
  assert.equal(await p.evaluate(() => wallet.calls.length), 4);
  await p.click("#wallet-return");
  await p.reload();
  await p.click("#net-receive");
  assert(await p.isVisible("#connect-here"));
  assert.deepEqual(await p.evaluate(() => wallet.calls), []);
});

test("Receive handles wrong networks, missing permissions, late replies and a restricted canvas", async t => {
  const p = await phone(t, android, 320);
  await p.addInitScript(inject, { address, chain: "0x1" });
  await p.goto(site);
  await p.tap("#net-receive");
  await p.waitForSelector("#connect-here");
  assert.deepEqual(await p.evaluate(() => wallet.calls), ["eth_chainId"]);
  await p.tap("#wallet-return");
  await p.evaluate(() => { wallet.chain = "0xaa36a7"; wallet.accounts = []; });
  await p.tap("#net-receive");
  await p.waitForSelector("#connect-here");
  assert(await p.isHidden("#receive-details"));
  await p.tap("#wallet-return");
  await p.evaluate(address => {
    wallet.accounts = [address];
    wallet.delay = new Promise(resolve => { wallet.resume = resolve; });
  }, address);
  await p.tap("#net-receive");
  await p.tap("#net-send");
  await p.evaluate(() => { wallet.resume(wallet.chain); HTMLCanvasElement.prototype.getContext = () => null; });
  assert(await p.isHidden("#sepolia-account"));
  await p.tap("#net-receive");
  await p.waitForSelector("#receive-copy");
  assert.equal(await p.innerText("#receive-address"), address);
  assert(await p.isHidden("#receive-save"));
  assert(await p.isHidden("#receive-empty"));
  assert.match(await p.innerText("#receive-qr-note"), /QR unavailable/);
  assert(!await p.evaluate(() => wallet.calls.includes("eth_requestAccounts")));
});

test("wallet navigation explains each task, keeps the signer on its network and clears drafts on Back", async t => {
  const p = await phone(t, android, 320);
  await offlineWallet(p);
  await p.addInitScript(inject, { address });
  const screen = async (heading, tab) => {
    await p.getByRole("heading", { name: heading, exact: true, level: 1 }).waitFor();
    assert.equal(await p.locator(".views [aria-current=page]").innerText(), tab);
    assert.equal(await p.title(), "Kodofi · " + heading);
    assert.ok((await p.innerText("main:visible .page-intro")).trim());
    assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  };
  await p.goto(site + "#receive");
  await screen("Receive crypto", "Wallet");
  assert.deepEqual(await p.evaluate(() => wallet.calls), []);
  await p.tap("[data-chain=devnet]");
  await p.tap("#wallet-return");
  await p.tap("#net-send");
  await screen("Send crypto", "Wallet");
  assert.match(await p.innerText("#wallet-intro"), /Solana Devnet/);
  await p.tap('.views a[href="#wallet"]');
  await screen("Wallet overview", "Wallet");
  assert.equal(await p.getAttribute("[data-chain=devnet]", "aria-pressed"), "true");
  await p.tap("[data-chain=sepolia]");
  await p.tap("#net-connect");
  await p.tap(".extension-option");
  await p.waitForSelector("#net-connect.connected");
  await p.tap("#net-send");
  await p.fill("#sepolia-to", "0x" + "6".repeat(40));
  await p.fill("#sepolia-amount", "0.1");
  await p.tap("#wallet-return");
  await p.tap("#net-receive");
  await p.waitForSelector("#receive-qr");
  await p.goBack();
  await screen("Wallet overview", "Wallet");
  await p.goBack();
  await screen("Send crypto", "Wallet");
  assert.equal(await p.inputValue("#sepolia-to"), "");
  assert.equal(await p.inputValue("#sepolia-amount"), "");
  assert.equal(await p.inputValue("#net-input"), address);
  await p.goForward();
  await screen("Wallet overview", "Wallet");
  await p.tap("#lookup-link");
  await screen("Transaction lookup", "Wallet");
  await p.tap("#wallet-return");
  await screen("Wallet overview", "Wallet");
  assert.equal(await p.innerText("#net-connect"), "Disconnect");
  assert.equal(await p.inputValue("#net-input"), address);
  await p.tap("#token-link");
  await screen("Token balances", "Wallet");
  await p.tap("#tokens .back-link");
  await p.tap("#net-receive");
  assert.equal(await p.textContent("#receive-address"), address);
  assert.deepEqual(await p.evaluate(() => wallet.calls.filter(m => /requestAccounts|sendTransaction|sign/i.test(m))),
    ["eth_requestAccounts"]);
});

test("Swap automatically quotes the latest amount in either direction and cancels stale or invalid drafts", async t => {
  const p = await phone(t, android, 320);
  const quotes = [];
  const held = [];
  const pending = Promise.withResolvers();
  await p.route("https://ethereum-sepolia.publicnode.com/**", r => {
    const { method, params } = r.request().postDataJSON();
    let result = { eth_chainId: "0xaa36a7", eth_blockNumber: "0x23" }[method];
    const reply = () => r.fulfill({ headers: { "access-control-allow-origin": "*" }, json: { id: 1, jsonrpc: "2.0", result } });
    if (method === "eth_call" && params[0].data.startsWith("0x1698ee82")) {
      result = "0x" + "0".repeat(24) + "a".repeat(40);
    } else if (method === "eth_call" && params[0].data === "0x3850c7bd") {
      result = "0x" + [5450n << 96n, 0, 0, 0, 0, 0, 1].map(n => n.toString(16).padStart(64, "0")).join("");
    } else if (method === "eth_call") {
      const amount = BigInt("0x" + params[0].data.slice(138, 202));
      quotes.push(amount);
      const out = amount === 10n ** 16n ? 331216574n : amount === 1000000n ? 44112233445566n : 123n;
      result = "0x" + [out, 1, 2, 3].map(v => v.toString(16).padStart(64, "0")).join("");
      if (amount === 10n ** 15n) {
        held.push(reply);
        if (held.length === 4) pending.resolve();
        return;
      }
    }
    return reply();
  });
  await p.goto(site + "#swap");
  await p.fill("#swap-amount", "0.001");
  await Promise.race([pending.promise, new Promise(resolve => setTimeout(resolve, 5000).unref())]);
  assert.equal(held.length, 4);
  await p.fill("#swap-amount", ".0");
  await p.fill("#swap-amount", ".01");
  await p.waitForSelector("#swap-form #swap-proceed");
  await Promise.all(held.map(reply => reply()));
  await p.waitForSelector("#swap-difference.warning");
  assert.equal(await p.innerText("#swap-out-amount"), "331.216574");
  assert.equal(await p.innerText("#swap-reference"), "≈ 21.0021 USDC");
  assert.match(await p.innerText("#swap-difference"), /above the market/);
  assert.match(await p.innerText("#swap-impact"), /%$/);
  assert.equal(await p.innerText("#swap-out"), "USDC");
  assert.equal(await p.evaluate(() => document.activeElement.id), "swap-amount");
  assert.equal(await p.evaluate(() => scrollY), 0);
  assert.deepEqual([...new Set(quotes)], [10n ** 15n, 10n ** 16n]);
  await p.tap("#swap-reverse");
  assert(await p.isHidden("#swap-proceed"));
  assert.equal(await p.innerText("#swap-out-amount"), "—");
  await p.fill("#swap-amount", "1");
  await p.waitForSelector("#swap-proceed");
  await p.waitForSelector("#swap-difference.warning");
  assert.equal(await p.innerText("#swap-out-amount"), "0.000044112233445566");
  assert.match(await p.innerText("#swap-reference"), /0\.00047614 ETH/);
  assert.match(await p.innerText("#swap-difference"), /below the market/);
  assert.equal(await p.innerText("#swap-out"), "ETH");
  assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await p.fill("#swap-amount", "1.0000001");
  await p.waitForSelector("#swap-hint.warning");
  assert.match(await p.innerText("#swap-hint"), /decimal/);
  assert.equal(await p.innerText("#swap-out-amount"), "—");
  assert.equal(quotes.length, 12);
  assert(await p.isHidden("#swap-comparison"));
  await p.fill("#swap-amount", "5");
  await p.fill("#swap-amount", "");
  assert(await p.isHidden("#swap-proceed"));
  assert(await p.isDisabled("#swap-quote"));
});

test("desktop MetaMask review keeps the automatic estimate after a fee error and retries without signing", async t => {
  const p = await phone(t, "desktop", 1134);
  await p.clock.install();
  await p.addInitScript(inject, { address });
  let fail = true;
  const words = (...values) => "0x" + values.map(n => n.toString(16).padStart(64, "0")).join("");
  const reads = [];
  await p.route("https://ethereum-sepolia.publicnode.com/**", r => {
    const { method, params } = r.request().postDataJSON();
    reads.push(method);
    if (fail && method === "eth_estimateGas") return r.abort();
    const result = { eth_chainId: "0xaa36a7", eth_getBalance: "0xb1a2bc2ec50000", eth_blockNumber: "0x23",
      eth_estimateGas: "0x186a0", eth_feeHistory: { baseFeePerGas: ["0x1", "0x2"] }, eth_maxPriorityFeePerGas: "0x1",
      eth_call: params[0]?.gas ? words(32, 2, 64, 128, 32, 330000000, 0) : words(330000000, 100, 10, 200000) }[method];
    return r.fulfill({ headers: { "access-control-allow-origin": "*" }, json: { id: 1, jsonrpc: "2.0", result } });
  });
  await p.goto(site + "#swap");
  await p.click("#net-connect");
  await p.click(".extension-option");
  await p.waitForSelector("#swap-owner");
  await p.fill("#swap-amount", "0.01");
  await p.waitForSelector("#swap-proceed");
  assert.equal(await p.innerText("#swap-out-amount"), "330");
  await p.waitForSelector("#swap-difference.warning");
  assert.deepEqual(reads, ["eth_chainId", "eth_blockNumber", ...Array(4).fill("eth_call"), "eth_chainId", "eth_call"]);
  await p.click("#swap-proceed");
  await p.waitForSelector("#swap-hint.warning");
  assert.match(await p.innerText("#swap-hint"), /network fee/);
  assert.equal(await p.innerText("#swap-out-amount"), "330");
  assert.equal(await p.innerText("#swap-proceed"), "Retry review");
  assert(await p.isHidden("#swap-verify"));
  fail = false;
  await p.click("#swap-proceed");
  await p.waitForSelector("#swap-accept");
  assert.equal(await p.innerText("#swap-proceed"), "Continue to wallet");
  assert(await p.isDisabled("#swap-proceed"));
  assert.equal(await p.innerText("#swap-out-amount"), "330");
  assert.match(await p.innerText("#swap-status"), /Simulation passed/);
  assert.deepEqual(await p.evaluate(() => wallet.calls.filter(m => !["eth_requestAccounts", "eth_accounts", "eth_chainId"].includes(m))), []);
  await p.check("#swap-accept");
  assert(await p.isDisabled("#swap-proceed"));
  assert.match(await p.innerText("#swap-risk-text"), /above the market.*impact unavailable.*no cash value/);
  await p.check("#swap-risk-accept");
  assert(await p.isEnabled("#swap-proceed"));
  await p.click("#swap-quote");
  assert(!await p.isChecked("#swap-risk-accept"));
  await p.waitForSelector("#swap-form #swap-proceed");
  assert(await p.isHidden("#swap-verify"));
  assert(!await p.isChecked("#swap-accept"));
  assert.equal(await p.innerText("#swap-proceed"), "Review swap");
  await p.clock.fastForward(61_000);
  assert(await p.isHidden("#swap-proceed"));
  assert.match(await p.innerText("#swap-hint"), /expired/);
  assert.equal(await p.innerText("#swap-out-amount"), "—");
  assert.equal(await p.inputValue("#swap-amount"), "0.01");
  assert(await p.isEnabled("#swap-quote"));
});

test("Swap previews quotes before connecting, clears edited reviews and waits for a verified receipt", async t => {
  const p = await phone(t, android, 320);
  await offlineWallet(p);
  const id = "0x" + "d".repeat(64);
  const blockHash = "0x" + "b".repeat(64);
  const words = (...values) => "0x" + values.map(n => n.toString(16).padStart(64, "0")).join("");
  await p.addInitScript(inject, { address });
  let tx;
  await p.route("https://eth-sepolia.blockscout.com/api/v2/**", r => {
    const json = r.request().url().endsWith("/blocks/0")
      ? { hash: "0x25a5cc106eea7138acab33231d7160d69cb777ee0c2c553fcddf5138993e6dd9" }
      : { items: [{ hash: id, block_number: 37, from: { hash: address }, to: { hash: tx.to },
        status: "ok", timestamp: "2026-08-14T10:00:00Z", value: BigInt(tx.value).toString(), raw_input: tx.data }] };
    return r.fulfill({ headers: { "access-control-allow-origin": "*" }, json });
  });
  await p.route("https://ethereum-sepolia.publicnode.com/**", r => {
    const { method, params } = r.request().postDataJSON();
    const shared = { from: address, to: tx?.to, blockHash, blockNumber: "0x25" };
    const result = { eth_chainId: "0xaa36a7", eth_getBalance: "0xb1a2bc2ec50000", eth_blockNumber: "0x27",
      eth_estimateGas: "0x186a0", eth_feeHistory: { baseFeePerGas: ["0x1", "0x2"] }, eth_maxPriorityFeePerGas: "0x1",
      eth_call: params[0]?.to === usdc.sepolia ? words(6200123) :
        params[0]?.gas ? words(32, 2, 64, 128, 32, 1200000, 0) : words(1200000, 100, 10, 200000),
      eth_getTransactionReceipt: { ...shared, transactionHash: id, status: "0x1", gasUsed: "0x5208", effectiveGasPrice: "0xa",
        logs: [{ address: usdc.sepolia, removed: false, transactionHash: id, blockHash, data: words(1200123),
          topics: ["0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef", words(42), words(BigInt(address))] }] },
      eth_getTransactionByHash: { ...shared, hash: id, input: tx?.data, value: tx?.value, chainId: "0xaa36a7" } }[method];
    assert.ok(result);
    return r.fulfill({ headers: { "access-control-allow-origin": "*" }, json: { id: 1, jsonrpc: "2.0", result } });
  });
  await p.goto(site);
  await p.tap('.views a[href="#swap"]');
  assert.equal(await p.innerText("#wallet-heading"), "Swap tokens");
  assert.equal(await p.innerText(".views [aria-current=page]"), "Swap");
  assert(await p.isHidden(".networks"));
  await p.tap("#swap-example");
  await p.waitForSelector("#swap-proceed");
  assert.equal(await p.innerText("#swap-out-amount"), "1.2");
  assert.deepEqual(await p.evaluate(() => wallet.calls), []);
  await p.tap("#swap-reverse");
  assert.equal(await p.inputValue("#swap-amount"), "");
  assert.equal(await p.innerText("#swap-in"), "USDC");
  await p.tap("#swap-reverse");
  await p.tap("#swap-example");
  await p.tap("#swap-proceed");
  await p.tap(".extension-option");
  await p.waitForSelector("#swap-owner");
  await p.evaluate(() => {
    const original = ethereum.request;
    ethereum.request = async request => {
      if (request.method === "eth_sendTransaction") window.tx = request.params[0];
      return original(request);
    };
  });
  await p.tap("#swap-proceed");
  await p.waitForSelector("#swap-accept");
  assert(await p.isDisabled("#swap-proceed"));
  assert.match(await p.innerText("#swap-facts"), /Minimum received.*1.194 USDC.*Maximum fee/s);
  await p.check("#swap-accept");
  await p.fill("#swap-amount", "0.01");
  assert(await p.isHidden("#swap-proceed"));
  assert(!await p.isChecked("#swap-accept"));
  await p.tap("#swap-proceed");
  await p.check("#swap-accept");
  await p.check("#swap-risk-accept");
  assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await p.tap("#swap-proceed");
  await p.waitForFunction(() => wallet.sent !== undefined);
  tx = await p.evaluate(() => window.tx);
  assert.equal(tx.chainId, "0xaa36a7");
  assert.ok(tx.data.startsWith("0x5ae401dc"));
  await p.evaluate(hash => wallet.sent(hash), id);
  await p.waitForFunction(() => document.querySelector("#swap-title").textContent === "Swap confirmed");
  assert.match(await p.innerText("#swap-status"), /received 1\.200123 USDC/);
  assert.ok((await p.getAttribute("#swap-explorer", "href")).endsWith(id));
  assert.equal(await p.evaluate(() => wallet.calls.filter(m => m === "eth_sendTransaction").length), 1);
  await p.tap("#swap-wallet");
  assert.equal(await p.inputValue("#net-input"), address);
  await p.waitForSelector("#token-check:enabled");
  assert.equal(await p.innerText("#token-value"), "6.200123 USDC");
  await p.waitForSelector(".swap-credit");
  assert.equal(await p.innerText(".swap-credit"), "+1.200123 USDC");
  assert.match(await p.innerText(".feed-amount"), /−0\.01 ETH/);
  await p.fill("#feed-search", "swap usdc");
  await p.tap("#feed-entries button");
  await p.waitForSelector("#net-facts");
  assert.match(await p.innerText("#net-facts"), /Received by sender.*1\.200123 USDC/s);
  assert(await p.isHidden("#token-panel"));
  await p.tap('.views a[href="#swap"]');
  assert(await p.isHidden("#swap-wallet"));
  assert.equal(await p.inputValue("#swap-amount"), "");
  assert(await p.isHidden("#swap-proceed"));
});

test("USDC approval offers a fresh review, then a separate swap credits ETH in Wallet and Activity", async t => {
  const p = await phone(t, android, 320);
  await offlineWallet(p);
  await p.addInitScript(inject, { address });
  const words = (...values) => "0x" + values.map(n => BigInt(n).toString(16).padStart(64, "0")).join("");
  const transfer = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
  const approval = "0x8c5be1e5ebec7d5bd14f71427d1e84f3dd0314c0f7b2291e5b200ac8c7c3b925";
  const blockHash = words(99);
  const completed = new Map();
  const sent = () => p.evaluate(() => wallet.calls.filter(m => m === "eth_sendTransaction").length);
  const confirmInWallet = async (hash, target) => {
    await p.check("#swap-accept");
    assert(await p.isDisabled("#swap-proceed"));
    await p.check("#swap-risk-accept");
    await p.tap("#swap-proceed");
    await p.waitForFunction(() => !!wallet.sent);
    const tx = await p.evaluate(() => window.tx);
    assert.equal(tx.to, target);
    completed.set(hash, tx);
    await p.evaluate(id => { wallet.sent(id); delete wallet.sent; }, hash);
  };
  await p.route("https://eth-sepolia.blockscout.com/api/v2/**", r => {
    const json = r.request().url().endsWith("/blocks/0")
      ? { hash: "0x25a5cc106eea7138acab33231d7160d69cb777ee0c2c553fcddf5138993e6dd9" }
      : { items: Array.from(completed, ([hash, tx]) => ({ hash, block_number: 37, from: { hash: address },
        to: { hash: tx.to }, status: "ok", timestamp: "2026-08-14T10:00:00Z", value: "0", raw_input: tx.data })) };
    return r.fulfill({ headers: { "access-control-allow-origin": "*" }, json });
  });
  await p.route("https://ethereum-sepolia.publicnode.com/**", r => {
    const { method, params } = r.request().postDataJSON();
    const [arg] = params;
    const tx = completed.get(arg);
    const shared = { from: address, to: tx?.to, blockHash, blockNumber: "0x25" };
    const log = { blockHash, removed: false, transactionHash: arg, address: usdc.sepolia, data: words(100000000) };
    const logs = tx?.to === usdc.sepolia ? [{ ...log, topics: [approval, words(address), words(router)] }] :
      [{ ...log, topics: [transfer, words(address), words(123)] },
        { ...log, address: "0xfffffffffffffffffffffffffffffffffffffffe", data: words(3010000000000000n),
          topics: [transfer, words(router), words(address)] }];
    const quote = completed.size ? 3000000000000000n : 2900000000000000n;
    const tokenCall = arg?.data?.startsWith("0xdd62ed3e") ? words(completed.size === 1 ? 100000000 : 0) :
      arg?.gas ? words(1) : words(completed.size === 2 ? 230000000 : 330000000);
    const result = { eth_chainId: "0xaa36a7", eth_blockNumber: "0x27",
      eth_getBalance: completed.size === 2 ? "0x" + (43009999999580000n).toString(16) : "0x8e1bc9bf040000",
      eth_estimateGas: "0x186a0", eth_feeHistory: { baseFeePerGas: ["0x1", "0x2"] }, eth_maxPriorityFeePerGas: "0x1",
      eth_call: arg?.to === usdc.sepolia ? tokenCall : arg?.gas ? words(32, 2, 64, 128, 32, quote, 0) : words(quote, 100, 10, 200000),
      eth_getTransactionReceipt: { ...shared, transactionHash: arg, status: "0x1", gasUsed: "0x5208", effectiveGasPrice: "0xa", logs },
      eth_getTransactionByHash: { ...shared, hash: arg, input: tx?.data, value: tx?.value, chainId: "0xaa36a7" } }[method];
    assert.ok(result);
    return r.fulfill({ headers: { "access-control-allow-origin": "*" }, json: { id: 1, jsonrpc: "2.0", result } });
  });
  await p.goto(site + "#swap");
  await p.tap("#net-connect");
  await p.tap(".extension-option");
  await p.waitForSelector("#swap-owner");
  await p.evaluate(() => {
    const original = ethereum.request;
    ethereum.request = async request => {
      if (request.method === "eth_sendTransaction") window.tx = request.params[0];
      return original(request);
    };
  });
  await p.tap("#swap-reverse");
  await p.fill("#swap-amount", "100");
  await p.tap("#swap-proceed");
  await p.waitForSelector("#swap-accept");
  assert.equal(await p.innerText("#swap-out-amount"), "0.0029");
  assert.equal(await p.innerText("#swap-proceed"), "Approve 100 USDC");
  assert.match(await p.innerText("#swap-status"), /separate swap/);
  await confirmInWallet(words(81), usdc.sepolia);
  await p.waitForSelector("#swap-panel #swap-proceed:enabled");
  assert.equal(await p.innerText("#swap-title"), "100 USDC approved");
  assert.match(await p.innerText("#swap-status"), /No USDC was exchanged/);
  assert.equal(await p.innerText("#swap-proceed"), "Review swap");
  assert.equal(await sent(), 1);
  await p.tap("#swap-proceed");
  await p.waitForSelector("#swap-accept");
  assert.equal(await p.innerText("#swap-heading"), "Review swap");
  assert.equal(await p.innerText("#swap-out-amount"), "0.003");
  assert.match(await p.innerText("#swap-status"), /existing USDC approval covers/);
  assert(!await p.isChecked("#swap-accept"));
  assert(await p.isDisabled("#swap-proceed"));
  assert.equal(await sent(), 1);
  await confirmInWallet(words(82), router);
  await p.waitForSelector("#swap-wallet");
  assert.match(await p.innerText("#swap-status"), /100 USDC.*0\.00301 ETH before gas/);
  assert.equal(await sent(), 2);
  await p.tap("#swap-wallet");
  await p.waitForSelector(".swap-credit");
  assert.match(await p.innerText("#net-value"), /0\.04301 ETH/);
  assert.equal(await p.innerText("#token-value"), "230 USDC");
  assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await p.fill("#feed-search", "approval usdc");
  assert.match(await p.innerText(".feed-amount"), /^100 USDC\s+Permission only/);
  await p.tap("#feed-entries button");
  await p.waitForSelector("#net-facts");
  assert.match(await p.innerText("#net-facts"), /100 USDC.*Permission only.*No USDC was exchanged/s);
  await p.tap("#wallet-return");
  await p.fill("#feed-search", "swap usdc");
  await p.waitForSelector(".swap-credit");
  assert.match(await p.innerText(".feed-amount"), /−100 USDC.*\+0\.00301 ETH/s);
  await p.tap("#feed-entries button");
  await p.waitForSelector("#net-facts");
  assert.match(await p.innerText("#net-facts"), /100 USDC.*ETH received before gas.*0\.00301 ETH.*Actual fee/s);
});

test("MetaMask and Phantom stay connected independently and only restore their own addresses", async t => {
  const p = await phone(t, "desktop", 1134);
  await offlineWallet(p);
  await p.addInitScript(inject, { address });
  await p.goto(site);
  await p.click("#net-connect");
  await p.click(".extension-option");
  await p.waitForSelector("#net-connect.connected");
  await p.click("#net-send");
  await p.fill("#sepolia-amount", "0.012");
  await p.click("[data-chain=devnet]");
  assert.equal(await p.inputValue("#sepolia-amount"), "");
  assert.equal(await p.inputValue("#net-input"), "");
  assert.equal(await p.innerText("#net-connect"), "Connect SOL");
  assert.match(await p.innerText("#other-networks"), /Still connected.*Ethereum/);
  assert(!await p.isVisible("#sepolia-estimate"));
  await p.click("#net-connect");
  await p.evaluate(registerSolana, { name: "Phantom", address: solAddress });
  await p.click(".extension-option");
  await p.waitForSelector("#net-connect.connected");
  await p.click("#wallet-return");
  assert.equal(await p.inputValue("#net-input"), solAddress);
  await p.click("[data-chain=sepolia]");
  await p.waitForSelector("#net-connect.connected");
  assert.equal(await p.inputValue("#net-input"), address);
  assert.match(await p.innerText("#other-networks"), /Also connected.*Solana/);
  await p.click("#net-receive");
  assert.equal(await p.innerText("#receive-address"), address);
  await p.click("#wallet-return");
  await p.click("[data-chain=devnet]");
  assert.equal(await p.inputValue("#net-input"), solAddress);
  await p.evaluate(() => wallet.emit("accountsChanged", []));
  assert(await p.isHidden("#other-networks"));
  assert.equal(await p.inputValue("#net-input"), solAddress);
  await p.click("[data-chain=sepolia]");
  assert.equal(await p.inputValue("#net-input"), "");
  assert(!await p.isVisible("#net-connect.connected"));
  assert.deepEqual(await p.evaluate(() => [wallet.calls.filter(m => m === "eth_requestAccounts").length,
    PhantomState.prompts, wallet.calls.includes("wallet_switchEthereumChain"), wallet.calls.includes("eth_sendTransaction")]),
    [1, 1, false, false]);
});

test("Wallet totals only connected accounts, merges USDC by value and isolates a public lookup", async t => {
  const p = await phone(t, android, 320);
  await offlineWallet(p);
  await p.addInitScript(inject, { address });
  const reply = (route, result) => route.fulfill({ headers: { "access-control-allow-origin": "*" },
    json: { jsonrpc: "2.0", id: 1, result } });
  await p.route("https://ethereum-sepolia.publicnode.com/**", r => {
    const { method } = r.request().postDataJSON();
    return reply(r, { eth_chainId: "0xaa36a7", eth_getBalance: "0xde0b6b3a7640000",
      eth_call: "0x" + (25000000).toString(16).padStart(64, "0") }[method]);
  });
  const ata = await tokenAddress(solAddress);
  await p.route("https://api.devnet.solana.com/**", r => {
    const { method, params } = r.request().postDataJSON();
    const info = { mint: usdc.devnet, owner: solAddress, state: "initialized", tokenAmount: { amount: "75000000", decimals: 6 } };
    return reply(r, { getGenesisHash: devnetGenesis, getSignaturesForAddress: [],
      getBalance: { context: { slot: 2 }, value: 1000000000 },
      getAccountInfo: { value: params[0] === ata ? { owner: TOKEN_PROGRAM_ADDRESS, data: { parsed: { info } } } : null } }[method]);
  });
  const total = async text => p.waitForFunction(expected => document.querySelector("#assets-total").textContent === expected, text);
  await p.goto(site);
  assert(await p.isHidden("#wallet-summary"));
  await p.tap("#net-connect");
  await p.tap(".extension-option");
  await total("$2,125.00");
  await p.tap("[data-chain=devnet]");
  await total("$2,125.00");
  await p.tap("#net-example");
  await total("$125.00");
  assert.match(await p.innerText("#assets-scope"), /Example address.*Solana/);
  await p.tap("#net-connect");
  await p.evaluate(registerSolana, { name: "Phantom", address: solAddress });
  await p.tap(".extension-option");
  await total("$2,324.99");
  assert.equal(await p.innerText("#token-value"), "75 USDC");
  assert.deepEqual(await p.locator(".allocation-item .flex").allTextContents(), ["ETH", "SOL", "USDC"]);
  assert.deepEqual(await p.locator(".allocation-units").allTextContents(), ["1", "1", "100"]);
  assert.equal(await p.locator(".allocation-share").evaluateAll(nodes =>
    nodes.reduce((sum, node) => sum + Math.round(parseFloat(node.innerText) * 10), 0)), 1000);
  assert(await p.evaluate(() => document.body.scrollWidth <= innerWidth));
  await p.tap("[data-chain=sepolia]");
  await total("$2,324.99");
  assert.equal(await p.innerText("#token-value"), "25 USDC");
  await p.evaluate(() => PhantomState.listener({ accounts: [] }));
  await total("$2,125.00");
  assert.doesNotMatch(await p.innerText("#assets-scope"), /Solana/);
  await p.tap("#net-connect");
  assert(await p.isHidden("#wallet-summary"));
  assert.equal(await p.textContent("#assets-total"), "");
});

test("a late Ethereum check cannot replace Solana and silent chain changes invalidate saved accounts", async t => {
  const p = await phone(t);
  await offlineWallet(p);
  await p.addInitScript(inject, { address });
  await p.goto(site);
  await p.tap("#net-connect");
  await p.tap(".extension-option");
  await p.waitForSelector("#net-connect.connected");
  await p.tap("[data-chain=devnet]");
  await p.evaluate(() => { wallet.delay = new Promise(resolve => { wallet.finish = resolve; }); });
  await p.tap("[data-chain=sepolia]");
  await p.waitForSelector("#net-connect:disabled");
  assert.equal(await p.inputValue("#net-input"), "");
  await p.tap("[data-chain=devnet]");
  await p.evaluate(() => { wallet.finish(wallet.chain); wallet.delay = undefined; wallet.chain = "0x1"; });
  assert.equal(await p.inputValue("#net-input"), "");
  assert.equal(await p.innerText("#net-connect"), "Connect SOL");
  await p.tap("[data-chain=sepolia]");
  await p.waitForSelector("#net-connect:enabled");
  assert(await p.isHidden("[data-chain=sepolia] .network-session"));
  assert.equal(await p.inputValue("#net-input"), "");
  assert.equal(await p.innerText("#net-connect"), "Connect wallet");
});

test("BNB wallet uses chain 97 for balance, receive and native transfer review", async t => {
  const p = await phone(t, android, 320);
  await offlineWallet(p);
  await p.addInitScript(inject, { address, chain: "0x61" });
  await p.goto(site);
  await p.tap("[data-chain=bnb]");
  await p.tap("#net-connect");
  await p.tap(".extension-option");
  await p.waitForSelector("#net-connect.connected");
  await p.tap("#net-receive");
  await p.waitForSelector("#receive-qr");
  assert.equal(await p.innerText("#receive-address"), address);
  assert.match(await p.innerText("#receive-warning"), /BNB Smart Chain Testnet/);
  await p.tap("#wallet-return");
  await p.tap("#net-send");
  assert(await p.isHidden("#send-asset-wrap"));
  await p.fill("#sepolia-to", "0x" + "6".repeat(40));
  await p.fill("#sepolia-amount", "0.01");
  await p.tap("#sepolia-estimate");
  await p.waitForSelector("#sepolia-approve");
  assert.match(await p.innerText("#sepolia-facts"), /BNB/);
  assert.doesNotMatch(await p.innerText("#sepolia-facts"), /ETH/);
  await p.tap("[data-chain=sepolia]");
  assert.equal(await p.innerText("#net-connect"), "Connect ETH");
  assert(await p.isVisible("[data-chain=bnb] .network-session"));
  assert(await p.isHidden("#sepolia-approve"));
  assert(!await p.evaluate(() => wallet.calls.includes("eth_sendTransaction")));
});

test("pasting a public address requires a tap and never submits a lookup", async t => {
  const p = await phone(t, ios);
  await p.addInitScript(address => {
    const clip = window.clip = { reads: 0, mode: "ok" };
    Object.defineProperty(navigator, "clipboard", { value: {
      async readText() {
        clip.reads++;
        if (clip.mode === "invalid") return "unrelated text";
        if (clip.mode === "blocked") throw Error();
        if (clip.mode === "pending") return new Promise(resolve => { clip.done = resolve; });
        return " " + address + " ";
      },
    } });
  }, address);
  await p.goto(site);
  assert.equal(await p.evaluate(() => clip.reads), 0);
  await p.tap("#net-paste");
  assert.equal(await p.inputValue("#net-input"), address);
  assert.equal(await p.evaluate(() => clip.reads), 1);
  for (const mode of ["invalid", "blocked"]) {
    await p.evaluate(mode => { clip.mode = mode; }, mode);
    await p.tap("#net-paste");
    assert.match(await p.innerText("#net-notice"), mode === "invalid" ? /doesn’t match/ : /unavailable/);
    assert.equal(await p.inputValue("#net-input"), address);
  }
  await p.evaluate(() => { clip.mode = "pending"; });
  await p.tap("#net-paste");
  await p.tap("[data-chain=bnb]");
  await p.evaluate(address => clip.done(address), address);
  assert.equal(await p.inputValue("#net-input"), "");
  await p.tap("#lookup-link");
  await p.waitForURL("**/#transaction");
  await p.waitForSelector("#wallet-return");
  assert(await p.isHidden("#net-paste"));
  assert(await p.isHidden("#net-connect"));
});

test("wallet actions stay reachable as the dashboard switches between one and two columns", async t => {
  const p = await phone(t, android, 320);
  await p.goto(site);
  for (const width of [320, 390, 790, 791, 840, 841, 1024, 1440]) {
    await p.setViewportSize({ width, height: 790 });
    assert(await p.evaluate(() => {
      const header = document.querySelector(".mast");
      return document.documentElement.scrollWidth <= innerWidth && header.scrollWidth <= header.clientWidth;
    }), "Overflow at " + width);
    assert(await p.isVisible("#net-connect"));
    const balance = await p.locator("#net-lookup").boundingBox();
    const field = await p.locator("#net-input").boundingBox();
    if (width <= 790) assert(balance.y + balance.height <= field.y);
    else assert(balance.x + balance.width <= field.x);
  }
  await p.tap("#net-receive");
  await p.tap("#connect-here");
  await p.waitForSelector("#wallet-dialog[open]");
  await p.tap("#wallet-close");
});

test("manual checks use the entered public address once and never fill a receive address", async t => {
  const p = await phone(t, android, 320);
  await p.clock.install();
  let reads = 0;
  const headers = { "access-control-allow-origin": "*" };
  await p.route("https://ethereum-sepolia.publicnode.com/**", r => {
    const { method } = r.request().postDataJSON();
    const result = method === "eth_chainId" ? "0xaa36a7" : method === "eth_call" ? "0x" + "0".repeat(64)
      : "0x" + (BigInt(++reads) * 10n ** 18n).toString(16);
    return r.fulfill({ headers, json: { jsonrpc: "2.0", id: 1, result } });
  });
  await p.route("https://eth-sepolia.blockscout.com/**", r => r.abort());
  await p.goto(site);
  assert(await p.isHidden("#accounts-content"));
  await p.tap("#net-example");
  await p.waitForSelector("#net-submit:enabled");
  assert.equal(await p.innerText("#net-source"), "Example address");
  assert.match(await p.innerText("#activity-owner"), /Example address/);
  await p.fill("#net-input", address);
  assert(await p.isHidden("#accounts-content"));
  await p.tap("#net-submit");
  await p.waitForSelector("#net-submit:enabled");
  assert.equal(await p.innerText("#net-source"), "Watch only");
  assert.equal(await p.innerText("#net-value"), "2 ETH");
  await p.waitForSelector("#token-check:enabled");
  assert.equal(await p.innerText("#token-value"), "0 USDC");
  await p.clock.fastForward(61_000);
  assert.equal(reads, 2);
  await p.tap("#net-receive");
  assert(await p.isHidden("#receive-details"));
  assert.equal(await p.textContent("#receive-address"), "");
});

test("a late account lookup cannot replace another connected wallet's data", async t => {
  const p = await phone(t);
  await p.addInitScript(inject, { address });
  const second = "0x" + "7".repeat(40);
  const headers = { "access-control-allow-origin": "*" };
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  let pending = 0;
  await p.route("https://ethereum-sepolia.publicnode.com/**", async r => {
    const { method, params } = r.request().postDataJSON();
    const firstToken = params[0]?.data?.endsWith(address.slice(2));
    if (params[0] === address || firstToken) { pending++; await gate; }
    const result = method === "eth_chainId" ? "0xaa36a7" : method === "eth_call" ? "0x" + (firstToken ? "1" : "2").padStart(64, "0")
      : params[0] === second ? "0x0" : "0xde0b6b3a7640000";
    return r.fulfill({ headers, json: { jsonrpc: "2.0", id: 1, result } });
  });
  await p.route("https://eth-sepolia.blockscout.com/api/v2/**", async r => {
    if (r.request().url().endsWith("/blocks/0")) return r.fulfill({ headers, json: {
      hash: "0x25a5cc106eea7138acab33231d7160d69cb777ee0c2c553fcddf5138993e6dd9",
    } });
    if (r.request().url().includes(address)) { pending++; await gate; }
    return r.fulfill({ headers, json: { items: [] } });
  });
  await p.goto(site);
  const first = Promise.all([p.waitForRequest(r => r.postData()?.includes(address)),
    p.waitForRequest(r => r.postData()?.includes("0x70a08231")),
    p.waitForRequest(r => r.url().includes(address))]);
  await p.tap("#net-connect");
  await p.tap(".extension-option");
  await first;
  await p.evaluate(second => {
    wallet.accounts = [second];
    wallet.emit("accountsChanged", [second]);
  }, second);
  await p.tap("#net-connect");
  await p.tap(".extension-option");
  await p.waitForSelector("#net-lookup[data-state=loaded]");
  await p.waitForSelector("#token-check:enabled");
  release();
  await p.waitForFunction(() => document.querySelector("#feed-note").textContent.includes("No recent"));
  assert.equal(pending, 3);
  assert.equal(await p.innerText("#token-value"), "0.000002 USDC");
  assert.equal(await p.innerText("#net-value"), "0 ETH");
  assert.equal(await p.innerText("#net-reference"), second);
  assert.match(await p.innerText("#activity-owner"), /0x77777/);
  assert(!(await p.innerText("body")).includes(address));
});

test("connected balance and activity load automatically, refresh while open and clear on disconnect", async t => {
  const p = await phone(t, android, 320);
  await p.clock.install();
  await p.addInitScript(inject, { address });
  const hash = "0x" + "e".repeat(64);
  const headers = { "access-control-allow-origin": "*" };
  let reads = 0;
  let history = 0;
  let tokenReads = 0;
  await p.route("https://ethereum-sepolia.publicnode.com/**", r => {
    const { method, params } = r.request().postDataJSON();
    let result = null;
    if (method === "eth_chainId") result = "0xaa36a7";
    if (method === "eth_getBalance" && params[0] === address) {
      result = ++reads === 1 ? "0xde0b6b3a7640000" : "0x1bc16d674ec80000";
    }
    if (method === "eth_call") {
      assert.deepEqual(params, [{ to: usdc.sepolia, data: "0x70a08231" + address.slice(2).padStart(64, "0") }, "latest"]);
      tokenReads++;
      if (tokenReads !== 3) result = "0x" + (tokenReads === 1 ? 0 : 127354321).toString(16).padStart(64, "0");
    }
    return r.fulfill({ headers, json: { jsonrpc: "2.0", id: 1, result } });
  });
  await p.route("https://eth-sepolia.blockscout.com/api/v2/**", r => {
    if (r.request().url().endsWith("/blocks/0")) return r.fulfill({ headers, json: {
      hash: "0x25a5cc106eea7138acab33231d7160d69cb777ee0c2c553fcddf5138993e6dd9",
    } });
    if (!r.request().url().endsWith("/addresses/" + address + "/transactions")) return r.abort();
    history++;
    return r.fulfill({ headers, json: { items: [{
      hash, from: { hash: "0x" + "6".repeat(40) }, to: { hash: address }, status: "ok", block_number: 12,
      value: "1000000000000000000", raw_input: "0x", timestamp: "2026-08-14T10:00:00Z",
    }] } });
  });
  await p.goto(site);
  assert.deepEqual(await p.locator(".views a").allTextContents(), ["Wallet", "Swap", "Charts"]);
  assert.equal(await p.locator("#simulator, #dashboard, #history-list").count(), 0);
  assert.equal(await p.evaluate(() => localStorage.getItem("kodofi.demo.v1")), null);
  assert.equal(await p.locator("#track-account, #watch-connected, #accounts-examples").count(), 0);
  assert.equal(history + reads, 0);
  await p.tap("#net-connect");
  await p.tap(".extension-option");
  await p.waitForSelector("#net-connect.connected");
  assert.equal(await p.innerText("#net-source"), "Connected");
  await p.waitForSelector("#feed-entries button");
  await p.waitForSelector("#net-submit:enabled");
  assert.deepEqual([history, reads], [1, 1]);
  assert.equal(await p.textContent("#net-connect"), "Disconnect");
  assert.equal(await p.innerText("#net-value"), "1 ETH");
  await p.waitForSelector("#token-check:enabled");
  assert.equal(await p.innerText("#token-value"), "0 USDC");
  await p.tap("#view-activity");
  assert.equal(await p.innerText("#feed-title"), "ETH activity");
  assert.match(await p.innerText("#activity-owner"), /Connected.*Sepolia/);
  assert.match(await p.innerText("#feed-entries"), /Received/);
  assert.equal(await p.innerText("#feed-entries .feed-amount"), "+1 ETH");
  await p.fill("#feed-search", "missing");
  assert(await p.isDisabled("#feed-export"));
  await p.fill("#feed-search", "Received");
  await p.clock.fastForward(61_000);
  await p.waitForFunction(() => document.querySelector("#net-value").textContent === "2 ETH" &&
    !document.querySelector("#feed-note").textContent.includes("Refreshing"));
  assert.deepEqual([history, reads], [2, 2]);
  assert.equal(await p.innerText("#net-value"), "2 ETH");
  await p.waitForSelector("#token-check:enabled");
  assert.equal(await p.innerText("#token-value"), "127.354321 USDC");
  await p.tap("#token-check");
  await p.waitForSelector("#token-check:enabled");
  assert.equal(await p.innerText("#token-value"), "Unavailable");
  assert.equal(await p.innerText("#assets-total"), "—");
  assert.match(await p.innerText("#allocation-list"), /USDC balance/);
  assert.equal(await p.innerText("#net-value"), "2 ETH");
  await p.tap("#token-check");
  await p.waitForSelector("#token-check:enabled");
  assert.equal(await p.innerText("#token-value"), "127.354321 USDC");
  assert.equal(tokenReads, 4);
  assert.equal(await p.innerText("#assets-total"), "$4,327.34");
  assert.equal(await p.inputValue("#feed-search"), "Received");
  assert(await p.evaluate(() => document.body.scrollWidth <= innerWidth));
  await p.tap("#feed-entries button");
  await p.waitForURL("**/#transaction");
  await p.waitForSelector("#net-input");
  assert.equal(await p.inputValue("#net-input"), hash);
  assert.equal(await p.innerText("#wallet-return"), "Back to activity");
  await p.clock.fastForward(61_000);
  assert.deepEqual([history, reads], [2, 2]);
  await p.tap("#wallet-return");
  await p.waitForSelector("#accounts-content");
  assert.equal(await p.evaluate(() => document.activeElement.id), "feed-title");
  assert.equal(await p.inputValue("#feed-search"), "Received");
  assert.equal(await p.inputValue("#net-input"), address);
  await p.tap("#net-connect");
  assert.equal(await p.textContent("#net-connect"), "Connect wallet");
  await p.waitForSelector("#net-lookup");
  assert.equal(await p.locator("#feed-entries button").count(), 0);
  assert(await p.isHidden("#token-panel"));
  assert.equal(await p.textContent("#token-value"), "");
  assert(await p.isHidden("#accounts-content"));
  assert.equal(await p.getAttribute("#activity-explorer", "href"), null);
  assert(!await p.evaluate(() => wallet.calls.includes("eth_sendTransaction")));
});

test("older activity is reachable through filters, survives outages and clears with the account", async t => {
  const p = await phone(t, android, 320);
  await p.addInitScript(inject, { address });
  await offlineWallet(p);
  const tx = i => ({ hash: "0x" + i.toString(16).padStart(64, "0"), block_number: 64 - i,
    from: { hash: address }, to: { hash: "0x" + "a".repeat(40) }, value: "123", status: i === 12 ? "error" : "ok",
    timestamp: new Date(1798000000000 - i * 15000).toISOString() });
  let fail = true;
  let headFails = false;
  const first = { items: Array.from({ length: 12 }, (_, i) => tx(i)), next_page_params: { block_number: 53, index: 0 } };
  await p.route("https://eth-sepolia.blockscout.com/api/v2/**", r => {
    const url = r.request().url();
    const older = url.includes("block_number=53");
    if (older ? fail : headFails) return r.abort();
    const json = url.endsWith("/blocks/0") ? { hash: "0x25a5cc106eea7138acab33231d7160d69cb777ee0c2c553fcddf5138993e6dd9" } :
      older ? { items: [tx(11), tx(12)] } : first;
    return r.fulfill({ json, headers: { "access-control-allow-origin": "*" } });
  });
  await p.goto(site);
  await p.tap("#net-connect");
  await p.tap(".extension-option");
  await p.waitForSelector("#feed-more:enabled");
  assert.equal(await p.innerText("#feed-count"), "Showing 6 of 12");
  await p.tap("#feed-more");
  assert.equal(await p.innerText("#feed-count"), "Showing 12 of 12");
  await p.selectOption("#feed-status", "Failed");
  assert.equal(await p.innerText("#feed-more"), "Load older");
  await p.tap("#feed-more");
  await p.waitForFunction(() => document.querySelector("#feed-note").textContent.includes("Older activity unavailable"));
  fail = false;
  await p.tap("#feed-more");
  await p.waitForSelector("#feed-entries button");
  assert.match(await p.innerText("#feed-entries"), /Failed/);
  await p.selectOption("#feed-status", "");
  assert.equal(await p.innerText("#feed-count"), "Showing 6 of 13");
  assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await p.tap("#net-submit");
  await p.waitForFunction(() => document.querySelector("#feed-note").textContent.includes("13 transactions"));
  headFails = true;
  await p.tap("#net-submit");
  await p.waitForFunction(() => document.querySelector("#feed-note").textContent.includes("Refresh failed"));
  assert.equal(await p.innerText("#feed-count"), "Showing 6 of 13");
  await p.tap("#net-connect");
  assert.equal(await p.locator("#feed-entries button").count(), 0);
});

test("token scan excludes an imitation USDC, rejects a wrong network and clears results when edited", async t => {
  const p = await phone(t, android, 320);
  const endpoints = {
    "ethereum-sepolia.publicnode.com": "0xaa36a7",
    "sepolia.base.org": "0x14a34",
    "sepolia.optimism.io": "0xaa37dc",
  };
  const calls = [];
  let wrongNetwork = false;
  const word = n => "0x" + n.toString(16).padStart(64, "0");
  for (const [host, id] of Object.entries(endpoints)) {
    await p.route("https://" + host + "/**", r => {
      const { method, params } = r.request().postDataJSON();
      calls.push([host, method]);
      let result;
      if (method === "eth_chainId") result = wrongNetwork && id === "0x14a34" ? "0x1" : id;
      else if (method === "eth_blockNumber") result = "0x201";
      else if (method === "eth_getBalance") result = "0xde0b6b3a7640000";
      else if (method === "eth_getLogs") result = [];
      else if (method === "eth_call") {
        const { data } = params[0];
        result = data === "0x95d89b41" ? "0x" + "55534443".padEnd(64, "0") :
          data === "0x313ce567" ? word(6) : word(1000000);
      }
      return r.fulfill({ json: { jsonrpc: "2.0", id: 1, result }, headers: { "access-control-allow-origin": "*" } });
    });
  }
  await p.goto(site + "#portfolio");
  await p.tap('#token-link');
  await p.fill("#token-owner", address);
  await p.tap("#custom-tokens summary");
  await p.fill("#custom-contract", "0x" + "7".repeat(40));
  await p.tap("#custom-form button");
  assert.equal(calls.length, 0);
  await p.tap("#scan-start");
  await p.waitForSelector("#token-results small");
  assert.match(await p.innerText("#token-results"), /Unverified token/);
  assert.deepEqual(await p.locator("#token-totals strong").allTextContents(), ["3", "3", "0.000000000003"]);
  assert(await p.evaluate(() => document.body.scrollWidth <= innerWidth));
  calls.length = 0;
  wrongNetwork = true;
  await p.tap("#scan-start");
  await p.waitForSelector("#scan-start:enabled");
  assert.match(await p.innerText("#scan-status"), /2 of 3/);
  assert.deepEqual(calls.filter(([h]) => h === "sepolia.base.org"), [["sepolia.base.org", "eth_chainId"]]);
  assert.deepEqual(await p.locator("#token-totals strong").allTextContents(), Array(3).fill("Incomplete"));
  await p.fill("#token-owner", "");
  assert.equal(await p.innerText("#token-results"), "");
  await p.tap("#token-clear");
  assert.equal(await p.locator("#custom-list code").count(), 0);
});

test("Wallet shows live unit prices and daily changes without a connection, refreshing only on the overview", async t => {
  const p = await phone(t, android, 320);
  let requests = 0;
  await p.clock.install();
  await p.route(spotUrl, r => { requests++; return fulfillPrices(r); });
  await p.goto(site);
  await p.waitForSelector("#spot-refresh:enabled");
  assert.equal(requests, 1);
  assert.deepEqual(await p.locator(".network-quote strong").allTextContents(),
    ["$2,100.00", "$125.00", "$61,000.00", "$635.00", "$0.9999"]);
  assert.equal(await p.innerText("[data-chain=devnet] .loss"), "-2.40%");
  assert.equal(await p.innerText("[data-chain=sepolia] .gain"), "+1.25%");
  assert.doesNotMatch(await p.innerText("#net-value"), /\$/);
  assert(await p.evaluate(() => document.body.scrollWidth <= innerWidth));
  await p.tap("[data-chain=devnet]");
  assert.equal(requests, 1);
  await p.clock.fastForward(61_000);
  await p.waitForSelector("#spot-refresh:enabled");
  assert.equal(requests, 2);
  await p.tap("#spot-refresh");
  await p.waitForSelector("#spot-refresh:enabled");
  assert.equal(requests, 3);
  await p.tap("#net-send");
  assert(await p.isHidden("#wallet-prices"));
  await p.clock.fastForward(61_000);
  assert.equal(requests, 3);
});

test("markets keep manual holdings separate and withhold partial totals until all prices return", async t => {
  const p = await phone(t, android, 320);
  const urls = [];
  let offline = false;
  await p.route("https://api.exchange.coinbase.com/**", r => {
    const u = new URL(r.request().url());
    urls.push(u.href);
    const step = Number(u.searchParams.get("granularity"));
    const now = Math.floor(Date.now() / 1000);
    const json = step ? Array.from({ length: 350 }, (_, i) => [now - now % step - step * i, 0, 0, 0, 95, 1])
      : { time: new Date().toISOString(), price: "100.00" };
    return r.fulfill({ status: offline && u.href.includes("BTC") ? 429 : 200, json,
      headers: { "access-control-allow-origin": "*" } });
  });
  await p.goto(site + "#portfolio");
  assert.equal(urls.length, 0);
  await p.tap("[data-chain=bnb]");
  await p.tap('.views a[href="#prices"]');
  assert.equal(await p.innerText("main:visible h1"), "Price charts");
  assert.equal(await p.innerText(".views [aria-current=page]"), "Charts");
  await p.waitForSelector("#market-chart input");
  assert.equal(await p.innerText("#market-name"), "BNB / USD");
  assert.equal(await p.inputValue("#market-product"), "BNB");
  assert.equal(await p.innerText("#market-range"), "24H change");
  assert.equal(await p.locator("#market-assets .spark").count(), 5);
  assert.match(await p.innerText("#market-assets .trend"), /5\.26%/);
  await p.selectOption("#market-product", "BTC");
  await p.fill("#market-quantity", "2.12345");
  await p.fill("#market-cost", "75");
  await p.tap("#market-form button");
  assert.match(await p.innerText("#market-total"), /\$212.35.*\$159.26.*\$53.09/);
  await p.getByRole("button", { name: "30D", exact: true }).tap();
  await p.waitForSelector("#market-chart input[max='120']");
  assert.equal(await p.innerText("#market-range"), "30D change");
  assert(!urls.some(x => x.includes("2.12345")));
  assert(await p.evaluate(() => document.body.scrollWidth <= innerWidth));
  offline = true;
  await p.tap("#market-refresh");
  await p.waitForSelector("#market-refresh:enabled");
  assert.match(await p.innerText("#market-total"), /Waiting/);
  assert.equal(await p.locator("#market-assets button:first-child .trend").count(), 0);
  await p.tap('.views a[href="#wallet"]');
  await p.waitForSelector("#net-lookup");
  assert.equal(await p.locator(".market-position").count(), 1);
  assert(await p.isHidden("#accounts-content"));
  await p.reload();
  await p.waitForSelector("#net-lookup");
  assert.equal(await p.locator(".market-position").count(), 0);
});

async function pendingSend(t) {
  const p = await phone(t);
  await p.addInitScript(inject, { address });
  await p.goto(site);
  await offlineWallet(p);
  await p.tap("#net-send");
  await p.tap("#net-connect");
  await p.tap(".extension-option");
  await p.fill("#sepolia-to", "0x" + "4".repeat(40));
  await p.fill("#sepolia-amount", "0.001");
  await p.tap("#sepolia-estimate");
  await p.tap("#sepolia-approve");
  await p.waitForFunction(() => !!wallet.sent);
  return p;
}

test("late hashes stay on the original network and a mismatched receipt cannot confirm the review", async t => {
  const p = await pendingSend(t);
  const hash = "0x" + "a".repeat(64);
  await p.tap("[data-chain=devnet]");
  await p.evaluate(id => wallet.sent(id), hash);
  await p.waitForSelector("#updates-count");
  assert.equal(await p.getAttribute("[data-chain=devnet]", "aria-pressed"), "true");
  assert.equal(await p.inputValue("#net-input"), "");
  await p.tap("#updates-open");
  assert.match(await p.innerText("#updates-list"), /Sepolia transfer.*Submitted/);
  const common = { from: address, to: "0x" + "9".repeat(40), blockHash: "0x" + "b".repeat(64), blockNumber: "0x1" };
  const data = {
    eth_chainId: "0xaa36a7", eth_blockNumber: "0x4",
    eth_getTransactionReceipt: { ...common, transactionHash: hash, status: "0x1", gasUsed: "0x5208", effectiveGasPrice: "0x2" },
    eth_getTransactionByHash: { ...common, hash, value: "0x38d7ea4c68000" },
  };
  await p.route("https://ethereum-sepolia.publicnode.com/**", route => {
    const { method } = route.request().postDataJSON();
    return route.fulfill({ headers: { "access-control-allow-origin": "*" }, json: { jsonrpc: "2.0", id: 1, result: data[method] } });
  });
  await p.tap(".update-entry");
  await p.waitForFunction(() => document.querySelector("#net-value").textContent === "Review mismatch");
  assert(await p.isHidden("#net-receipt"));
  assert.equal(await p.inputValue("#net-input"), hash);
  assert.match(await p.textContent("#updates-list"), /Review mismatch/);
  assert.equal(await p.evaluate(() => wallet.calls.filter(m => m === "eth_sendTransaction").length), 1);
});

test("a pending transfer survives reload by ID only and resumes checks without wallet access or resubmission", async t => {
  const p = await pendingSend(t);
  const hash = "0x" + "c".repeat(64);
  await p.tap("[data-chain=devnet]");
  await p.evaluate(id => wallet.sent(id), hash);
  await p.waitForSelector("#updates-count");
  const saved = await p.evaluate(() => JSON.parse(sessionStorage.getItem("kodofi.pending.v1")));
  assert.equal(saved.length, 1);
  assert.deepEqual(saved[0], { chain: "sepolia", id: hash, operation: "transfer", started: saved[0].started });
  await p.clock.install();
  let reads = 0;
  const common = { from: address, to: "0x" + "4".repeat(40), blockHash: "0x" + "b".repeat(64), blockNumber: "0x1" };
  await p.route("https://ethereum-sepolia.publicnode.com/**", r => {
    const { method, params } = r.request().postDataJSON();
    if (method === "eth_getTransactionReceipt") { reads++; assert.equal(params[0], hash); }
    const result = { eth_chainId: "0xaa36a7", eth_blockNumber: "0x4",
      eth_getTransactionReceipt: reads < 2 ? null : { ...common, transactionHash: hash, status: "0x1",
        gasUsed: "0x5208", effectiveGasPrice: "0x2" },
      eth_getTransactionByHash: reads < 2 ? { hash, blockNumber: null } : { ...common, hash, value: "0x38d7ea4c68000" },
    }[method];
    assert.notEqual(result, undefined);
    return r.fulfill({ headers: { "access-control-allow-origin": "*" }, json: { jsonrpc: "2.0", id: 1, result } });
  });
  await p.reload();
  await p.tap("#updates-open");
  assert.match(await p.innerText(".update-entry"), /Sepolia transfer.*Check status/);
  assert.equal(reads, 0);
  await p.tap(".update-entry");
  await p.waitForFunction(() => document.querySelector("#net-value").textContent === "Pending");
  assert.match(await p.innerText("#net-detail"), /Restored ID/);
  assert.equal(await p.inputValue("#net-input"), hash);
  assert(!p.url().includes(hash));
  await p.clock.fastForward(16000);
  await p.waitForFunction(() => document.querySelector("#net-value").textContent === "Confirmed");
  assert.equal(reads, 2);
  assert.deepEqual(await p.evaluate(() => wallet.calls), []);
  assert.equal(await p.evaluate(() => sessionStorage.getItem("kodofi.pending.v1")), null);
  await p.reload();
  assert.equal(await p.locator(".update-entry").count(), 0);
});

test("clearing updates removes saved swaps and storage failures leave the in-memory list usable", async t => {
  const p = await phone(t);
  await p.goto(site);
  await p.evaluate(() => sessionStorage.setItem("kodofi.pending.v1", JSON.stringify([
    { chain: "sepolia", id: "0x" + "e".repeat(64), started: Date.now(), operation: "swap", status: "Confirmed" },
  ])));
  await p.reload();
  await p.tap("#updates-open");
  assert.match(await p.innerText("#updates-list"), /swap.*Check status/);
  await p.tap("#updates-clear");
  assert.equal(await p.evaluate(() => sessionStorage.getItem("kodofi.pending.v1")), null);
  await p.reload();
  assert.equal(await p.locator(".update-entry").count(), 0);
  const q = await pendingSend(t);
  await q.tap("[data-chain=devnet]");
  await q.evaluate(() => {
    Storage.prototype.setItem = () => { throw new Error("denied"); };
    wallet.sent("0x" + "a".repeat(64));
  });
  await q.waitForSelector("#updates-count");
  await q.tap("#updates-open");
  assert.match(await q.innerText("#updates-help"), /Tab storage unavailable/);
  assert.match(await q.innerText(".update-entry"), /Submitted/);
});

test("leaving Wallet keeps late submission updates separate from actual network history", async t => {
  const p = await pendingSend(t);
  await p.evaluate(() => location.hash = "#overview");
  await p.waitForSelector("#net-lookup");
  await p.evaluate(() => wallet.sent("0x" + "c".repeat(64)));
  await p.waitForSelector("#net-lookup");
  assert.equal(await p.locator("#feed-entries button").count(), 0);
  await p.tap("#lookup-link");
  await p.evaluate(() => location.hash = "#testnets");
  await p.waitForSelector("#net-connect");
  assert.equal(await p.locator(".update-entry").count(), 1);
  assert.equal(await p.inputValue("#net-input"), address);
});

test("WalletConnect refuses a changed SDK before it runs", async t => {
  const p = await phone(t);
  let loads = 0;
  await p.route(site + "walletconnect.js", route => {
    loads++;
    return route.fulfill({ contentType: "text/javascript", body: "window.wrongSdk = true" });
  });
  await p.goto(site);
  await p.tap("#net-connect");
  await p.tap("#wc-open");
  if (await p.isVisible("#wc-setup")) {
    await p.fill("#wc-project", "1".repeat(32));
    await p.tap("#wc-setup button");
  }
  await p.waitForFunction(() => document.querySelector("#wc-status").textContent.includes("Pairing failed"));
  assert.equal(loads, 1);
  assert.equal(await p.evaluate(() => window.wrongSdk), undefined);
  assert(await p.isHidden("#wc-qr"));
});

test("WalletConnect pairs two wallets, clears stale drafts on switch and removes private codes", async t => {
  const p = await phone(t, android, 320);
  await offlineWallet(p);
  const sdk = site + "walletconnect.js";
  let loads = 0;
  await p.route(sdk, route => {
    loads++;
    return route.fulfill({ contentType: "text/javascript", path: "dist/walletconnect.js" });
  });
  // Use the real integrity-checked bundle, replacing only the session API
  // before it can contact the relay.
  await p.addInitScript(url => {
    document.addEventListener("load", event => {
      if (event.target.src !== url || !event.target.signClient?.init) return;
      let i = 0;
      window.closedSessions = [];
      const sessions = new Map();
      window.expireWallet = topic => sessions.get(topic).expiry = 1;
      event.target.signClient = { async init(options) {
        if (options.telemetryEnabled || !options.storage || !options.projectId) throw Error();
        return {
          on() {}, off() {}, session: sessions, core: {pairing: {async disconnect() {}}},
          async connect({optionalNamespaces}) {
            const [name] = Object.keys(optionalNamespaces);
            const ns = optionalNamespaces[name];
            const topic = String(++i);
            const addr = name === "solana" ? "83astBRguLMdt2h5U1Tpdq5tjFoJ6noeGwaY3mDLVcri" : "0x" + topic.repeat(40);
            const expiry = Math.floor(Date.now()/1000) + 300;
            return {
              uri: "wc:" + topic.repeat(64) + "@2?relay-protocol=irn&symKey=" + "a".repeat(64) + "&expiryTimestamp=" + expiry,
              approval: () => new Promise(resolve => {
                window.approvePair = () => {
                  const session = { topic, expiry, peer: {metadata: {name: "Test wallet " + topic}},
                    namespaces: {[name]: {...ns, accounts: [ns.chains[0] + ":" + addr]}} };
                  sessions.set(topic, session);
                  resolve(session);
                };
              })
            };
          },
          async disconnect({topic}) { window.closedSessions.push(topic); sessions.delete(topic); }
        };
      } };
    }, true);
  }, sdk);
  await p.goto(site);
  await p.tap("#net-connect");
  assert.equal(loads, 0);
  async function connect(solana = false) {
    await p.tap("#wc-open");
    if (await p.isVisible("#wc-setup")) {
      await p.fill("#wc-project", "1".repeat(32));
      await p.tap("#wc-setup button");
    }
    await p.waitForSelector("#wc-qr");
    assert(await p.locator("#wallet-dialog").evaluate(d => d.scrollWidth <= d.clientWidth));
    if (solana) {
      assert.match(await p.innerText("#wc-status"), /Solana Devnet/);
      assert.match(await p.innerText("#wc-caution"), /Devnet/);
      assert(await p.isHidden("#wc-apps"));
      assert.equal(await p.getAttribute("#wc-trust", "href"), null);
      assert.equal(await p.getAttribute("#wc-meta", "href"), null);
    } else assert.match(await p.getAttribute("#wc-trust", "href"), /^trust:\/\/wc\?uri=wc%3A/);
    await p.evaluate(() => window.approvePair());
    await p.waitForSelector("#wallet-dialog", { state: "hidden" });
    assert.equal(await p.getAttribute("#wc-meta", "href"), null);
    assert.equal(await p.locator("#wc-qr").evaluate(c => c.width), 0);
  }
  await connect();
  assert.equal(await p.inputValue("#net-input"), "0x" + "1".repeat(40));
  await p.tap("#net-receive");
  assert.equal(await p.innerText("#receive-address"), "0x" + "1".repeat(40));
  await p.tap("#wallet-return");
  await p.tap("#wc-manage");
  await connect();
  assert.equal(await p.inputValue("#net-input"), "0x" + "2".repeat(40));
  await p.tap("#net-send");
  await p.fill("#sepolia-to", address);
  await p.fill("#sepolia-amount", "0.1");
  await p.tap("#wc-manage");
  assert.equal(await p.locator(".wc-account").count(), 2);
  await p.locator(".wc-account").first().tap();
  assert.equal(await p.inputValue("#sepolia-to"), "");
  assert.equal(await p.inputValue("#sepolia-amount"), "");
  assert.equal(await p.textContent("#sepolia-from"), "0x" + "1".repeat(40));
  await p.tap("#wc-manage");
  await p.evaluate(() => window.expireWallet("2"));
  await p.locator(".wc-account").last().tap();
  assert.match(await p.innerText("#wallet-message"), /connection ended/);
  assert.equal(await p.locator(".wc-account").count(), 1);
  assert.equal(await p.textContent("#sepolia-from"), "0x" + "1".repeat(40));
  await p.tap("#wc-clear");
  assert.deepEqual(await p.evaluate(() => window.closedSessions), ["2", "1"]);
  assert.equal(await p.textContent("#net-connect"), "Connect wallet");
  await p.tap("[data-chain=devnet]");
  await p.tap("#net-connect");
  await connect(true);
  await p.tap("#wallet-return");
  assert.equal(await p.inputValue("#net-input"), "83astBRguLMdt2h5U1Tpdq5tjFoJ6noeGwaY3mDLVcri");
  await p.tap("#net-send");
  assert(await p.isVisible("#wc-manage"));
  await p.tap("[data-chain=sepolia]");
  assert.deepEqual(await p.evaluate(() => window.closedSessions), ["2", "1"]);
  assert.equal(await p.inputValue("#net-input"), "");
  await p.tap("#net-connect");
  assert.equal(await p.locator(".wc-account").count(), 0);
  await connect();
  await p.tap("[data-chain=devnet]");
  await p.waitForSelector("#net-connect.connected");
  assert.equal(await p.inputValue("#net-input"), solAddress);
  await p.tap("#wc-manage");
  assert.equal(await p.locator(".wc-account").count(), 1);
  assert.match(await p.innerText("#wc-clear"), /on Devnet/);
  await p.tap("#wc-clear");
  assert.deepEqual(await p.evaluate(() => window.closedSessions), ["2", "1", "3"]);
  await p.tap("[data-chain=sepolia]");
  await p.waitForSelector("#net-connect.connected");
  assert.equal(await p.inputValue("#net-input"), "0x" + "4".repeat(40));
  await p.tap("#net-connect");
  assert.deepEqual(await p.evaluate(() => window.closedSessions), ["2", "1", "3", "4"]);
  assert.equal(loads, 1);
  await p.tap("[data-chain=signet]");
  await p.tap("#net-connect");
  assert(await p.isHidden("#wc-open"));
});
