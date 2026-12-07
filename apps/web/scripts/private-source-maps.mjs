import { cp, mkdir, readdir, rename } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(".next/static");
async function archive(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const source = path.join(directory, entry.name);
    if (entry.isDirectory()) await archive(source);
    else if (entry.name.endsWith(".map")) {
      const destination = path.resolve(
        ".next/sentry-artifacts/static",
        path.relative(root, source),
      );
      await mkdir(path.dirname(destination), { recursive: true });
      await rename(source, destination);
    }
  }
}
await archive(root);
await cp(root, ".next/standalone/apps/web/.next/static", { recursive: true });
