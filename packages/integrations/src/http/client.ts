/**
 * The one HTTP client every platform adapter uses (Prompt 11.3; plan.md §12.8, §10.5):
 *
 * - a per-host token bucket (each adapter sets its host's rate, e.g. Codeforces 1 request / 2 s);
 * - a 10 s timeout per attempt;
 * - 3 retries with full jitter for network errors, timeouts, 429 and 5xx, honouring `Retry-After`;
 * - the generic User-Agent `CampusMSOT-Sync/1.0` (no contact details, G15);
 * - a 1 MB response cap (streamed; the read stops as soon as the cap is passed);
 * - structured logs with host, path, status, attempt and duration only. Query strings, headers
 *   and bodies are never logged, so tokens cannot leak into logs.
 *
 * Adapters call fixed hosts with path-encoded handles only; this client never follows a
 * user-supplied URL (SSRF, plan.md §10.5) and refuses redirects.
 */

export const DEFAULT_USER_AGENT = "CampusMSOT-Sync/1.0";
export const DEFAULT_TIMEOUT_MS = 10_000;
export const DEFAULT_MAX_RETRIES = 3;
export const DEFAULT_MAX_BYTES = 1024 * 1024;

export interface HttpLogger {
  info(fields: Record<string, unknown>, message: string): void;
  warn(fields: Record<string, unknown>, message: string): void;
}

export interface HostRateLimit {
  /** Requests allowed in a burst. */
  readonly burst: number;
  /** Milliseconds per new token (e.g. 2000 = one request every 2 s). */
  readonly intervalMs: number;
}

export type HttpErrorKind =
  "timeout" | "network" | "too_large" | "http_status" | "aborted" | "redirect" | "invalid_body";

export class HttpError extends Error {
  override name = "HttpError";
  constructor(
    readonly kind: HttpErrorKind,
    message: string,
    readonly details: {
      readonly status?: number;
      readonly retryAfterMs?: number;
      readonly attempts: number;
      /** Response headers (lower-case), for adapters that classify e.g. Cloudflare challenges. */
      readonly headers?: Readonly<Record<string, string>>;
      readonly challenge?: boolean;
    } = { attempts: 1 },
  ) {
    super(message);
  }
}

export interface HttpResponse {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly text: string;
  readonly attempts: number;
}

export interface HttpRequestOptions {
  readonly method?: "GET" | "POST";
  readonly body?: string;
  readonly signal?: AbortSignal;
  readonly headers?: Readonly<Record<string, string>>;
  /** Treat these non-2xx statuses as a normal response (e.g. an API that returns 400 for "not found"). */
  readonly acceptStatuses?: readonly number[];
}

export interface HttpClientOptions {
  readonly userAgent?: string;
  readonly timeoutMs?: number;
  readonly maxRetries?: number;
  readonly maxBytes?: number;
  readonly hostLimits?: Readonly<Record<string, HostRateLimit>>;
  /** Used for hosts without an entry in `hostLimits`. */
  readonly defaultHostLimit?: HostRateLimit;
  readonly logger?: HttpLogger;
  /** Injection points for tests. */
  readonly fetch?: typeof fetch;
  readonly now?: () => number;
  readonly sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  readonly random?: () => number;
  /** Base delay for exponential backoff (ms). */
  readonly backoffBaseMs?: number;
  /** Longest wait honoured from `Retry-After` or backoff (ms). */
  readonly maxBackoffMs?: number;
}

export interface HttpClient {
  getText(url: string, options?: HttpRequestOptions): Promise<HttpResponse>;
  getJson<T = unknown>(
    url: string,
    options?: HttpRequestOptions,
  ): Promise<HttpResponse & { json: T }>;
}

function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new HttpError("aborted", "Request aborted."));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new HttpError("aborted", "Request aborted."));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/** Token bucket per host: `take()` resolves when a request may start. */
export class TokenBucket {
  private tokens: number;
  private last: number;
  private queue: Promise<void> = Promise.resolve();

  constructor(
    private readonly limit: HostRateLimit,
    private readonly now: () => number,
    private readonly sleep: (ms: number, signal?: AbortSignal) => Promise<void>,
  ) {
    this.tokens = limit.burst;
    this.last = now();
  }

  private refill(): void {
    const t = this.now();
    const gained = (t - this.last) / this.limit.intervalMs;
    if (gained > 0) {
      this.tokens = Math.min(this.limit.burst, this.tokens + gained);
      this.last = t;
    }
  }

  /** Waits for a token; callers are served in order. */
  take(signal?: AbortSignal): Promise<void> {
    const run = async () => {
      this.refill();
      while (this.tokens < 1) {
        await this.sleep(Math.ceil((1 - this.tokens) * this.limit.intervalMs), signal);
        this.refill();
      }
      this.tokens -= 1;
    };
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => undefined);
    return next;
  }
}

/** `Retry-After` in seconds or as an HTTP date → milliseconds from `now`. */
export function parseRetryAfter(value: string | null | undefined, now: number): number | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) return Number(trimmed) * 1000;
  const date = Date.parse(trimmed);
  if (Number.isNaN(date)) return undefined;
  return Math.max(0, date - now);
}

function headersToRecord(headers: Headers): Record<string, string> {
  const out: Record<string, string> = {};
  headers.forEach((value, key) => {
    out[key.toLowerCase()] = value;
  });
  return out;
}

type ChunkResult = { done: true; value?: undefined } | { done: false; value: Uint8Array };

/** Read at most `maxBytes` of a body; throws `too_large` as soon as the cap is passed. */
async function readCapped(response: Response, maxBytes: number): Promise<string> {
  const declared = Number(response.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > maxBytes) {
    await response.body?.cancel();
    throw new HttpError("too_large", `Response is larger than ${maxBytes} bytes.`);
  }
  if (!response.body) return "";
  const reader: ReadableStreamDefaultReader<Uint8Array> = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const chunk = (await reader.read()) as ChunkResult;
    if (chunk.done) break;
    total += chunk.value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new HttpError("too_large", `Response is larger than ${maxBytes} bytes.`);
    }
    chunks.push(chunk.value);
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8").decode(merged);
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || status >= 500;
}

export function createHttpClient(options: HttpClientOptions = {}): HttpClient {
  const userAgent = options.userAgent ?? DEFAULT_USER_AGENT;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const doFetch = options.fetch ?? globalThis.fetch.bind(globalThis);
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? defaultSleep;
  const random = options.random ?? Math.random;
  const backoffBaseMs = options.backoffBaseMs ?? 500;
  const maxBackoffMs = options.maxBackoffMs ?? 60_000;
  const defaultLimit = options.defaultHostLimit ?? { burst: 5, intervalMs: 1000 };
  const buckets = new Map<string, TokenBucket>();

  const bucketFor = (host: string) => {
    let bucket = buckets.get(host);
    if (!bucket) {
      bucket = new TokenBucket(options.hostLimits?.[host] ?? defaultLimit, now, sleep);
      buckets.set(host, bucket);
    }
    return bucket;
  };

  async function attempt(
    url: URL,
    request: HttpRequestOptions,
  ): Promise<{ response: Response; text: string } | HttpError> {
    const controller = new AbortController();
    const onOuterAbort = () => controller.abort();
    request.signal?.addEventListener("abort", onOuterAbort, { once: true });
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await doFetch(url, {
        method: request.method ?? "GET",
        ...(request.body !== undefined ? { body: request.body } : {}),
        redirect: "manual",
        signal: controller.signal,
        headers: { "user-agent": userAgent, accept: "application/json", ...request.headers },
      });
      if (response.status >= 300 && response.status < 400) {
        await response.body?.cancel();
        return new HttpError("redirect", "Redirects are not followed.", {
          status: response.status,
          attempts: 1,
        });
      }
      const text = await readCapped(response, maxBytes);
      return { response, text };
    } catch (error) {
      if (error instanceof HttpError) return error;
      if (request.signal?.aborted) return new HttpError("aborted", "Request aborted.");
      if (controller.signal.aborted) {
        return new HttpError("timeout", `No response within ${timeoutMs} ms.`);
      }
      return new HttpError("network", "The platform could not be reached.");
    } finally {
      clearTimeout(timer);
      request.signal?.removeEventListener("abort", onOuterAbort);
    }
  }

  async function getText(rawUrl: string, request: HttpRequestOptions = {}): Promise<HttpResponse> {
    const url = new URL(rawUrl);
    if (url.protocol !== "https:") throw new HttpError("network", "Only https:// is allowed.");
    const logFields = { host: url.host, path: url.pathname };
    const bucket = bucketFor(url.host);

    for (let n = 0; ; n++) {
      if (request.signal?.aborted) throw new HttpError("aborted", "Request aborted.");
      const attemptNo = n + 1;
      await bucket.take(request.signal);
      if (request.signal?.aborted) throw new HttpError("aborted", "Request aborted.");
      const started = now();
      const result = await attempt(url, request);
      const durationMs = now() - started;

      let retryAfterMs: number | undefined;
      let failure: HttpError;
      if (result instanceof HttpError) {
        failure = new HttpError(result.kind, result.message, {
          ...result.details,
          attempts: attemptNo,
        });
        if (
          result.kind === "aborted" ||
          result.kind === "too_large" ||
          result.kind === "redirect"
        ) {
          options.logger?.warn(
            {
              event: "http.failed",
              ...logFields,
              kind: result.kind,
              attempt: attemptNo,
              durationMs,
            },
            "platform request failed",
          );
          throw failure;
        }
      } else {
        const { response, text } = result;
        const status = response.status;
        const headers = headersToRecord(response.headers);
        if ((status >= 200 && status < 300) || request.acceptStatuses?.includes(status)) {
          options.logger?.info(
            { event: "http.response", ...logFields, status, attempt: attemptNo, durationMs },
            "platform request completed",
          );
          return { status, headers, text, attempts: attemptNo };
        }
        retryAfterMs = parseRetryAfter(headers["retry-after"], now());
        failure = new HttpError("http_status", `The platform answered HTTP ${status}.`, {
          status,
          attempts: attemptNo,
          headers,
          challenge:
            headers["cf-mitigated"] === "challenge" ||
            /cf-chl-|just a moment|cloudflare.*challenge/i.test(text),
          ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
        });
        if (!isRetryableStatus(status) && !(status === 403 && headers["retry-after"])) {
          options.logger?.warn(
            { event: "http.failed", ...logFields, status, attempt: attemptNo, durationMs },
            "platform request failed",
          );
          throw failure;
        }
      }

      if (n >= maxRetries) {
        options.logger?.warn(
          {
            event: "http.failed",
            ...logFields,
            kind: failure.kind,
            status: failure.details.status,
            attempt: attemptNo,
            durationMs,
            final: true,
          },
          "platform request failed after retries",
        );
        throw failure;
      }
      // Full jitter: random delay in [0, base·2^n], or at least what Retry-After asks for.
      const jitter = Math.floor(random() * backoffBaseMs * 2 ** n);
      const waitMs = Math.min(maxBackoffMs, Math.max(jitter, retryAfterMs ?? 0));
      if (retryAfterMs !== undefined && retryAfterMs > maxBackoffMs) {
        // The platform asks us to wait longer than we hold a worker: give up and report it.
        throw failure;
      }
      options.logger?.warn(
        {
          event: "http.retry",
          ...logFields,
          kind: failure.kind,
          status: failure.details.status,
          attempt: attemptNo,
          waitMs,
        },
        "retrying platform request",
      );
      await sleep(waitMs, request.signal);
    }
  }

  return {
    getText,
    async getJson<T>(rawUrl: string, request: HttpRequestOptions = {}) {
      const response = await getText(rawUrl, request);
      let json: T;
      try {
        json = JSON.parse(response.text) as T;
      } catch {
        throw new HttpError("invalid_body", "The platform returned invalid JSON.", {
          status: response.status,
          attempts: response.attempts,
          headers: response.headers,
        });
      }
      return { ...response, json };
    },
  };
}
