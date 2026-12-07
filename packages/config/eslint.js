// Shared ESLint flat-config preset for the Campus MSOT workspace.
// Consumed by the root `eslint.config.js`; app-specific rules (e.g. Next.js) are layered on there.
import js from "@eslint/js";
import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import { createNodeResolver, importX } from "eslint-plugin-import-x";
import tseslint from "typescript-eslint";

/** Build output, caches and generated files that are never linted. */
export const ignores = [
  "**/node_modules/**",
  "**/.next/**",
  "**/out/**",
  "**/dist/**",
  "**/build/**",
  "**/coverage/**",
  "**/playwright-report/**",
  "**/test-results/**",
  "**/next-env.d.ts",
];

/**
 * @param {{ tsconfigRootDir: string }} options
 *   `tsconfigRootDir`: absolute path of the workspace root, used by typed linting.
 * @returns {import("eslint").Linter.Config[]}
 */
export function base({ tsconfigRootDir }) {
  return [
    { name: "campus-msot/ignores", ignores },

    { name: "campus-msot/js-recommended", ...js.configs.recommended },

    // Type-aware TypeScript rules. Each package's nearest tsconfig.json is found by the project service.
    ...tseslint.configs.recommendedTypeChecked.map((config) => ({
      ...config,
      files: ["**/*.{ts,tsx,mts,cts}"],
    })),
    {
      name: "campus-msot/typescript",
      files: ["**/*.{ts,tsx,mts,cts}"],
      languageOptions: {
        parserOptions: { projectService: true, tsconfigRootDir },
      },
      rules: {
        "@typescript-eslint/consistent-type-imports": [
          "error",
          { prefer: "type-imports", fixStyle: "inline-type-imports" },
        ],
        "@typescript-eslint/no-unused-vars": [
          "error",
          { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_" },
        ],
        "@typescript-eslint/switch-exhaustiveness-check": [
          "error",
          { considerDefaultExhaustiveForUnions: true, requireDefaultForNonUnion: true },
        ],
        "@typescript-eslint/no-floating-promises": "error",
        "@typescript-eslint/no-misused-promises": "error",
      },
    },

    // Import hygiene. Rules are chosen so they do not duplicate TypeScript's own resolution checks.
    {
      name: "campus-msot/imports",
      files: ["**/*.{js,mjs,cjs,ts,tsx,mts,cts}"],
      plugins: { "import-x": importX },
      settings: {
        "import-x/internal-regex": "^@campus-msot/",
        "import-x/resolver-next": [
          createNodeResolver({
            extensions: [".ts", ".tsx", ".mts", ".cts", ".js", ".mjs", ".cjs"],
          }),
        ],
      },
      rules: {
        "import-x/first": "error",
        "import-x/newline-after-import": "error",
        "import-x/no-duplicates": "error",
        "import-x/no-mutable-exports": "error",
        "import-x/no-self-import": "error",
        "import-x/order": [
          "error",
          {
            groups: ["builtin", "external", "internal", ["parent", "sibling", "index"], "type"],
            "newlines-between": "always",
            alphabetize: { order: "asc", caseInsensitive: true },
          },
        ],
      },
    },

    // Plain JS config files (eslint.config.js, prettier.js, …) are not part of any tsconfig.
    {
      name: "campus-msot/js-files",
      files: ["**/*.{js,mjs,cjs}"],
      languageOptions: { sourceType: "module", ecmaVersion: "latest" },
      rules: {
        "no-unused-vars": [
          "error",
          { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_" },
        ],
      },
    },
  ];
}

/**
 * Next.js rules (react, react-hooks, jsx-a11y, @next/next with Core Web Vitals) for one app folder.
 *
 * Adjustments to `eslint-config-next/core-web-vitals`:
 * - its `next/typescript` entry is dropped: `base()` already applies typescript-eslint (type-aware),
 *   and registering a second copy of the plugin would conflict;
 * - its parser is dropped so the typescript-eslint parser from `base()` stays in charge of TS files;
 * - its global ignores are dropped (covered by `ignores` above);
 * - every entry is scoped to `rootDir`.
 *
 * @param {{ rootDir: string }} options  App folder relative to the workspace root, e.g. "apps/web".
 * @returns {import("eslint").Linter.Config[]}
 */
export function nextjs({ rootDir }) {
  const dir = rootDir.replace(/\/+$/, "");
  return nextCoreWebVitals
    .filter((config) => config.name !== "next/typescript" && config.name !== undefined)
    .map((config) => {
      const { languageOptions = {}, ...rest } = config;
      const { parser: _parser, ...keptLanguageOptions } = languageOptions;
      return {
        ...rest,
        name: `campus-msot/${config.name ?? "next"}`,
        files: [`${dir}/**/*.{js,jsx,mjs,ts,tsx,mts,cts}`],
        languageOptions: keptLanguageOptions,
        settings: { ...rest.settings, next: { rootDir: `${dir}/` } },
      };
    });
}
