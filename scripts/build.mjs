import { build } from "esbuild";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { bundleRelay } from "./relay.mjs";

const projectId = process.env.WALLETCONNECT_PROJECT_ID?.trim() ?? "";
if (projectId && !/^[a-f0-9]{32}$/i.test(projectId)) {
  throw new Error("WALLETCONNECT_PROJECT_ID must be a public 32-character hexadecimal Project ID.");
}

const [html, css, dashboard, payments, history, testnets, accounts, receive, wallet, swap, js, license, ...notices] = await Promise.all([
  readFile("index.html", "utf8"),
  readFile("src/style.css", "utf8"),
  readFile("src/dashboard.css", "utf8"),
  readFile("src/payments.css", "utf8"),
  readFile("src/history.css", "utf8"),
  readFile("src/testnets.css", "utf8"),
  readFile("src/accounts.css", "utf8"),
  readFile("src/receive.css", "utf8"),
  readFile("src/wallet.css", "utf8"),
  readFile("src/swap.css", "utf8"),
  build({ entryPoints: ["src/app.ts"], write: false, target: "es2022", bundle: true,
    define: { WALLETCONNECT_PROJECT_ID: JSON.stringify(projectId) } }),
  readFile("LICENSE", "utf8"),
  ...["uqr", "@scure/base", "@noble/hashes", "@solana/kit", "@wallet-standard/app",
    "@scure/btc-signer", "micro-eth-signer", "micro-packed", "@noble/curves", "@noble/ciphers"].map(async name =>
    name + "\n" + await readFile("node_modules/" + name + "/LICENSE", "utf8")),
]);

// Keep live wallet views in a single file. The optional offline example has a separate entry point.
const page = html
  .replace("/* styles */", () => [css, dashboard, payments, history, testnets, accounts, receive, wallet, swap].join("\n"))
  .replace("/* bundle */", () => js.outputFiles[0].text.replaceAll("</script", "<\\/script"))
  .replace("<!doctype html>", () => "<!doctype html>\n<!-- Copyright 2026 Kodofi contributors\n"
    + "Kodofi, jsQR, @solana-program/system, @solana-program/token and Wallet Standard are distributed under Apache 2.0.\n"
    + license + "\n" + notices.join("\n") + "\n-->");
await mkdir("dist", { recursive: true });
await writeFile("dist/index.html", page);
// Keep phrase handling out of the hosted wallet. The local tool has no relay,
// external assets, network permissions or dynamically generated scripts.
const [tool, script, ...extra] = await Promise.all([
  readFile("recovery.html", "utf8"),
  build({ entryPoints: ["src/recovery.ts"], write: false, target: "es2022", bundle: true }),
  ...["@scure/bip32", "@scure/bip39", "micro-key-producer"].map(async name =>
    name + "\n" + await readFile("node_modules/" + name + "/LICENSE", "utf8")),
]);
const code = script.outputFiles[0].text.replaceAll("</script", "<\\/script").replaceAll("\r\n", "\n");
const hash = createHash("sha256").update(code).digest("base64");
const credits = [license, ...notices, ...extra].join("\n").replaceAll("--", "- -");
await writeFile("dist/recovery.html", tool.replace("SCRIPT_HASH", hash)
  .replace("/* offline */", () => code) + "\n<!-- Copyright 2026 Kodofi contributors\n" + credits + "\n-->");
await bundleRelay();
