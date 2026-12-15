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
  await cp(new URL(name, root), new URL(name, dist));
}
for (const name of ["assets", "js", "shared", "examples"])
  await cp(new URL(name + "/", root), new URL(name + "/", dist), {
    recursive: true,
    filter: (source) => !source.endsWith(".local.js") && !retiredStyles.has(basename(source)),
  });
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
