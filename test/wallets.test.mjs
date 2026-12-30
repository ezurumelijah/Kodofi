import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { AccountChanged, connect, connectionMessage, discoverEthereum, switchToSepolia } from "../src/wallets.ts";
import { chains, sepoliaId } from "../src/testnets.ts";

test("Ethereum checks Sepolia before and after the account prompt and releases listeners", async () => {
  const methods = [];
  let changed = 0;
  const ethereum = Object.assign(new EventEmitter(), {
    request: async ({ method }) => {
      methods.push(method);
      return method === "eth_chainId" ? sepoliaId : [chains.sepolia.address];
    },
  });
  const session = await connect("sepolia", { ethereum }, () => changed++);
  assert.equal(session.address, chains.sepolia.address);
  assert.deepEqual(methods, ["eth_chainId", "eth_requestAccounts", "eth_accounts", "eth_chainId"]);
  ethereum.emit("chainChanged", sepoliaId);
  ethereum.emit("accountsChanged", [session.address.toLowerCase()]);
  assert.equal(changed, 0);
  ethereum.emit("chainChanged", "0x1");
  ethereum.emit("accountsChanged", []);
  assert.equal(changed, 1);
  assert.deepEqual(ethereum.eventNames(), []);
});

test("an Ethereum switch during consent or a mainnet wallet stops the connection", async () => {
  for (const results of [["0x1"], [sepoliaId, [chains.sepolia.address], [chains.sepolia.address], "0x1"]]) {
    const ethereum = Object.assign(new EventEmitter(), { request: async () => results.shift() });
    await assert.rejects(connect("sepolia", { ethereum }, assert.fail), /Select Sepolia/);
    assert.deepEqual(ethereum.eventNames(), []);
    assert.equal(results.length, 0);
  }
});

test("cancelling the chain check prevents a late permission prompt", async () => {
  const controller = new AbortController();
  const methods = [];
  const ethereum = { request: async ({ method }) => { methods.push(method); return sepoliaId; } };
  const result = connect("sepolia", { ethereum }, assert.fail, controller.signal);
  controller.abort();
  await assert.rejects(result, { name: "AbortError" });
  assert.deepEqual(methods, ["eth_chainId"]);
});

test("losing permission during consent never publishes a stale session", async () => {
  for (const accounts of [[], null, ["0x" + "a".repeat(40)], [chains.sepolia.address]]) {
    const ethereum = Object.assign(new EventEmitter(), {
      request: async ({ method }) => {
        if (method === "eth_chainId") return sepoliaId;
        if (method === "eth_requestAccounts") return [chains.sepolia.address];
        if (accounts?.[0] === chains.sepolia.address) ethereum.emit("disconnect");
        return accounts;
      },
    });
    await assert.rejects(connect("sepolia", { ethereum }, assert.fail), AccountChanged);
    assert.deepEqual(ethereum.eventNames(), []);
  }
});

test("Phantom supplies a public key and changing accounts detaches this view", async () => {
  let changed = 0;
  const solana = Object.assign(new EventEmitter(), {
    connect: async () => ({ publicKey: { toString: () => chains.devnet.address } }),
  });
  const session = await connect("devnet", { phantom: { solana } }, () => changed++);
  assert.equal(session.address, chains.devnet.address);
  solana.emit("accountChanged", null);
  assert.equal(changed, 1);
  assert.deepEqual(solana.eventNames(), []);
});

test("UniSat must report Signet even if the account uses a shared test prefix", async () => {
  let name = "BITCOIN_TESTNET";
  const unisat = Object.assign(new EventEmitter(), {
    requestAccounts: async () => [chains.signet.address],
    getChain: async () => ({ enum: name }),
  });
  await assert.rejects(connect("signet", { unisat }, assert.fail), /Select Signet/);
  name = "BITCOIN_SIGNET";
  const active = await connect("signet", { unisat }, assert.fail);
  assert.equal(active.address, chains.signet.address);
  active.release();
  unisat.emit("networkChanged");
  assert.deepEqual(unisat.eventNames(), []);
});

test("missing wallets and rejected permissions leave public lookup available", async () => {
  for (const key of Object.keys(chains)) await assert.rejects(connect(key, {}, assert.fail), /paste a public address/);
  assert.match(connectionMessage({ code: 4001 }), /declined/);
});

test("EIP-6963 discovers multiple providers without asking for accounts and ignores duplicate announcements", () => {
  const target = new EventTarget();
  const discover = discoverEthereum(target);
  const injected = { request: assert.fail };
  const other = { request: assert.fail };
  target.addEventListener("eip6963:requestProvider", () => {
    for (const [provider, name] of [[injected, "First"], [other, "Second"], [null, "Invalid"]]) {
      target.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: { provider, info: { name } } }));
    }
  });
  assert.deepEqual(discover(injected).map(c => c.name), ["First", "Second"]);
  assert.equal(discover()[1].providers.ethereum, other);
  assert.equal(discoverEthereum(new EventTarget())({ providers: [other, injected] }).length, 2);
  const legacy = discoverEthereum(new EventTarget())({ ...injected, isMetaMask: true });
  assert.equal(legacy[0].name, "MetaMask");
});

test("explicit Sepolia switching verifies the new chain and never sends a transfer", async () => {
  const calls = [];
  const eth = { request: async args => { calls.push(args); return args.method === "eth_chainId" ? sepoliaId : null; } };
  await switchToSepolia(eth);
  assert.deepEqual(calls, [{ method: "wallet_switchEthereumChain", params: [{ chainId: sepoliaId }] }, { method: "eth_chainId" }]);
  await assert.rejects(switchToSepolia({ request: async () => "0x1" }), /Select Sepolia/);
});
