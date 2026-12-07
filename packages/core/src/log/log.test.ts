import { describe, expect, it } from "vitest";

import { createLogger, isSensitiveKey, REDACTED, redact } from "./index";

function captureLogger(level: "info" | "debug" = "info") {
  const lines: Record<string, unknown>[] = [];
  const destination = {
    write(chunk: string) {
      lines.push(JSON.parse(chunk) as Record<string, unknown>);
    },
  };
  return { logger: createLogger({ name: "test", level, destination }), lines };
}

describe("isSensitiveKey", () => {
  it.each([
    "password",
    "passwordHash",
    "token",
    "accessToken",
    "refresh_token",
    "secret",
    "client_secret",
    "authorization",
    "Authorization",
    "cookie",
    "Set-Cookie",
  ])("treats %s as sensitive", (key) => {
    expect(isSensitiveKey(key)).toBe(true);
  });

  it.each(["email", "userId", "campus", "status", "path"])("leaves %s alone", (key) => {
    expect(isSensitiveKey(key)).toBe(false);
  });
});

describe("redact", () => {
  it("redacts nested objects and arrays without mutating the input", () => {
    const input = {
      user: { id: "u1", password: "hunter2" },
      headers: { Authorization: "Bearer abc", cookie: "sid=xyz", accept: "json" },
      attempts: [{ token: "t1" }, { token: "t2", ok: true }],
    };
    expect(redact(input)).toEqual({
      user: { id: "u1", password: REDACTED },
      headers: { Authorization: REDACTED, cookie: REDACTED, accept: "json" },
      attempts: [{ token: REDACTED }, { token: REDACTED, ok: true }],
    });
    expect(input.user.password).toBe("hunter2");
  });

  it("survives circular references", () => {
    const a: Record<string, unknown> = { secret: "s" };
    a.self = a;
    expect(redact(a)).toEqual({ secret: REDACTED, self: "[Circular]" });
  });
});

describe("createLogger", () => {
  it("writes structured JSON with redacted secrets", () => {
    const { logger, lines } = captureLogger();
    logger.info(
      { route: "/login", body: { email: "a@b.test", password: "pw" }, apiToken: "tok" },
      "login attempt",
    );
    expect(lines).toHaveLength(1);
    const [line] = lines;
    expect(line).toMatchObject({
      level: "info",
      name: "test",
      msg: "login attempt",
      route: "/login",
      body: { email: REDACTED, password: REDACTED },
      apiToken: REDACTED,
    });
    expect(typeof line?.time).toBe("string");
    expect(JSON.stringify(lines)).not.toMatch(/"pw"|"tok"/);
  });

  it("redacts child-logger bindings too", () => {
    const { logger, lines } = captureLogger();
    const child = logger.child({ requestId: "r1", sessionToken: "abc" });
    child.info("hello");
    child.child({ cookie: "sid=1", step: 2 }).info("nested");
    expect(lines[0]).toMatchObject({ requestId: "r1", sessionToken: REDACTED });
    expect(lines[1]).toMatchObject({
      requestId: "r1",
      sessionToken: REDACTED,
      cookie: REDACTED,
      step: 2,
    });
    expect(JSON.stringify(lines)).not.toMatch(/abc|sid=1/);
  });

  it("respects the log level", () => {
    const { logger, lines } = captureLogger("info");
    logger.debug("hidden");
    logger.warn("shown");
    expect(lines.map((l) => l.msg)).toEqual(["shown"]);
  });
});

describe("privacy log capture", () => {
  it("scrubs personal fields, messages, error stacks and child bindings while audit redaction preserves field diffs", () => {
    const { logger, lines } = captureLogger();
    const email = "demoprivate@students.mirai.test";
    const password = "DEMO-PRIVATE-PASSWORD";
    logger.child({ fullName: "DEMO PRIVATE NAME", officialEmail: email }).error(
      {
        err: new Error(`Failed for ${email} at 203.0.113.9 and 2001:db8::42`),
        phone: "9999999999",
        privateNote: "DEMO PRIVATE XSS NOTE",
        contact: "DEMO PRIVATE CONTACT",
        password,
      },
      `Request ${email} token=DEMO-PRIVATE-TOKEN Bearer DEMO-PRIVATE-BEARER`,
    );
    logger.info("Account %s", email);
    logger.error(
      new Error("Failed query: insert into student values (...)\nparams: DEMO PRIVATE SQL NAME"),
      "database error",
    );
    const captured = JSON.stringify(lines);
    for (const marker of [
      email,
      password,
      "DEMO PRIVATE NAME",
      "DEMO PRIVATE XSS NOTE",
      "DEMO PRIVATE CONTACT",
      "DEMO PRIVATE SQL NAME",
      "9999999999",
      "203.0.113.9",
      "2001:db8::42",
      "DEMO-PRIVATE-TOKEN",
      "DEMO-PRIVATE-BEARER",
    ])
      expect(captured).not.toContain(marker);
    expect(redact({ fullName: "DEMO retained audit diff", email, password })).toEqual({
      fullName: "DEMO retained audit diff",
      email,
      password: REDACTED,
    });
  });
});
