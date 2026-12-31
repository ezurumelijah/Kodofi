import { build } from "esbuild";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { bundleRelay } from "./relay.mjs";

const projectId = process.env.WALLETCONNECT_PROJECT_ID?.trim() ?? "";
if (projectId && !/^[a-f0-9]{32}$/i.test(projectId)) {
  throw new Error("WALLETCONNECT_PROJECT_ID must be a public 32-character hexadecimal Project ID.");
}

await mkdir("dist", { recursive: true });
const sha256 = value => "sha256-" + createHash("sha256").update(value).digest("base64");
const integrity = sha256(await bundleRelay());

const [html, css, testnets, accounts, receive, wallet, swap, js, license, ...notices] = await Promise.all([
  readFile("index.html", "utf8"),
  readFile("src/shell.css", "utf8"),
  readFile("src/testnets.css", "utf8"),
  readFile("src/accounts.css", "utf8"),
  readFile("src/receive.css", "utf8"),
  readFile("src/wallet.css", "utf8"),
  readFile("src/swap.css", "utf8"),
  build({ entryPoints: ["src/app.ts"], write: false, target: "es2022", bundle: true,
    define: { WALLETCONNECT_PROJECT_ID: JSON.stringify(projectId), WALLETCONNECT_INTEGRITY: JSON.stringify(integrity) } }),
  readFile("LICENSE", "utf8"),
  ...["uqr", "@scure/base", "@noble/hashes", "@solana/kit", "@wallet-standard/app",
    "@scure/btc-signer", "micro-eth-signer", "micro-packed", "@noble/curves", "@noble/ciphers"].map(async name =>
    name + "\n" + await readFile("node_modules/" + name + "/LICENSE", "utf8")),
]);

// Generate the decorative contour lines once at build time. No scripts,
// requests or animation are needed when the wallet opens.
function balanceArt() {
  const curves = Array.from({ length: 52 }, (_, i) => {
    const t = i / 51;
    const d = [
      "M0", 230 + 130 * t,
      "C185", 425 - 280 * t, 244, 314 - 390 * t, 400, 200 - 88 * t,
      "S554", 130 + 160 * t, 690, -65 + 200 * t,
    ];
    return '<path d="' + d.map(x => typeof x === "number" ? Math.round(x) : x).join(" ") + '"/>';
  });
  return '<svg viewBox="0 0 640 320" preserveAspectRatio="none">' + curves.join("") + "</svg>";
}

// Keep live wallet views in a single file. The optional offline example has a separate entry point.
const styles = [css, testnets, accounts, receive, wallet, swap].join("\n").replaceAll("\r\n", "\n");
// A meta policy cannot enforce frame-ancestors. Start no wallet code in a frame.
const bundle = js.outputFiles[0].text.replaceAll("</script", "<\\/script").replaceAll("\r\n", "\n");
const walletScript = `if (window.top === window.self) {
${bundle}
} else {
  document.body.textContent = "Open Kodofi directly in a browser tab.";
}`;
const providers = [
  "https://ethereum-sepolia.publicnode.com", "https://sepolia.drpc.org", "https://eth-sepolia.blockscout.com",
  "https://bsc-testnet-dataseed.bnbchain.org", "https://bsc-testnet.bnbchain.org",
  "https://api.devnet.solana.com", "https://blockstream.info", "https://sepolia.base.org", "https://sepolia.optimism.io",
  "https://api.coingecko.com", "https://api.coinpaprika.com", "https://api.exchange.coinbase.com",
  "wss://relay.walletconnect.org", "wss://relay.walletconnect.com", "https://rpc.walletconnect.org",
  "https://verify.walletconnect.com", "https://verify.walletconnect.org",
  "https://echo.walletconnect.com", "https://pulse.walletconnect.org",
];
const policy = [
  "default-src 'none'", "base-uri 'none'", "form-action 'none'", "object-src 'none'",
  // Trust the exact entry point and the integrity-checked SDK it loads on request.
  `script-src '${sha256(walletScript)}' '${integrity}' 'strict-dynamic'`, `style-src '${sha256(styles)}'`,
  "img-src 'self' data: blob:", "connect-src " + providers.join(" "),
  "frame-src https://verify.walletconnect.com https://verify.walletconnect.org",
].join("; ");
const page = html
  .replace("WALLET_POLICY", () => policy)
  .replace("<!-- balance-art -->", balanceArt)
  .replace("/* styles */", () => styles)
  .replace("/* bundle */", () => walletScript)
  .replace("<!doctype html>", () => "<!doctype html>\n<!-- Copyright 2026 Kodofi contributors\n"
    + "Kodofi, jsQR, @solana-program/system, @solana-program/token and Wallet Standard are distributed under Apache 2.0.\n"
    + license + "\n" + notices.join("\n") + "\n-->");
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
