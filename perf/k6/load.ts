import { check } from "k6";
import http from "k6/http";
import { Trend } from "k6/metrics";

import type { Options } from "k6/options";

interface Context {
  readonly baseURL: string;
  readonly hqCookie: string;
  readonly memberCookie: string;
  readonly expectedRows: number;
}
const context = JSON.parse(open(__ENV.CONTEXT_FILE ?? "")) as Context;
const workload = __ENV.WORKLOAD;
if (!["leaderboard", "directory", "csv"].includes(workload ?? ""))
  throw new Error("Choose WORKLOAD leaderboard, directory or csv.");
const csv = workload === "csv";
const completedResponse = new Trend("completed_response_ms", true);
export const options: Options = {
  scenarios: {
    workload: csv
      ? { executor: "shared-iterations", vus: 1, iterations: 5, maxDuration: "2m" }
      : {
          executor: "constant-arrival-rate",
          rate: 50,
          timeUnit: "1s",
          duration: "60s",
          preAllocatedVUs: 50,
          maxVUs: 200,
        },
  },
  maxRedirects: 0,
  thresholds: {
    checks: ["rate==1"],
    http_req_failed: ["rate==0"],
    ...(csv ? { completed_response_ms: ["max<10000"] } : { dropped_iterations: ["count==0"] }),
    ...(workload === "leaderboard" ? { completed_response_ms: ["p(95)<300"] } : {}),
  },
};

export default function run(): void {
  const path = csv
    ? "/api/v1/exports/students.csv"
    : workload === "leaderboard"
      ? "/hq/rankings/codeforces"
      : "/app/students?q=TypeScript";
  const response = http.get(`${context.baseURL}${path}`, {
    headers: { Cookie: workload === "directory" ? context.memberCookie : context.hqCookie },
    tags: { name: workload ?? "unknown" },
    timeout: "30s",
  });
  completedResponse.add(response.timings.duration);
  const body = typeof response.body === "string" ? response.body : "";
  const text = body.replace(/<!--[\s\S]*?-->/g, "");
  check(response, {
    "authorized successful response": (value) => value.status === 200,
    "expected complete content": () =>
      csv
        ? body.trimEnd().split(/\r?\n/).length === context.expectedRows + 1
        : body.includes(
            workload === "leaderboard" ? "Programming rankings" : "Browse verified active students",
          ),
    "private response": (value) => String(value.headers["Cache-Control"]).includes("private"),
    "nonempty correctly sized fixture": () =>
      csv ||
      (workload === "leaderboard"
        ? text.includes(`${context.expectedRows} active students`)
        : text.includes("DEMO Student")),
  });
}
