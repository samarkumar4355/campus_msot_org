/**
 * Authorization tamper and leak-assertion helpers (plan.md §10.3, Prompt 5.5).
 * Used across authorization matrix tests to rewrite `campusId`, `studentId`, and other IDs in
 * paths, query strings, bodies, FormData, and HTTP Requests, and verify no forbidden keys appear.
 */

export interface TamperTargetOverrides {
  readonly campusId?: string;
  readonly studentId?: string;
  readonly batchId?: string;
  readonly sectionId?: string;
  readonly userId?: string;
  readonly extra?: Readonly<Record<string, string>>;
}

export interface PathReplacement {
  readonly from: string;
  readonly to: string;
}

function collectFieldOverrides(overrides: TamperTargetOverrides): Record<string, string> {
  const result: Record<string, string> = {};
  if (overrides.campusId !== undefined) result.campusId = overrides.campusId;
  if (overrides.studentId !== undefined) result.studentId = overrides.studentId;
  if (overrides.batchId !== undefined) result.batchId = overrides.batchId;
  if (overrides.sectionId !== undefined) result.sectionId = overrides.sectionId;
  if (overrides.userId !== undefined) result.userId = overrides.userId;
  if (overrides.extra) {
    for (const [key, value] of Object.entries(overrides.extra)) {
      result[key] = value;
    }
  }
  return result;
}

/**
 * Rewrite IDs in a URL pathname either by explicit `{ from, to }` pairs or by replacing named
 * resource segments (e.g., `/students/<id>` or `/campuses/<id>`).
 */
export function tamperPath(
  pathname: string,
  options: {
    readonly replacements?: readonly PathReplacement[];
    readonly campusId?: string;
    readonly studentId?: string;
  },
): string {
  let next = pathname;
  if (options.replacements) {
    for (const { from, to } of options.replacements) {
      next = next.replaceAll(encodeURIComponent(from), encodeURIComponent(to));
      next = next.replaceAll(from, to);
    }
  }
  if (options.campusId !== undefined) {
    next = next.replace(/\/campuses\/[^/?#]+/, `/campuses/${encodeURIComponent(options.campusId)}`);
  }
  if (options.studentId !== undefined) {
    next = next.replace(
      /\/students\/[^/?#]+/,
      `/students/${encodeURIComponent(options.studentId)}`,
    );
  }
  return next;
}

/**
 * Return a copy of `urlOrPath` with tampered `campusId`, `studentId`, or custom query parameters
 * set (preserving existing unrelated parameters).
 */
export function tamperQuery(urlOrPath: string, overrides: TamperTargetOverrides): string {
  const isAbsolute = /^https?:\/\//i.test(urlOrPath);
  const parsed = new URL(urlOrPath, "http://localhost");
  for (const [key, value] of Object.entries(collectFieldOverrides(overrides))) {
    parsed.searchParams.set(key, value);
  }
  return isAbsolute ? parsed.toString() : `${parsed.pathname}${parsed.search}${parsed.hash}`;
}

/** Deep-clone a plain object payload and override target IDs (`campusId`, `studentId`, etc.). */
export function tamperBody<T extends Record<string, unknown>>(
  body: T,
  overrides: TamperTargetOverrides,
): T & Record<string, unknown> {
  const cloned = structuredClone(body) as Record<string, unknown>;
  for (const [key, value] of Object.entries(collectFieldOverrides(overrides))) {
    cloned[key] = value;
  }
  return cloned as T & Record<string, unknown>;
}

/** Clone a `FormData` instance with tampered target IDs. */
export function tamperFormData(formData: FormData, overrides: TamperTargetOverrides): FormData {
  const cloned = new FormData();
  for (const [key, value] of formData.entries()) {
    cloned.append(key, value);
  }
  for (const [key, value] of Object.entries(collectFieldOverrides(overrides))) {
    cloned.set(key, value);
  }
  return cloned;
}

/**
 * Clone an HTTP `Request` while rewriting IDs across its path, query string, and JSON body (if
 * `application/json`).
 */
export async function tamperRequest(
  request: Request,
  options: TamperTargetOverrides & {
    readonly pathReplacements?: readonly PathReplacement[];
    readonly setQuery?: boolean;
    readonly setBody?: boolean;
  },
): Promise<Request> {
  const url = new URL(request.url);
  url.pathname = tamperPath(url.pathname, {
    ...(options.pathReplacements ? { replacements: options.pathReplacements } : {}),
    ...(options.campusId !== undefined ? { campusId: options.campusId } : {}),
    ...(options.studentId !== undefined ? { studentId: options.studentId } : {}),
  });

  if (options.setQuery !== false) {
    const queryUrl = tamperQuery(url.toString(), options);
    url.search = new URL(queryUrl).search;
  }

  const headers = new Headers(request.headers);
  const method = request.method.toUpperCase();
  const hasBody = method !== "GET" && method !== "HEAD";
  let bodyInit: string | undefined;

  if (hasBody) {
    const contentType = headers.get("content-type") ?? "";
    const raw = await request.clone().text();
    if (options.setBody !== false && contentType.includes("application/json")) {
      const parsed = raw ? (JSON.parse(raw) as unknown) : {};
      const record =
        parsed && typeof parsed === "object" && !Array.isArray(parsed)
          ? (parsed as Record<string, unknown>)
          : {};
      bodyInit = JSON.stringify(tamperBody(record, options));
    } else {
      bodyInit = raw;
    }
  }

  return new Request(url.toString(), {
    method,
    headers,
    ...(bodyInit !== undefined ? { body: bodyInit } : {}),
  });
}

/** Shortcut helpers matching Prompt 5.5 (`tamper()` family). */
export const tamper = {
  path: tamperPath,
  query: tamperQuery,
  body: tamperBody,
  formData: tamperFormData,
  request: tamperRequest,
  campusId<T extends Record<string, unknown>>(body: T, campusId: string) {
    return tamperBody(body, { campusId });
  },
  studentId<T extends Record<string, unknown>>(body: T, studentId: string) {
    return tamperBody(body, { studentId });
  },
} as const;

/** Recursively find any occurrences of `forbiddenKeys` in an arbitrary JSON payload or row. */
export function findForbiddenKeys(
  payload: unknown,
  forbiddenKeys: readonly string[],
  prefix = "",
): string[] {
  if (!payload || typeof payload !== "object" || forbiddenKeys.length === 0) {
    return [];
  }
  const forbidden = new Set(forbiddenKeys);
  const hits: string[] = [];

  if (Array.isArray(payload)) {
    for (let i = 0; i < payload.length; i += 1) {
      hits.push(...findForbiddenKeys(payload[i], forbiddenKeys, `${prefix}[${i}]`));
    }
    return hits;
  }

  for (const [key, value] of Object.entries(payload)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (forbidden.has(key)) {
      hits.push(path);
    }
    if (value && typeof value === "object") {
      hits.push(...findForbiddenKeys(value, forbiddenKeys, path));
    }
  }
  return hits;
}

/** Throw an informative assertion error if any key in `forbiddenKeys` appears in `payload`. */
export function assertNoForbiddenKeys(
  payload: unknown,
  forbiddenKeys: readonly string[] | undefined,
  context: string,
): void {
  if (!forbiddenKeys || forbiddenKeys.length === 0) return;
  const hits = findForbiddenKeys(payload, forbiddenKeys);
  if (hits.length > 0) {
    throw new Error(`Forbidden payload keys exposed in ${context}: ${hits.join(", ")}`);
  }
}
