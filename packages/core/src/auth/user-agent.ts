// Human-readable device summary for the session list (Prompt 6.4). Heuristic and dependency-free:
// it only labels a session for the owner ("Chrome on macOS"); it is never used for security decisions.

export interface UserAgentSummary {
  readonly browser: string;
  readonly os: string;
  readonly mobile: boolean;
  /** e.g. "Chrome on macOS" or "Unknown device". */
  readonly label: string;
}

const MAX_UA_LENGTH = 512;

function detectBrowser(ua: string): string {
  // Order matters: Edge and Opera include "Chrome"; Chrome includes "Safari".
  if (/\bEdg(e|A|iOS)?\//.test(ua)) return "Edge";
  if (/\b(OPR|Opera)\//.test(ua)) return "Opera";
  if (/\bSamsungBrowser\//.test(ua)) return "Samsung Internet";
  if (/\b(Firefox|FxiOS)\//.test(ua)) return "Firefox";
  if (/\b(Chrome|CriOS|Chromium)\//.test(ua)) return "Chrome";
  if (/\bVersion\/[\d.]+.*Safari\//.test(ua)) return "Safari";
  return "";
}

function detectOs(ua: string): string {
  if (/\b(iPhone|iPad|iPod)\b/.test(ua)) return "iOS";
  if (/\bAndroid\b/.test(ua)) return "Android";
  if (/\bWindows NT\b/.test(ua)) return "Windows";
  if (/\bCrOS\b/.test(ua)) return "ChromeOS";
  if (/\bMac OS X\b|\bMacintosh\b/.test(ua)) return "macOS";
  if (/\bLinux\b/.test(ua)) return "Linux";
  return "";
}

export function summarizeUserAgent(userAgent: string | null | undefined): UserAgentSummary {
  const ua = (userAgent ?? "").slice(0, MAX_UA_LENGTH);
  const browser = detectBrowser(ua);
  const os = detectOs(ua);
  const mobile = /\bMobi(le)?\b|\biPhone\b|\bAndroid\b.*\bMobile\b/.test(ua);
  let label: string;
  if (browser && os) label = `${browser} on ${os}`;
  else if (browser || os) label = browser || os;
  else label = "Unknown device";
  return { browser, os, mobile, label };
}
