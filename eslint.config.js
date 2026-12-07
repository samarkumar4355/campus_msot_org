// Root ESLint config: one lint pass over the whole workspace (`pnpm lint`).
import { defineConfig } from "eslint/config";
import globals from "globals";

import { base, nextjs } from "@campus-msot/config/eslint";

export default defineConfig(
  base({ tsconfigRootDir: import.meta.dirname }),
  nextjs({ rootDir: "apps/web" }),
  {
    name: "campus-msot/web-dal-boundary",
    files: ["apps/web/**/*.{js,jsx,mjs,ts,tsx,mts,cts}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@campus-msot/db", "@campus-msot/db/*", "**/packages/db/**"],
              message: "apps/web must access data only through @campus-msot/core/dal.",
            },
          ],
        },
      ],
    },
  },
  {
    name: "campus-msot/node-scripts",
    files: [
      "scripts/**/*.mjs",
      "apps/worker/**/*.{js,ts}",
      "**/*.config.{js,mjs,ts}",
      "eslint.config.js",
    ],
    languageOptions: { globals: globals.node },
  },
);
