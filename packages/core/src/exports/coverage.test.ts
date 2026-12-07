import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { ROUTE_MANIFEST } from "../authz/route-manifest";
import { NON_LIST_ROUTES, ROUTE_EXPORT_LISTS } from "./coverage";
import { getExportList, getRegisteredExportLists } from "./index";

const root = fileURLToPath(new URL("../../../../", import.meta.url));
const web = resolve(root, "apps/web/src");

function renderedMenus(file: string, visited = new Set<string>()): string[] {
  if (visited.has(file)) return [];
  visited.add(file);
  const text = readFileSync(file, "utf8");
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const menus: string[] = [];
  const variables = new Map<string, ts.Expression>();
  const imports = new Map<string, string>();
  function index(node: ts.Node): void {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer)
      variables.set(node.name.text, node.initializer);
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const target = node.moduleSpecifier.text;
      const bindings = node.importClause?.namedBindings;
      if (node.importClause?.name) imports.set(node.importClause.name.text, target);
      if (bindings && ts.isNamedImports(bindings))
        for (const binding of bindings.elements) imports.set(binding.name.text, target);
    }
    ts.forEachChild(node, index);
  }
  index(source);
  function expression(
    node: ts.Expression,
    env: ReadonlyMap<string, readonly string[]>,
    depth = 0,
  ): string[] {
    if (depth > 8) return ["*"];
    if (ts.isStringLiteralLike(node)) return [node.text];
    if (ts.isIdentifier(node)) {
      const values = env.get(node.text);
      if (values) return [...values];
      const variable = variables.get(node.text);
      return variable ? expression(variable, env, depth + 1) : ["*"];
    }
    if (ts.isConditionalExpression(node))
      return [
        ...expression(node.whenTrue, env, depth + 1),
        ...expression(node.whenFalse, env, depth + 1),
      ];
    if (ts.isTemplateExpression(node)) {
      let values = [node.head.text];
      for (const span of node.templateSpans)
        values = values.flatMap((prefix) =>
          expression(span.expression, env, depth + 1).map(
            (value) => prefix + value + span.literal.text,
          ),
        );
      return values;
    }
    return ["*"];
  }
  function visit(node: ts.Node, env: ReadonlyMap<string, readonly string[]>): void {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === "map" &&
      ts.isArrayLiteralExpression(node.expression.expression)
    ) {
      const callback = node.arguments[0];
      if (
        callback &&
        ts.isArrowFunction(callback) &&
        callback.parameters[0] &&
        ts.isIdentifier(callback.parameters[0].name)
      ) {
        const next = new Map(env);
        next.set(
          callback.parameters[0].name.text,
          node.expression.expression.elements.flatMap((element) =>
            ts.isExpression(element) ? expression(element, env) : [],
          ),
        );
        visit(callback.body, next);
        return;
      }
    }
    if (ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) {
      const name = node.tagName.getText(source);
      if (name === "ExportMenu") {
        const href = node.attributes.properties.find(
          (property) => ts.isJsxAttribute(property) && property.name.getText(source) === "csvHref",
        );
        if (href && ts.isJsxAttribute(href) && href.initializer) {
          const value = ts.isJsxExpression(href.initializer)
            ? href.initializer.expression
            : href.initializer;
          if (value) menus.push(...expression(value, env));
        }
      } else {
        const target = imports.get(name);
        if (target && (target.startsWith("@/") || target.startsWith("."))) {
          const base = target.startsWith("@/")
            ? resolve(web, target.slice(2))
            : resolve(dirname(file), target);
          const resolved = [`${base}.tsx`, `${base}.ts`, resolve(base, "index.tsx")].find(
            existsSync,
          );
          if (resolved) menus.push(...renderedMenus(resolved, visited));
        }
      }
    }
    ts.forEachChild(node, (child) => visit(child, env));
  }
  visit(source, new Map());
  return menus;
}

describe("Every admin/HQ list has CSV and PDF", () => {
  const routes = ROUTE_MANIFEST.filter((route) => route.zone === "admin" || route.zone === "hq");
  it("classifies every manifest route explicitly, without silently skipping new pages", () => {
    expect(Object.keys({ ...ROUTE_EXPORT_LISTS, ...NON_LIST_ROUTES }).sort()).toEqual(
      routes.map((route) => route.key).sort(),
    );
    for (const route of routes)
      expect(
        Boolean(route.exportLists) !== Boolean(NON_LIST_ROUTES[route.key]),
        route.pattern,
      ).toBe(true);
  });
  for (const route of routes.filter((route) => route.exportLists))
    it(`${route.pattern} offers both formats for every listed definition`, () => {
      expect(route.appFile).toBeTruthy();
      const menus = renderedMenus(resolve(web, "app", route.appFile!));
      expect(menus.length, route.pattern).toBeGreaterThan(0);
      for (const key of route.exportLists ?? []) {
        const list = getExportList(key);
        expect(list, `${route.pattern}: missing ${key}`).toBeDefined();
        expect(list?.formats).toEqual(["csv", "pdf"]);
        expect(typeof list?.runCsvExport).toBe("function");
        expect(typeof list?.preparePdf).toBe("function");
        expect(
          menus.some((menu) =>
            new RegExp(
              `^${menu
                .split("?")[0]!
                .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
                .replaceAll("*", "[^/]*")}$`,
            ).test(`/api/v1/exports/${key}.csv`),
          ),
          `${route.pattern}: no rendered ExportMenu for ${key}; ${menus.join(", ")}`,
        ).toBe(true);
      }
    });
  it("provides a list page/menu for every registered definition", () => {
    const covered = new Set(routes.flatMap((route) => route.exportLists ?? []));
    expect(
      getRegisteredExportLists()
        .filter((list) => !covered.has(list.key))
        .map((list) => list.key),
    ).toEqual([]);
  });
});
