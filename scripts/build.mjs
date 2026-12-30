import { build } from "esbuild";
import { mkdir, readFile, writeFile } from "node:fs/promises";

const [html, css, dashboard, payments, history, testnets, accounts, receive, wallet, js, license, ...notices] = await Promise.all([
  readFile("index.html", "utf8"),
  readFile("src/style.css", "utf8"),
  readFile("src/dashboard.css", "utf8"),
  readFile("src/payments.css", "utf8"),
  readFile("src/history.css", "utf8"),
  readFile("src/testnets.css", "utf8"),
  readFile("src/accounts.css", "utf8"),
  readFile("src/receive.css", "utf8"),
  readFile("src/wallet.css", "utf8"),
  build({ entryPoints: ["src/app.ts"], write: false, target: "es2022", bundle: true }),
  readFile("LICENSE", "utf8"),
  ...["uqr", "@scure/base", "@noble/hashes", "@solana/kit", "@wallet-standard/app",
    "@scure/btc-signer", "micro-eth-signer", "micro-packed", "@noble/curves", "@noble/ciphers"].map(async name =>
    name + "\n" + await readFile("node_modules/" + name + "/LICENSE", "utf8")),
]);

// Bundle a single offline file so the demo works from a download, even over file://.
const page = html
  .replace("/* styles */", () => [css, dashboard, payments, history, testnets, accounts, receive, wallet].join("\n"))
  .replace("/* bundle */", () => js.outputFiles[0].text.replaceAll("</script", "<\\/script"))
  .replace("<!doctype html>", () => "<!doctype html>\n<!-- Copyright 2026 Kodofi contributors\n"
    + "Kodofi, jsQR, @solana-program/system, @solana-program/token and Wallet Standard are distributed under Apache 2.0.\n"
    + license + "\n" + notices.join("\n") + "\n-->");
await mkdir("dist", { recursive: true });
await writeFile("dist/index.html", page);
