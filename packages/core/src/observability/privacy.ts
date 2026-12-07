import type { ErrorEvent, StackFrame } from "@sentry/node";

export const PRIVATE_COLLECTION = {
  userInfo: false,
  cookies: false,
  httpHeaders: false,
  httpBodies: [],
  urlQueryParams: false,
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
} as const;

function sourceFile(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const clean = value.split(/[?#]/, 1)[0]!;
  if (!/\.(?:js|mjs|cjs|tsx?)(?::\d+)?$/.test(clean)) return undefined;
  if (/^https?:\/\//.test(clean)) {
    try {
      const pathname = new URL(clean).pathname;
      return /^\/_next\/static\/[A-Za-z0-9_./%+()-]+$/.test(pathname) ? pathname : undefined;
    } catch {
      return undefined;
    }
  }
  if (clean.startsWith("/app/dist/")) return clean.replace("/app/dist/", "app:///dist/");
  const relative = clean.match(/\/(?:apps|packages|\.next)\/[A-Za-z0-9_./[\]()+-]+$/)?.[0];
  return relative ? `app://${relative}` : undefined;
}

function frame(input: StackFrame): StackFrame {
  return {
    filename: sourceFile(input.filename),
    lineno: input.lineno,
    colno: input.colno,
    in_app: input.in_app,
  };
}

/** Allowlist telemetry: free-form messages, HTTP data, users, breadcrumbs and locals never leave. */
export function scrubSentryEvent(event: ErrorEvent): ErrorEvent {
  const requestId = event.tags?.requestId;
  return {
    type: event.type,
    event_id: event.event_id,
    timestamp: event.timestamp,
    platform: event.platform,
    level: event.level,
    release: event.release,
    environment: event.environment,
    message: "Application error",
    tags: {
      ...(typeof requestId === "string" && /^[0-9a-f-]{36}$/.test(requestId) ? { requestId } : {}),
      component: event.tags?.component === "worker" ? "worker" : "web",
    },
    exception: {
      values: event.exception?.values?.map((value) => ({
        type:
          value.type &&
          [
            "Error",
            "TypeError",
            "RangeError",
            "ReferenceError",
            "SyntaxError",
            "URIError",
            "AggregateError",
          ].includes(value.type)
            ? value.type
            : "Error",
        value: "Application error",
        stacktrace: { frames: value.stacktrace?.frames?.map(frame) },
        mechanism: value.mechanism
          ? { type: "generic", handled: value.mechanism.handled }
          : undefined,
      })),
    },
    debug_meta: event.debug_meta
      ? {
          images: event.debug_meta.images?.flatMap((entry) => {
            const file = sourceFile(entry.code_file);
            return entry.type === "sourcemap" && file
              ? [{ type: "sourcemap" as const, debug_id: entry.debug_id, code_file: file }]
              : [];
          }),
        }
      : undefined,
  };
}
