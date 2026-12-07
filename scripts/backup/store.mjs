import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import {
  copyFile,
  lstat,
  mkdir,
  readFile,
  readdir,
  realpath,
  rename,
  open,
  unlink,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import process from "node:process";

const marker = "campus-msot-encrypted-backups-v1\n";
const root = process.env.BACKUP_DIR;
async function main() {
  if (!root || !path.isAbsolute(root) || path.resolve(root) === path.parse(root).root)
    throw new Error("BACKUP_DIR must be an absolute dedicated directory");
  await mkdir(root, { recursive: true, mode: 0o700 });
  if ((await realpath(root)) !== path.resolve(root))
    throw new Error("BACKUP_DIR must not use symlinks");
  const markerFile = path.join(root, ".campus-backups");
  const entries = await readdir(root);
  if (!entries.length) await writeFile(markerFile, marker, { flag: "wx", mode: 0o600 });
  if (!(await lstat(markerFile)).isFile()) throw new Error("Backup directory marker required");
  if ((await readFile(markerFile, "utf8")) !== marker)
    throw new Error("Backup directory marker required");
  for (const folder of ["daily", "monthly"]) {
    const directory = path.join(root, folder);
    await mkdir(directory, { recursive: true, mode: 0o700 });
    if (!(await lstat(directory)).isDirectory() || (await realpath(directory)) !== directory)
      throw new Error("Backup storage directories must not be symlinks");
  }
  if (process.argv[2] === "init") return;
  if (process.argv[2] !== "finalize") throw new Error("Unknown backup storage operation");
  const temporary = path.join(root, ".lock", "archive.part");
  const handle = await open(temporary, "r");
  const header = Buffer.alloc(22);
  try {
    await handle.read(header, 0, header.length, 0);
  } finally {
    await handle.close();
  }
  if (!header.toString().startsWith("age-encryption.org/v1\n"))
    throw new Error("Encrypted backup header missing");
  const bytes = (await lstat(temporary)).size;
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(temporary)) hash.update(chunk);
  const sha256 = hash.digest("hex");
  const date = new Date().toISOString().slice(0, 10);
  const daily = path.join(root, "daily", `${date}.dump.age`);
  await rename(temporary, daily);
  const monthly = path.join(root, "monthly", `${date.slice(0, 7)}.dump.age`);
  try {
    await lstat(monthly);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    const staging = path.join(root, ".lock", "archive.part");
    await copyFile(daily, staging);
    await rename(staging, monthly);
  }
  for (const [folder, pattern, keep] of [
    ["daily", /^\d{4}-\d{2}-\d{2}\.dump\.age$/, 30],
    ["monthly", /^\d{4}-\d{2}\.dump\.age$/, 12],
  ]) {
    const directory = path.join(root, folder);
    const files = (await readdir(directory))
      .filter((name) => pattern.test(name))
      .sort()
      .reverse();
    for (const file of files)
      if (!(await lstat(path.join(directory, file))).isFile())
        throw new Error("Unexpected backup storage entry");
    for (const file of files.slice(keep)) await unlink(path.join(directory, file));
  }
  process.stdout.write(
    JSON.stringify({
      event: "backup.completed",
      daily: path.basename(daily),
      bytes,
      sha256,
      retention: { daily: 30, monthly: 12 },
    }) + "\n",
  );
}
main().catch(() => {
  process.stderr.write("Backup storage failed; inspect the dedicated directory privately\n");
  process.exitCode = 1;
});
