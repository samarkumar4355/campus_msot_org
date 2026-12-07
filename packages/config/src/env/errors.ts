import type { z } from "zod";

export type EnvSource = Readonly<Record<string, string | undefined>>;

export interface InvalidVariable {
  readonly name: string;
  readonly reason: string;
}

/**
 * Raised when environment validation fails. The message names variables and gives a reason, but
 * never echoes a value, so it is safe to log or print.
 */
export class EnvValidationError extends Error {
  override readonly name = "EnvValidationError";

  constructor(
    readonly scope: "server" | "public",
    readonly missing: readonly string[],
    readonly invalid: readonly InvalidVariable[],
    namesOnly = false,
  ) {
    const lines = [`Invalid ${scope} environment configuration.`];
    if (missing.length > 0) lines.push(`  Missing: ${missing.join(", ")}`);
    for (const { name, reason } of invalid) lines.push(`  Invalid: ${name} (${reason})`);
    lines.push("  See .env.example for every variable and which phase needs it.");
    super(
      namesOnly
        ? `Invalid ${scope} environment: ${[...new Set([...missing, ...invalid.map((entry) => entry.name)])].sort().join(", ")}`
        : lines.join("\n"),
    );
  }
}

export function formatEnvError(
  scope: "server" | "public",
  error: z.ZodError,
  source: EnvSource,
): EnvValidationError {
  const missing = new Set<string>();
  const invalid = new Map<string, string>();

  for (const issue of error.issues) {
    const name = typeof issue.path[0] === "string" ? issue.path[0] : "(root)";
    const value = source[name];
    if (value === undefined || value === "") {
      missing.add(name);
    } else if (!invalid.has(name)) {
      // Our own messages never include the received value. For Zod's built-in messages we keep
      // only the issue code, as a precaution against any message that might quote the input.
      invalid.set(name, issue.code === "custom" ? issue.message : describeIssue(issue));
    }
  }

  return new EnvValidationError(
    scope,
    [...missing].sort(),
    [...invalid]
      .map(([name, reason]) => ({ name, reason }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    source.NODE_ENV === "production",
  );
}

function describeIssue(issue: z.core.$ZodIssue): string {
  switch (issue.code) {
    case "invalid_value":
      return `must be one of: ${issue.values.map(String).join(", ")}`;
    case "invalid_format":
      return `invalid ${issue.format}`;
    case "invalid_type":
      return `expected ${issue.expected}`;
    default:
      return issue.code.replaceAll("_", " ");
  }
}
