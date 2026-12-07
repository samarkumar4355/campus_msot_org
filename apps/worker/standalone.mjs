import { cp, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import process from "node:process";
import { URL } from "node:url";

// Reuse the tracer shipped with the pinned Next.js build toolchain.
const requireWeb = createRequire(new URL("../web/package.json", import.meta.url));
const { nodeFileTrace } = requireWeb("next/dist/compiled/@vercel/nft");

const root = path.resolve("../..");
const destination = path.resolve(process.argv[2] ?? "dist/standalone");
const { fileList } = await nodeFileTrace(["dist/index.js"], {
  base: root,
  processCwd: process.cwd(),
  conditions: ["node", "production"],
  exportsOnly: true,
});
fileList.add("apps/worker/dist/index.js.map");
fileList.add("apps/worker/package.json");
for (const file of fileList) {
  const output = path.join(destination, file);
  await mkdir(path.dirname(output), { recursive: true });
  await cp(path.join(root, file), output, { dereference: false, verbatimSymlinks: true });
}
