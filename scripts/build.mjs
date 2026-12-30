import { build } from "esbuild";
import { mkdir, readFile, writeFile } from "node:fs/promises";

const [html, css, dashboard, payments, js, license, qrLicense] = await Promise.all([
  readFile("index.html", "utf8"),
  readFile("src/style.css", "utf8"),
  readFile("src/dashboard.css", "utf8"),
  readFile("src/payments.css", "utf8"),
  build({ entryPoints: ["src/app.ts"], write: false, target: "es2022", bundle: true }),
  readFile("LICENSE", "utf8"),
  readFile("node_modules/uqr/LICENSE", "utf8"),
]);

// Bundle a single offline file so the demo works from a download, even over file://.
const page = html
  .replace("/* styles */", () => [css, dashboard, payments].join("\n"))
  .replace("/* bundle */", () => js.outputFiles[0].text.replaceAll("</script", "<\\/script"))
  .replace("<!doctype html>", () => "<!doctype html>\n<!-- Copyright 2026 Kodofi contributors\n"
    + "Kodofi and jsQR are distributed under Apache 2.0.\n" + license + "\nuqr\n" + qrLicense + "\n-->");
await mkdir("dist", { recursive: true });
await writeFile("dist/index.html", page);
