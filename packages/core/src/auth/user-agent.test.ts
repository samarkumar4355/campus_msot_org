import { describe, expect, it } from "vitest";

import { summarizeUserAgent } from "./user-agent";

const UA = {
  chromeMac:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  safariIphone:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
  firefoxWindows:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0",
  edgeWindows:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
  chromeAndroid:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  samsung:
    "Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36",
  operaLinux:
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 OPR/115.0.0.0",
  chromeIosCriOS:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1",
  chromeOs:
    "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
};

describe("summarizeUserAgent", () => {
  it.each([
    [UA.chromeMac, "Chrome on macOS", false],
    [UA.safariIphone, "Safari on iOS", true],
    [UA.firefoxWindows, "Firefox on Windows", false],
    [UA.edgeWindows, "Edge on Windows", false],
    [UA.chromeAndroid, "Chrome on Android", true],
    [UA.samsung, "Samsung Internet on Android", true],
    [UA.operaLinux, "Opera on Linux", false],
    [UA.chromeIosCriOS, "Chrome on iOS", true],
    [UA.chromeOs, "Chrome on ChromeOS", false],
  ])("labels %s", (ua, label, mobile) => {
    const summary = summarizeUserAgent(ua);
    expect(summary.label).toBe(label);
    expect(summary.mobile).toBe(mobile);
  });

  it("falls back for missing, empty or unrecognised agents", () => {
    expect(summarizeUserAgent(null).label).toBe("Unknown device");
    expect(summarizeUserAgent(undefined).label).toBe("Unknown device");
    expect(summarizeUserAgent("").label).toBe("Unknown device");
    expect(summarizeUserAgent("curl/8.7.1").label).toBe("Unknown device");
    expect(summarizeUserAgent("Mozilla/5.0 (X11; Linux x86_64)").label).toBe("Linux");
  });

  it("bounds the work on very long input", () => {
    const long = `${"A".repeat(10_000)} Firefox/133.0`;
    expect(summarizeUserAgent(long).label).toBe("Unknown device");
  });
});
