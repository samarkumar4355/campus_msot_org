import { writeFileSync } from "node:fs";

import { CodeforcesAdapter } from "../src/codeforces/index";

const handles = ["tourist", "MikeMirzayanov"];
const requests: {
  method: string;
  parameters: Readonly<Record<string, string>>;
  response: unknown;
}[] = [];
const adapter = new CodeforcesAdapter({
  record: (method, parameters, response) => {
    requests.push({ method, parameters, response });
  },
});
const signal = AbortSignal.timeout(15 * 60_000);
const startedAt = new Date().toISOString();
const users = await adapter.users(handles, signal);
const results: Record<string, unknown> = {};
let succeeded = true;
for (const handle of handles) {
  const user = users.get(handle.toLowerCase());
  if (!user || "ok" in user) {
    results[handle] = user ?? { ok: false, error: "missing_response" };
    succeeded = false;
  } else {
    const outcome = await adapter.detail(
      handle,
      user,
      { lastSubmissionId: null, acceptedProblems: [] },
      signal,
    );
    results[handle] = outcome.result;
    if (!outcome.result.ok) succeeded = false;
  }
  process.stdout.write(
    `${JSON.stringify({ handle, result: results[handle], recordedRequests: requests.length })}\n`,
  );
}
const fixture = {
  startedAt,
  finishedAt: new Date().toISOString(),
  source: "https://codeforces.com/api",
  handles,
  requests,
  results,
  succeeded,
};
// Record only successful live responses, stripped to contract fields by Zod. No fixture is
// manufactured when the network is unavailable; the run evidence still records the failure.
writeFileSync(
  new URL("../src/codeforces/fixtures/live.json", import.meta.url),
  `${JSON.stringify(fixture, null, 2)}\n`,
);
process.stdout.write(
  `${JSON.stringify({ startedAt, finishedAt: fixture.finishedAt, succeeded, recordedRequests: requests.length })}\n`,
);
if (!succeeded) process.exitCode = 1;
