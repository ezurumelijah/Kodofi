import { build } from "esbuild";
import { readFile, readdir, writeFile } from "node:fs/promises";

// Keep the optional WalletConnect SDK out of the standalone wallet page.
// Collect notices for the packages included in the SDK browser bundle.
export async function bundleRelay() {
  const sdk = await build({
    stdin: { contents: 'import { SignClient } from "@walletconnect/sign-client"; document.currentScript.signClient = SignClient;', resolveDir: process.cwd() },
    platform: "browser", format: "iife", target: "es2022", minify: true, bundle: true, write: false, metafile: true,
  });
  const paths = new Set(Object.keys(sdk.metafile.inputs)
    .map(file => file.match(/^.*node_modules\/(?:@[^/]+\/)?[^/]+/)?.[0]).filter(Boolean));
  const licenses = new Map();
  for (const dir of [...paths].sort()) {
    const { name, version } = JSON.parse(await readFile(dir + "/package.json", "utf8"));
    const files = (await readdir(dir)).filter(file => /^licen[cs]e/i.test(file)).sort();
    // uint8arrays 3.1.1 declares MIT but omits the text from its npm tarball.
    const notice = name === "uint8arrays"
      ? await readFile("scripts/uint8arrays-license.txt", "utf8")
      : (await Promise.all(files.map(file => readFile(dir + "/" + file, "utf8")))).join("\n");
    if (!notice.trim()) throw new Error("Missing package license for " + name);
    licenses.set(notice, [...(licenses.get(notice) ?? []), name + " " + version]);
  }
  const notices = ["Portions © 2025 Reown, Inc. All Rights Reserved",
    ...Array.from(licenses, ([license, names]) => names.join(", ") + "\n\n" + license)].join("\n\n");
  const code = "// Portions © 2025 Reown, Inc. All Rights Reserved. See walletconnect-notices.txt\n" + sdk.outputFiles[0].text;
  await writeFile("dist/walletconnect.js", code);
  await writeFile("dist/walletconnect-notices.txt", notices);
  await writeFile("dist/kodofi.svg", '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 38 38"><rect width="38" height="38" rx="11" fill="#14382c"/><path d="M9 8h6v11l9-11h7L21 19l10 11h-8l-8-10v10H9z" fill="#c2f681"/></svg>');
  return code;
}
