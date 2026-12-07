import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { isIP } from "node:net";

import {
  pino,
  type Bindings,
  type ChildLoggerOptions,
  type DestinationStream,
  type Level,
  type Logger,
  type LogFn,
} from "pino";

interface LogContext {
  readonly requestId: string;
}
const context = new AsyncLocalStorage<LogContext>();

export function requestIdFor(value?: string | null): string {
  return value &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
    ? value
    : randomUUID();
}

export function withLogContext<T>(requestId: string, callback: () => T): T {
  return context.run({ requestId }, callback);
}

export type { Logger } from "pino";

/**
 * Key fragments whose values are never logged. Matching is case-insensitive and by substring, so
 * `accessToken`, `client_secret`, `Set-Cookie`, `Authorization` and `passwordHash` are all caught.
 */
export const REDACTED_KEY_FRAGMENTS = [
  "password",
  "token",
  "secret",
  "authorization",
  "cookie",
] as const;

export const REDACTED = "[REDACTED]";

const MAX_DEPTH = 8;

export function isSensitiveKey(key: string): boolean {
  const lower = key.toLowerCase();
  return REDACTED_KEY_FRAGMENTS.some((fragment) => lower.includes(fragment));
}

/** Deep-copies `value`, replacing the values of sensitive keys. Handles arrays and cycles. */
export function redact(value: unknown, depth = 0, seen = new WeakSet<object>()): unknown {
  if (value === null || typeof value !== "object") return value;
  if (value instanceof Date) return value;
  if (seen.has(value)) return "[Circular]";
  if (depth >= MAX_DEPTH) return "[Truncated]";
  seen.add(value);

  if (Array.isArray(value)) return value.map((item) => redact(item, depth + 1, seen));

  const out: Record<string, unknown> = {};
  for (const [key, inner] of Object.entries(value)) {
    out[key] = isSensitiveKey(key) ? REDACTED : redact(inner, depth + 1, seen);
  }
  return out;
}

export function redactLog(value: unknown, depth = 0, seen = new WeakSet<object>()): unknown {
  if (typeof value === "string") {
    return value
      .replace(/(?:Error:\s*)?Failed query:[\s\S]*?(?=\n\s+at |$)/g, "Database operation failed.")
      .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, REDACTED)
      .replace(/\bBearer\s+[^\s"',]+/gi, `Bearer ${REDACTED}`)
      .replace(/((?:password|token|secret|code)=)[^&\s]+/gi, `$1${REDACTED}`)
      .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, REDACTED)
      .replace(
        /(?<![0-9A-Za-z])(?:[0-9A-Fa-f]{0,4}:){2,}[0-9A-Fa-f]{0,4}(?:%[A-Za-z0-9]+)?(?![0-9A-Za-z])/g,
        (address) => (isIP(address) ? REDACTED : address),
      );
  }
  if (value === null || typeof value !== "object" || value instanceof Date) return value;
  if (seen.has(value)) return "[Circular]";
  if (depth >= MAX_DEPTH) return "[Truncated]";
  seen.add(value);
  if (value instanceof Error)
    return { type: value.name, message: redactLog(value.message), stack: redactLog(value.stack) };
  if (Array.isArray(value)) return value.map((item: unknown) => redactLog(item, depth + 1, seen));
  const output: Record<string, unknown> = {};
  for (const [key, inner] of Object.entries(value)) {
    if (
      key === "errorName" &&
      typeof inner === "string" &&
      /^(?:[A-Z][A-Za-z0-9_]{0,60})?Error$/.test(inner)
    ) {
      output[key] = inner;
      continue;
    }
    output[key] =
      isSensitiveKey(key) ||
      /^(?:.*email|.*phone|.*name|.*notes?|contact|student_?reason|review_?reason|roll_?no|bio|address|ip|ipAddress)$/i.test(
        key,
      )
        ? REDACTED
        : redactLog(inner, depth + 1, seen);
  }
  return output;
}

export interface CreateLoggerOptions {
  /** Component name, e.g. "web" or "worker". */
  name: string;
  level?: Level | "silent";
  /** Defaults to stdout. Tests pass an in-memory stream. */
  destination?: DestinationStream;
}

/** Structured JSON logger with secret redaction applied to every log object and child binding. */
export function createLogger({ name, level = "info", destination }: CreateLoggerOptions): Logger {
  const processRequestId = randomUUID();
  const options = {
    name,
    level,
    base: { name },
    mixin: (_object: object, _level: number, logger: Logger) =>
      logger.bindings().requestId ? {} : (context.getStore() ?? { requestId: processRequestId }),
    timestamp: pino.stdTimeFunctions.isoTime,
    formatters: {
      level: (label: string) => ({ level: label }),
      bindings: (bindings: Record<string, unknown>) => ({
        ...(redactLog(bindings) as Record<string, unknown>),
        name,
      }),
      log: (object: Record<string, unknown>) => redactLog(object) as Record<string, unknown>,
    },
    hooks: {
      logMethod(this: Logger, args: unknown[], method: LogFn): void {
        Reflect.apply(
          method,
          this,
          args.map((arg) => redactLog(arg)),
        );
      },
    },
  };
  return redactChildBindings(destination ? pino(options, destination) : pino(options));
}

/**
 * pino does not pass child-logger bindings through `formatters.bindings`, so bindings are redacted
 * here, when each child (and grandchild) is created.
 */
type ChildFn = (bindings: Bindings, options?: ChildLoggerOptions) => Logger;

function redactChildBindings(logger: Logger, pinoChild?: ChildFn): Logger {
  // pino creates children with Object.create(parent), so each child would otherwise inherit its
  // parent's override. Keep pino's original method and call it with the right `this` at every level.
  // eslint-disable-next-line @typescript-eslint/unbound-method -- deliberately unbound: always invoked via .call() with an explicit `this` below.
  const original: ChildFn = pinoChild ?? logger.child;
  const child: ChildFn = (bindings, options) =>
    redactChildBindings(original.call(logger, redactLog(bindings) as Bindings, options), original);
  logger.child = child as unknown as Logger["child"];
  return logger;
}
