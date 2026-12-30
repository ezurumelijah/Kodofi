import { test } from "node:test";
import assert from "node:assert/strict";
import { Transaction } from "micro-eth-signer";
import { backupIndex, createVault, unlockVault, withVault, VaultError } from "../src/vault.ts";
import { localConnection, idleLimit } from "../src/local-wallet.ts";
import { chains, validAccount, sepoliaId } from "../src/testnets.ts";
import { estimate, UncertainSubmission } from "../src/sepolia.ts";
import { decodeUsdc, usdc } from "../src/usdc.ts";

const password = crypto.randomUUID();
const { accounts, backup } = await createVault(password);

test("encrypted backup restores three independent test addresses", async () => {
  const second = await createVault(password);
  assert.deepEqual(Object.keys(JSON.parse(backup)).sort(), ["data", "format", "iv", "salt"]);
  assert.ok(!backup.includes(password));
  assert.notEqual(JSON.parse(backup).salt, JSON.parse(second.backup).salt);
  assert.notEqual(JSON.parse(backup).iv, JSON.parse(second.backup).iv);
  assert.deepEqual(await unlockVault(backup, password), accounts);
  for (const network of Object.keys(chains)) {
    const chain = network === "bnb" ? "sepolia" : network;
    assert.ok(validAccount(network, accounts[chain]));
    assert.ok(!backup.includes(accounts[chain]));
    assert.notEqual(accounts[chain], second.accounts[chain]);
  }
});

test("matching a checked backup ignores JSON formatting and recognizes only its account", async () => {
  const other = await createVault(password);
  const reordered = JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(backup)).reverse()), null, 2);
  assert.equal(backupIndex([other.backup, backup], reordered), 1);
  assert.equal(backupIndex([other.backup], backup), -1);
  assert.equal(backupIndex([], backup), -1);
});

test("rejects weak passwords, password errors, modified ciphertext and malformed backup files", async () => {
  await assert.rejects(createVault("too short"), VaultError);
  await assert.rejects(unlockVault(backup, password + "!"), VaultError);
  const record = JSON.parse(backup);
  for (const field of ["iv", "salt", "data"]) {
    const bytes = Buffer.from(record[field], "base64");
    bytes[0] ^= 1;
    const altered = JSON.stringify({ ...record, [field]: bytes.toString("base64") });
    await assert.rejects(unlockVault(altered, password), VaultError);
  }
  for (const invalid of ["x".repeat(1025), backup.slice(0, -2), "null", "{}", JSON.stringify({ ...record, extra: 1 }),
    JSON.stringify({ ...record, format: "other" }), JSON.stringify({ ...record, iv: "AAAA" })]) {
    await assert.rejects(unlockVault(invalid, password), VaultError);
  }
});

test("decrypted key buffer is cleared after successful and failed operations", async () => {
  let reference;
  await withVault(backup, password, async keys => { reference = keys; });
  assert.ok(reference.every(byte => byte === 0));
  await assert.rejects(withVault(backup, password, async keys => {
    reference = keys;
    throw new Error("stopped");
  }), /stopped/);
  assert.ok(reference.every(byte => byte === 0));
});

test("Signet sessions expose only Bitcoin signing and idle sessions stay locked", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  let locks = 0;
  const locked = () => locks++;
  const signet = localConnection("signet", accounts, backup, locked);
  assert.equal(signet.ethereum, undefined);
  assert.equal(signet.solana, undefined);
  assert.equal(signet.bitcoin.active(), true);
  signet.release();
  assert.equal(signet.bitcoin.active(), false);
  const solana = localConnection("devnet", accounts, backup, locked);
  assert.equal(solana.solana.active(), true);
  t.mock.timers.tick(idleLimit);
  assert.equal(solana.solana.active(), false);
  assert.equal(locks, 1);
  await assert.rejects(solana.solana.sign(new Uint8Array()), /expired/);
  assert.equal(locks, 1);
});

const recipient = "0x" + "a".repeat(40);

function setup(chain = "sepolia") {
  const state = { chainId: chain === "bnb" ? "0x61" : sepoliaId, submissions: [], loseResponse: false, beforeNonce: () => {} };
  const signal = new AbortController().signal;
  async function request(url, options) {
    assert.equal(url, chains[chain].endpoint);
    assert.equal(options.redirect, "error");
    assert.equal(options.body.includes(password), false);
    const { method, params } = JSON.parse(options.body);
    let result;
    switch (method) {
      case "eth_chainId": result = state.chainId; break;
      case "eth_getCode": result = "0x"; break;
      case "eth_call":
        if (params[0].gas) { result = params[0].data ? "0x" + "0".repeat(63) + "1" : "0x"; break; }
        assert.equal(params[0].to, usdc.sepolia);
        assert.equal(params[0].data, "0x70a08231" + accounts.sepolia.slice(2).toLowerCase().padStart(64, "0"));
        result = "0x" + (state.balance ?? 2000000n).toString(16).padStart(64, "0");
        break;
      case "eth_getBalance": result = "0xde0b6b3a7640000"; break;
      case "eth_estimateGas": result = "0x5208"; break;
      case "eth_feeHistory": result = { baseFeePerGas: ["0x1", "0x20"] }; break;
      case "eth_maxPriorityFeePerGas": result = "0x7"; break;
      case "eth_getTransactionCount":
        assert.deepEqual(params, [accounts.sepolia, "pending"]);
        state.beforeNonce();
        result = "0x2";
        break;
      case "eth_sendRawTransaction": {
        const tx = Transaction.fromHex(params[0]);
        state.submissions.push(tx);
        if (state.loseResponse) throw new Error("timeout");
        result = tx.hash;
        break;
      }
      default: assert.fail(method);
    }
    return Response.json({ jsonrpc: "2.0", id: 1, result });
  }
  const wallet = localConnection(chain, accounts, backup, () => {}, request);
  const quote = () => estimate(wallet.ethereum, wallet.address, recipient, "0.001", signal, false, chain);
  const approve = (q, secret = password) => wallet.local.approve(secret, signal, q.expires, q.submit);
  return { state, wallet, quote, approve, signal };
}

test("local Sepolia signs a fixed USDC transfer with zero native value and rechecks tokens", async () => {
  const { state, wallet, signal, approve } = setup();
  const quote = () => estimate(wallet.ethereum, wallet.address, recipient, "1.000001", signal, true);
  const q = await quote();
  assert.equal(q.total, q.maxFee);
  assert.equal(q.tokenBalance, 2000000n);
  await approve(q);
  const [tx] = state.submissions;
  assert.equal(tx.raw.value, 0n);
  assert.equal(tx.raw.to.toLowerCase(), usdc.sepolia.toLowerCase());
  assert.deepEqual(decodeUsdc(tx.raw.to, tx.raw.data), { to: recipient, value: 1000001n });
  const stale = await quote();
  state.balance = 0n;
  await assert.rejects(approve(stale), /USDC balance changed/);
  await assert.rejects(quote(), /Insufficient/);
  assert.equal(state.submissions.length, 1);
});

test("existing encrypted backups use the same EVM address for BNB and sign only for chain 97", async () => {
  const { state, quote, approve, wallet } = setup("bnb");
  assert.equal(wallet.address, accounts.sepolia);
  const q = await quote();
  const hash = await approve(q);
  const [tx] = state.submissions;
  assert.equal(tx.hash, hash);
  assert.equal(tx.sender, accounts.sepolia);
  assert.equal(tx.raw.chainId, 97n);
  assert.equal(tx.raw.to.toLowerCase(), recipient);
  assert.equal(tx.raw.value, q.transfer.value);
  const another = await quote();
  state.chainId = "0x38";
  await assert.rejects(approve(another));
  assert.equal(state.submissions.length, 1);
  wallet.release();
});

test("local Sepolia approval signs the exact reviewed transfer once", async () => {
  const { state, quote, approve } = setup();
  const q = await quote();
  assert.equal(state.submissions.length, 0);
  const hash = await approve(q);
  const [tx] = state.submissions;
  assert.equal(tx.hash, hash);
  assert.equal(tx.sender, accounts.sepolia);
  assert.equal(tx.raw.chainId, BigInt(sepoliaId));
  assert.equal(tx.raw.nonce, 2n);
  assert.equal(tx.raw.to.toLowerCase(), recipient);
  assert.equal(tx.raw.value, q.transfer.value);
  assert.equal(tx.raw.gasLimit, q.gas);
  assert.equal(tx.raw.maxFeePerGas * q.gas, q.maxFee);
  await assert.rejects(approve(q), /Already requested/);
  assert.equal(state.submissions.length, 1);
});

test("missing, incorrect, expired or cancelled approval cannot submit", async () => {
  const { state, quote, approve, wallet, signal } = setup();
  await assert.rejects((await quote()).submit(), /expired/);
  await assert.rejects(approve(await quote(), password + "x"), /password/);
  await assert.rejects(wallet.local.approve(password, signal, 0, () => assert.fail()), /expired/);
  await assert.rejects(wallet.local.approve(password, AbortSignal.abort(), Date.now() + 5000, () => assert.fail()), /expired/);
  const q = await quote();
  state.beforeNonce = wallet.release;
  await assert.rejects(approve(q), /expired/);
  assert.equal(state.submissions.length, 0);
});

test("wrong RPC network, arbitrary methods and overlapping approvals are refused", async () => {
  const { state, quote, wallet, signal } = setup();
  const expires = Date.now() + 5000;
  await wallet.local.approve(password, signal, expires, async () => {
    await assert.rejects(wallet.local.approve(password, signal, expires, () => assert.fail()), /pending/);
    await assert.rejects(wallet.ethereum.request({ method: "personal_sign" }), /Unsupported/);
    await assert.rejects(wallet.ethereum.request({ method: "eth_sendTransaction", params: [{ chainId: "0x1" }] }), /prepare/);
  });
  state.chainId = "0x1";
  await assert.rejects(quote(), /identity/);
  assert.equal(state.submissions.length, 0);
});

test("a lost Sepolia response never triggers a second broadcast", async () => {
  const { state, quote, approve } = setup();
  state.loseResponse = true;
  const q = await quote();
  await assert.rejects(approve(q), error => error instanceof UncertainSubmission && error.hash === state.submissions[0].hash);
  await assert.rejects(approve(q), /Already requested/);
  assert.equal(state.submissions.length, 1);
});
