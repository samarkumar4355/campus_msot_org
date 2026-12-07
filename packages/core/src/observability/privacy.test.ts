import { expect, it } from "vitest";

import { scrubSentryEvent } from "./privacy";

it("removes personal data from exception names, stack locals, filenames and arbitrary fields", () => {
  const event = scrubSentryEvent({
    type: undefined,
    user: { email: "DEMO-private@example.test" },
    request: {
      url: "https://example.test/?password=DEMO-private",
      cookies: { session: "DEMO-private" },
    },
    exception: {
      values: [
        {
          type: "DEMO-private",
          value: "DEMO-private",
          stacktrace: {
            frames: [
              {
                filename: "/Users/DEMO-private/node_modules/library/index.js",
                function: "DEMO-private",
                vars: { name: "DEMO-private" },
              },
              { filename: "https://example.test/DEMO-private.js" },
              {
                filename: "https://example.test/_next/static/chunks/abc.js?password=DEMO-private",
                lineno: 12,
                colno: 9,
              },
            ],
          },
        },
      ],
    },
  });
  expect(JSON.stringify(event)).not.toContain("DEMO-private");
  expect(event.exception?.values?.[0]?.stacktrace?.frames?.[2]).toMatchObject({
    filename: "/_next/static/chunks/abc.js",
    lineno: 12,
    colno: 9,
  });
});
