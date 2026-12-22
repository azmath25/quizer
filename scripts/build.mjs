import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { basename } from "node:path";
import { cp, mkdir, rm, readdir, readFile, writeFile } from "node:fs/promises";
const root = new URL("../", import.meta.url),
  dist = new URL("dist/", root);
await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });
// Keep old Studio themes available to historical tests and out of Hosting.
// A restored HTML reference automatically includes its stylesheet again.
const retiredStyles = new Set([
  "ai-release-layout.css", "ai-studio.css", "ai-studio-atlas-v2.css",
  "ai-studio-axiom-p1.css", "ai-studio-native-m1.css", "ai-studio-production.css",
  "ai-workspace.css",
]);
for (const name of (await readdir(root)).filter((n) => n.endsWith(".html"))) {
  const html = await readFile(new URL(name, root), "utf8");
  for (const css of retiredStyles) if (html.includes(css)) retiredStyles.delete(css);
  // Static auth / quiz paths and deep links are unchanged. Load the complete
  // design before first paint and serve fonts from the same origin.
  const output = html.replace(/<link[^>]*https:\/\/fonts\.g(?:oogleapis|static)\.com[^>]*>/g, "")
    .replace(/<title>([^<]*) · Math Quiz<\/title>/, "<title>$1 · Quizer</title>")
    .replace("</head>", '<link rel="stylesheet" href="assets/css/system.css?v=1">\n</head>');
  await writeFile(new URL(name, dist), output);
}
for (const name of ["assets", "js", "shared", "examples"])
  await cp(new URL(name + "/", root), new URL(name + "/", dist), {
    recursive: true,
    filter: (source) => !source.endsWith(".local.js") && !retiredStyles.has(basename(source)),
  });
// A clean checkout (including the manual Pages build) needs only Node.
const frontend = new URL("frontend/", root);
const npm = process.platform === "win32" ? "npm.cmd" : "npm";
const options = {cwd:fileURLToPath(frontend),stdio:"inherit"};
if (!existsSync(new URL("node_modules/vite/package.json",frontend)) ||
    !existsSync(new URL("node_modules/pdfjs-dist/build/pdf.min.mjs",frontend)))
  execFileSync(npm,["ci","--ignore-scripts","--no-audit","--no-fund"],options);
execFileSync(npm,["run","build"],options);
// Serve PDF.js and its worker locally. Document bytes stay in the browser.
for (const file of ["build/pdf.min.mjs","build/pdf.worker.min.mjs","LICENSE","cmaps","standard_fonts","wasm","iccs"]) {
  await cp(new URL("node_modules/pdfjs-dist/"+file,frontend),new URL("assets/pdfjs/"+file,dist),{recursive:true});
}
await cp(new URL("node_modules/@fontsource-variable/dm-sans/LICENSE",frontend),new URL("assets/fonts/DM-Sans-LICENSE.txt",dist));
for (const pkg of ["react", "react-dom", "scheduler", "lucide-react"]) {
  await cp(new URL(`node_modules/${pkg}/LICENSE`, frontend), new URL(`assets/${pkg}-LICENSE.txt`, dist));
}
// Old /ai/ bookmarks and invitations keep their query string and fragment.
// A fixed, known destination prevents a query parameter from changing the host.
await mkdir(new URL("ai/",dist),{recursive:true});
for(const name of (await readdir(dist)).filter(n=>/^[a-z0-9-]+\.html$/.test(n))){
  const target="../"+name;
  await writeFile(new URL("ai/"+name,dist),
    `<!doctype html><meta charset="utf-8"><title>Quizer</title><script>location.replace("${target}"+location.search+location.hash)</script><a href="${target}">Continue to Quizer</a>`);
}
await writeFile(new URL(".nojekyll", dist), "");
console.log(
  "Built static app in dist/. Backend and private data are excluded.",
);
