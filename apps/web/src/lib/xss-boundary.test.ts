import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import ts from "typescript";
import { expect, it } from "vitest";

const root = fileURLToPath(new URL("../", import.meta.url));

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory()
      ? sourceFiles(path)
      : /\.tsx?$/.test(path) && !/\.test\.tsx?$/.test(path)
        ? [path]
        : [];
  });
}

it("keeps every application free-text field on React's escaped text/attribute paths, with one fixed nonce-bearing theme bootstrap", () => {
  const unsafe: string[] = [];
  const trusted: string[] = [];
  for (const file of sourceFiles(root)) {
    const source = ts.createSourceFile(
      file,
      readFileSync(file, "utf8"),
      ts.ScriptTarget.Latest,
      true,
      file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );
    function visit(node: ts.Node): void {
      if (
        ts.isJsxAttribute(node) &&
        ["dangerouslySetInnerHTML", "srcDoc"].includes(node.name.getText(source))
      ) {
        const path = relative(root, file);
        if (path === "app/layout.tsx" && /__html:\s*THEME_SCRIPT\b/.test(node.getText(source)))
          trusted.push(path);
        else unsafe.push(`${path}:${source.getLineAndCharacterOfPosition(node.pos).line + 1}`);
      }
      if (
        ts.isBinaryExpression(node) &&
        ts.isPropertyAccessExpression(node.left) &&
        ["innerHTML", "outerHTML"].includes(node.left.name.text)
      )
        unsafe.push(relative(root, file));
      if (
        ts.isNewExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === "Function"
      )
        unsafe.push(relative(root, file));
      if (ts.isCallExpression(node)) {
        const expression = node.expression;
        if (
          (ts.isIdentifier(expression) && ["eval", "Function"].includes(expression.text)) ||
          (ts.isPropertyAccessExpression(expression) &&
            (expression.name.text === "insertAdjacentHTML" ||
              (expression.expression.getText(source) === "document" &&
                expression.name.text === "write")))
        )
          unsafe.push(relative(root, file));
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
  }
  expect(unsafe).toEqual([]);
  expect(trusted).toEqual(["app/layout.tsx"]);
});
