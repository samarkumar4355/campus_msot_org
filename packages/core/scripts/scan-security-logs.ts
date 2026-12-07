import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { isIP } from "node:net";
import { fileURLToPath } from "node:url";

const envFile = fileURLToPath(new URL("../../../.env", import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

const paths = process.argv.slice(2);
if (!paths.length) throw new Error("Pass captured suite/worker log paths.");
const secrets = Object.entries(process.env)
  .filter(
    ([key, value]) =>
      /SECRET|TOKEN|PASSWORD|PRIVATE_KEY/.test(key) &&
      typeof value === "string" &&
      value.length >= 8,
  )
  .map(([, value]) => value!);
const patterns = [
  /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i,
  /\bBearer\s+(?!\[REDACTED\])[^\s"',]+/i,
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /\b(?:\d{1,3}\.){3}\d{1,3}\b/,
  /DEMO PRIVATE (?:NAME|XSS NOTE)|DEMO-PRIVATE-(?:TOKEN|PASSWORD|BEARER)/,
];
for (const path of paths) {
  const content = await readFile(path, "utf8");
  const ipv6 = [
    ...content.matchAll(
      /(?<![0-9A-Za-z])(?:[0-9A-Fa-f]{0,4}:){2,}[0-9A-Fa-f]{0,4}(?:%[A-Za-z0-9]+)?(?![0-9A-Za-z])/g,
    ),
  ].some((match) => isIP(match[0]) === 6);
  if (
    ipv6 ||
    patterns.some((pattern) => pattern.test(content)) ||
    secrets.some((value) => content.includes(value))
  )
    throw new Error(`Sensitive data detected in captured log: ${path}`);
}
process.stdout.write(
  `Security log scan passed: ${paths.length} captured logs; no emails, raw IPs, private canaries or configured secrets.\n`,
);
