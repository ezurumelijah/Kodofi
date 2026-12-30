import { build } from "esbuild";
import { mkdir, readFile, writeFile } from "node:fs/promises";

// Local developer example only. Keep all simulated transactions out of dist.
const read = path => readFile(path, "utf8");
const [example, wallet, script, ...styles] = await Promise.all([
  read("examples/offline.html"), read("dist/index.html"),
  build({ entryPoints: ["src/offline.ts"], bundle: true, target: "es2022", write: false }),
  ...["style", "dashboard", "payments", "history"].map(name => read("src/" + name + ".css")),
]);
const symbols = wallet.slice(wallet.indexOf('<svg class="symbols"'), wallet.indexOf("  <header>"));
const notices = wallet.slice(wallet.indexOf("<!-- Copyright"), wallet.indexOf("-->") + 3);
const page = example.replace("<!-- symbols -->", () => symbols).replace("/* styles */", () => styles.join("\n"))
  .replace("/* bundle */", () => script.outputFiles[0].text.replaceAll("</script", "<\\/script"));
await mkdir("offline", { recursive: true });
await writeFile("offline/index.html", page + notices);
