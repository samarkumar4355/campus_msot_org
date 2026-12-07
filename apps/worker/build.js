// Production build: bundle the worker and its @campus-msot/* workspace sources (TypeScript) into
// dist/index.js. Third-party dependencies stay external and are resolved from node_modules at runtime.
import { readFileSync } from "node:fs";

import { build } from "esbuild";

const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));
const workspacePackages = new Set(
  Object.entries(pkg.dependencies ?? {})
    .filter(([, range]) => String(range).startsWith("workspace:"))
    .map(([name]) => name),
);

await build({
  entryPoints: ["src/index.ts"],
  outfile: "dist/index.js",
  bundle: true,
  platform: "node",
  target: "node22.12",
  format: "esm",
  sourcemap: true,
  logLevel: "info",
  plugins: [
    {
      name: "externalize-third-party",
      setup(b) {
        // Bare specifiers that are not workspace packages (e.g. "pino", "zod") stay external.
        b.onResolve({ filter: /^[^./]/ }, (args) => {
          const name = args.path.startsWith("@")
            ? args.path.split("/").slice(0, 2).join("/")
            : args.path.split("/")[0];
          return workspacePackages.has(name ?? "")
            ? undefined
            : { path: args.path, external: true };
        });
      },
    },
  ],
});
