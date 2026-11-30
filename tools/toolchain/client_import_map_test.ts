/**
 * The generated `import-map.json` and `templates/check.deno.json` (M07 §4.2, §6.4, §10.4): every
 * package export with its subpaths, no test-only dependency, both committed files current.
 *
 * Needs --allow-read.
 *
 * @module
 */

import { assert, assertEquals, assertFalse } from "@std/assert";
import {
  buildClientImportMaps,
  canonicalJson,
  globToRegExp,
  IMPORT_MAP_OUTPUT,
  importSpecifiers,
  readEngineFileGlobs,
  REPOSITORY_ROOT,
  rootKeyFor,
  syncClientImportMaps,
  TEMPLATE_CHECK_CONFIG_OUTPUT,
  TEST_ONLY_DEPENDENCIES,
} from "./client_import_map.ts";

const built = await buildClientImportMaps();

Deno.test("every package export appears, subpaths included", async () => {
  const expected: string[] = [];
  for await (const entry of Deno.readDir(new URL("packages/", REPOSITORY_ROOT))) {
    if (!entry.isDirectory) continue;
    const config = JSON.parse(
      await Deno.readTextFile(new URL(`packages/${entry.name}/deno.json`, REPOSITORY_ROOT)),
    );
    const subpaths = typeof config.exports === "string" ? ["."] : Object.keys(config.exports);
    for (const subpath of subpaths) {
      expected.push(subpath === "." ? config.name : `${config.name}${subpath.slice(1)}`);
    }
  }
  assertEquals(Object.keys(built.importMap.engine).sort(), expected.sort());
  assertEquals(built.importMap.engine["@toyart/engine/vite"], "./.toyart/engine/engine/vite.ts");
  assertEquals(
    built.importMap.engine["@toyart/engine/preact"],
    "./.toyart/engine/engine/preact.ts",
  );
});

Deno.test("dependencies are exact root pins, sorted, with vite and no test-only entry", async () => {
  const root = JSON.parse(await Deno.readTextFile(new URL("deno.json", REPOSITORY_ROOT)));
  const { dependencies } = built.importMap;
  const keys = Object.keys(dependencies);
  assertEquals(keys, [...keys].sort());
  for (const key of keys) assertEquals(dependencies[key], root.imports[key], key);
  for (const key of ["vite", "@deno/vite-plugin", "three", "preact"]) assert(key in dependencies);
  for (const key of TEST_ONLY_DEPENDENCIES) assertFalse(key in dependencies, key);
  assertEquals(built.importMap.compilerOptions, {
    jsx: root.compilerOptions.jsx,
    jsxImportSource: root.compilerOptions.jsxImportSource,
  });
});

Deno.test("the template check config maps @toyart/* into packages/", () => {
  const imports = built.checkConfig.imports as Record<string, string>;
  assertEquals(imports["@toyart/engine"], "../packages/engine/mod.ts");
  assertEquals(imports["three"], built.importMap.dependencies["three"]);
  for (const key of Object.keys(built.importMap.engine)) assert(key in imports, key);
});

Deno.test("the committed import-map.json and templates/check.deno.json are current", async () => {
  assertEquals(
    await Deno.readTextFile(new URL(IMPORT_MAP_OUTPUT, REPOSITORY_ROOT)),
    canonicalJson(built.importMap),
  );
  assertEquals(await syncClientImportMaps({ check: true }), [], TEMPLATE_CHECK_CONFIG_OUTPUT);
});

Deno.test("globToRegExp follows MSBuild ** and * rules", () => {
  assert(globToRegExp("**/*.ts").test("core/mod.ts"));
  assert(globToRegExp("**/*.ts").test("mod.ts"));
  assertFalse(globToRegExp("**/*.ts").test("core/mod.tsx"));
  assert(globToRegExp("**/tests/**").test("core/tests/a/b.ts"));
  assertFalse(globToRegExp("**/tests/**").test("core/tests_x/b.ts"));
  assert(globToRegExp("**/bench_*.ts").test("a/bench_x.ts"));
  assertFalse(globToRegExp("**/*_test.ts").test("a/b_test.tsx"));
});

Deno.test("readEngineFileGlobs strips the source root", () => {
  const globs = readEngineFileGlobs(
    '<EngineFile Include="$(EngineSourceRoot)**/*.ts;$(EngineSourceRoot)**/*.tsx" Exclude="$(EngineSourceRoot)**/*_test.ts" />',
  );
  assertEquals(globs, { include: ["**/*.ts", "**/*.tsx"], exclude: ["**/*_test.ts"] });
});

Deno.test("importSpecifiers finds static, re-export, side-effect and dynamic imports", () => {
  const source = [
    'import { a, type B } from "./a.ts";',
    "import type {",
    "  C,",
    '} from "../c.ts";',
    'export * from "three/webgpu";',
    'import "./side.ts";',
    'const m = await import("@dimforge/rapier3d-compat");',
    ' * import { notCode } from "./doc.ts";',
    'const text = "import x from y";',
  ].join("\n");
  assertEquals(importSpecifiers(source).sort(), [
    "../c.ts",
    "./a.ts",
    "./side.ts",
    "@dimforge/rapier3d-compat",
    "three/webgpu",
  ]);
});

Deno.test("rootKeyFor resolves subpaths to the longest root key", () => {
  const imports = { "three": "npm:three@1", "@preact/signals": "npm:@preact/signals@2" };
  assertEquals(rootKeyFor("three/addons/x.js", imports), "three");
  assertEquals(rootKeyFor("@preact/signals", imports), "@preact/signals");
  assertEquals(rootKeyFor("threejs", imports), null);
});
