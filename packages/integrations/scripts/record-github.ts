import { writeFileSync } from "node:fs";

import { GithubAdapter } from "../src/github";

const logins = ["rishav-raj-genx", "Divyanshgupta2580"];
const requests: {
  query: string;
  variables: Readonly<Record<string, unknown>>;
  response: unknown;
}[] = [];
const adapter = new GithubAdapter({
  record: (query, variables, response) => requests.push({ query, variables, response }),
});
const results = [];
for (const login of logins) {
  const result = await adapter.sync(login, { signal: AbortSignal.timeout(180_000) });
  if (!result.ok) {
    process.stdout.write(JSON.stringify({ login, error: result.error.code }) + "\n");
    process.exitCode = 1;
    break;
  }
  const evidence = {
    login: result.data.login,
    githubUserId: result.data.githubUserId,
    prs: result.data.prs.length,
    contributions365d: result.data.contributions365d,
    restrictedContributions365d: result.data.restrictedContributions365d,
    asOf: result.data.fetchedAt.toISOString(),
  };
  results.push(evidence);
  process.stdout.write(JSON.stringify(evidence) + "\n");
}
if (results.length === logins.length)
  writeFileSync(
    new URL("../src/github/fixtures/live.json", import.meta.url),
    JSON.stringify(
      {
        source: "https://api.github.com/graphql",
        approvedAccounts: logins,
        recordedAt: new Date().toISOString(),
        requests,
        results,
      },
      null,
      2,
    ) + "\n",
  );
