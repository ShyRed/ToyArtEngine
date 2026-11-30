/**
 * Client Sync (M07 §4, §10.4): the copy, the Engine Stamp, idempotence and the Managed Imports
 * rules, on a fake package and client in a temp folder.
 *
 * Needs --allow-read --allow-write.
 *
 * @module
 */

import { assert, assertEquals, assertRejects, assertStringIncludes } from "@std/assert";
import {
  applyManagedImports,
  type PackageImportMap,
  parseClientSyncArguments,
  syncClient,
} from "./client_sync.ts";
import { ToolchainError } from "./toolchain_errors.ts";

const IMPORT_MAP: PackageImportMap = {
  formatVersion: 1,
  engine: {
    "@toyart/engine": "./.toyart/engine/engine/mod.ts",
    "@toyart/core": "./.toyart/engine/core/mod.ts",
    "@toyart/engine/vite": "./.toyart/engine/engine/vite.ts",
  },
  dependencies: { "three": "npm:three@0.187.0", "vite": "npm:vite@8.3.8" },
  compilerOptions: { jsx: "react-jsx", jsxImportSource: "preact" },
};

interface Fixture {
  readonly root: string;
  readonly packageRoot: string;
  readonly client: string;
}

/** A package with two engine files and a client with a Game key. */
async function makeFixture(denoJson?: string): Promise<Fixture> {
  const root = await Deno.makeTempDir({ prefix: "toyart_client_sync_" });
  const packageRoot = `${root}/package`;
  const client = `${root}/client`;
  await Deno.mkdir(`${packageRoot}/engine/core/src`, { recursive: true });
  await Deno.writeTextFile(`${packageRoot}/engine/core/mod.ts`, "export * from './src/a.ts';\n");
  await Deno.writeTextFile(`${packageRoot}/engine/core/src/a.ts`, "export const a = 1;\n");
  await Deno.writeTextFile(`${packageRoot}/import-map.json`, JSON.stringify(IMPORT_MAP));
  await Deno.mkdir(client, { recursive: true });
  await Deno.writeTextFile(
    `${client}/deno.json`,
    denoJson ?? `${JSON.stringify({ imports: { "game/": "./src/" } }, null, 2)}\n`,
  );
  return { root, packageRoot, client };
}

async function withFixture(
  run: (fixture: Fixture) => Promise<void>,
  denoJson?: string,
): Promise<void> {
  const fixture = await makeFixture(denoJson);
  try {
    await run(fixture);
  } finally {
    await Deno.remove(fixture.root, { recursive: true });
  }
}

function sync(fixture: Fixture, version = "0.1.0") {
  return syncClient({ packageRoot: fixture.packageRoot, clientDirectory: fixture.client, version });
}

/** Path → mtime of every file below `folder`. */
async function mtimes(folder: string): Promise<Map<string, number>> {
  const result = new Map<string, number>();
  for await (const entry of Deno.readDir(folder)) {
    const path = `${folder}/${entry.name}`;
    if (entry.isDirectory) {
      for (const [inner, time] of await mtimes(path)) result.set(inner, time);
    } else {
      result.set(path, (await Deno.stat(path)).mtime?.getTime() ?? 0);
    }
  }
  return result;
}

async function exists(path: string): Promise<boolean> {
  try {
    await Deno.stat(path);
    return true;
  } catch {
    return false;
  }
}

Deno.test("the first sync copies the engine, rewrites deno.json and writes the stamp", async () => {
  await withFixture(async (fixture) => {
    const result = await sync(fixture);
    assertEquals(result.copiedFiles, 2);
    assertEquals(result.managedImports, 5);
    assertEquals(result.changedImports, [
      "@toyart/core",
      "@toyart/engine",
      "@toyart/engine/vite",
      "three",
      "vite",
    ]);
    assertEquals(
      await Deno.readTextFile(`${fixture.client}/.toyart/engine/core/src/a.ts`),
      "export const a = 1;\n",
    );
    assertEquals(await Deno.readTextFile(`${fixture.client}/.toyart/engine.stamp`), "0.1.0\n");
    const denoJson = JSON.parse(await Deno.readTextFile(`${fixture.client}/deno.json`));
    assertEquals(denoJson.imports["@toyart/core"], "./.toyart/engine/core/mod.ts");
    assertEquals(denoJson.imports["game/"], "./src/");
  });
});

Deno.test("an equal stamp writes nothing", async () => {
  await withFixture(async (fixture) => {
    await sync(fixture);
    const before = await mtimes(fixture.client);
    await new Promise((resolve) => setTimeout(resolve, 20));
    const result = await sync(fixture);
    assertEquals(result, { copiedFiles: 0, managedImports: 0, changedImports: [] });
    assertEquals(await mtimes(fixture.client), before);
  });
});

Deno.test("a changed version replaces the engine folder completely", async () => {
  await withFixture(async (fixture) => {
    await sync(fixture);
    await Deno.remove(`${fixture.packageRoot}/engine/core/src/a.ts`);
    await Deno.writeTextFile(`${fixture.packageRoot}/engine/core/mod.ts`, "export {};\n");
    const result = await sync(fixture, "0.2.0");
    assertEquals(result.copiedFiles, 1);
    assertEquals(result.changedImports, []);
    assert(!(await exists(`${fixture.client}/.toyart/engine/core/src/a.ts`)));
    assertEquals(await Deno.readTextFile(`${fixture.client}/.toyart/engine.stamp`), "0.2.0\n");
  });
});

Deno.test("copies of read-only package files are writable", async () => {
  await withFixture(async (fixture) => {
    const source = `${fixture.packageRoot}/engine/core/mod.ts`;
    try {
      await Deno.chmod(source, 0o444);
    } catch {
      return; // No read-only attribute on this platform's temp folder.
    }
    try {
      await sync(fixture);
      const copy = `${fixture.client}/.toyart/engine/core/mod.ts`;
      await Deno.writeTextFile(copy, "export {};\n");
      await sync(fixture, "0.2.0"); // Deleting the old copy must work, too.
      assertEquals(await Deno.readTextFile(copy), "export * from './src/a.ts';\n");
    } finally {
      await Deno.chmod(source, 0o644);
    }
  });
});

Deno.test("JSONC deno.json is accepted", async () => {
  const jsonc = '{\n  // my Game\n  "imports": { "game/": "./src/", },\n}\n';
  await withFixture(async (fixture) => {
    await sync(fixture);
    const denoJson = JSON.parse(await Deno.readTextFile(`${fixture.client}/deno.json`));
    assertEquals(denoJson.imports["game/"], "./src/");
  }, jsonc);
});

Deno.test("an unparseable deno.json fails with TAE9705, line and column, and no stamp", async () => {
  await withFixture(async (fixture) => {
    const error = await assertRejects(() => sync(fixture), ToolchainError);
    assertEquals(error.code, "TAE9705");
    assertStringIncludes(error.message, "deno.json");
    assertStringIncludes(error.message, "line 3, column 3");
    assert(!(await exists(`${fixture.client}/.toyart/engine.stamp`)));
    assert(!(await exists(`${fixture.client}/.toyart/engine`)));
  }, '{\n  "imports": {}\n  "tasks": {}\n}\n');
});

Deno.test("a missing client deno.json fails with TAE9705 naming the read step", async () => {
  await withFixture(async (fixture) => {
    await Deno.remove(`${fixture.client}/deno.json`);
    const error = await assertRejects(() => sync(fixture), ToolchainError);
    assertEquals(error.code, "TAE9705");
    assertStringIncludes(error.message, "Could not read");
  });
});

Deno.test("applyManagedImports: managed keys first and sorted, Game keys kept in order", () => {
  const current = JSON.stringify({
    tasks: { dev: "x" },
    imports: {
      "zeta": "./z.ts",
      "@toyart/removed": "./.toyart/engine/removed/mod.ts",
      "three": "npm:three@0.100.0",
      "alpha": "./a.ts",
      "@toyart/core": "./old.ts",
    },
    compilerOptions: { strict: true, jsx: "react", lib: ["dom"] },
    nodeModulesDir: "auto",
  });
  const next = JSON.parse(applyManagedImports(current, IMPORT_MAP));
  assertEquals(Object.keys(next), ["tasks", "imports", "compilerOptions", "nodeModulesDir"]);
  assertEquals(Object.entries(next.imports), [
    ["@toyart/core", "./.toyart/engine/core/mod.ts"],
    ["@toyart/engine", "./.toyart/engine/engine/mod.ts"],
    ["@toyart/engine/vite", "./.toyart/engine/engine/vite.ts"],
    ["three", "npm:three@0.187.0"],
    ["vite", "npm:vite@8.3.8"],
    ["zeta", "./z.ts"],
    ["alpha", "./a.ts"],
  ]);
  assertEquals(next.compilerOptions, {
    strict: true,
    jsx: "react-jsx",
    lib: ["dom"],
    jsxImportSource: "preact",
  });
  assertEquals(next.tasks, { dev: "x" });
});

Deno.test("applyManagedImports adds imports and compilerOptions when missing", () => {
  const next = JSON.parse(applyManagedImports('{ "tasks": {} }', IMPORT_MAP));
  assertEquals(Object.keys(next.imports).length, 5);
  assertEquals(next.compilerOptions, { jsx: "react-jsx", jsxImportSource: "preact" });
});

Deno.test("applyManagedImports output is stable and formatted like deno fmt", () => {
  const once = applyManagedImports('{"imports":{"a":"./a.ts"}}', IMPORT_MAP);
  assertEquals(applyManagedImports(once, IMPORT_MAP), once);
  assert(once.endsWith("}\n"));
  assert(!once.includes("\r"));
  assertStringIncludes(once, '\n  "imports": {\n    "@toyart/core"');
});

Deno.test("parseClientSyncArguments reads the three flags", () => {
  assertEquals(
    parseClientSyncArguments(["--package", "p", "--client", "c", "--version", "1.0.0"]),
    { packageRoot: "p", clientDirectory: "c", version: "1.0.0" },
  );
  assertEquals(parseClientSyncArguments(["--package", "p", "--client", "c"]), null);
});
