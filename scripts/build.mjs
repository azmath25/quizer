import { cp, mkdir, rm, readdir, writeFile } from "node:fs/promises";
const root = new URL("../", import.meta.url),
  dist = new URL("dist/", root);
await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });
for (const name of (await readdir(root)).filter((n) => n.endsWith(".html")))
  await cp(new URL(name, root), new URL(name, dist));
for (const name of ["assets", "js", "shared", "examples"])
  await cp(new URL(name + "/", root), new URL(name + "/", dist), {
    recursive: true,
    filter: (source) => !source.endsWith(".local.js"),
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
