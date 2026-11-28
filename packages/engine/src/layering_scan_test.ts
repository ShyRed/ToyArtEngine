/**
 * Layering rules checked by a source scan (M03 contract §16.4), for files the static graph of
 * `@toyart/engine` does not reach (`layering_test.ts` walks that graph):
 *
 * - no file in `packages/render/` (tests included) imports `@toyart/animation` or
 *   `@toyart/physics`, or a relative path into those packages: render reads their data by
 *   Component name or through injected seams (U10);
 * - `tools/visual/` imports nothing from `packages/` except `@toyart/style`'s OKLab helpers, and in
 *   tests `@toyart/render`'s `encodePng`;
 * - M04 §2, §17.7: no package source imports the import tooling (`@gltf-transform/*`,
 *   `meshoptimizer`, `ktx2-encoder`, `ktx-parse`, `draco3dgltf`, `ajv`; ajv only in tests); only
 *   `load_gltf_addons.ts` imports three's glTF loader addons, the meshopt decoder and
 *   `SkeletonUtils`; no import specifier under `packages/` or `apps/` contains `?`; `vite` only in
 *   `packages/assets/vite/` (re-exported only by `packages/engine/vite.ts`); `fileAssetSource`
 *   never appears in engine sources, the demo or an app's `main.ts`.
 * - M04 §2 (implementation note): only tests, benches and test support (`*_test.ts`, `*_bench.ts`,
 *   `*_benches.ts`, `bench_*.ts`, `*test_support.ts`, `*_kit.ts`, `*_fixture.ts`) of another
 *   package may import `@toyart/engine`; shipped sources keep the layering of §2.
 *
 * Needs --allow-read.
 *
 * @module
 */

import { assertEquals } from "@std/assert";

const repoRoot = new URL("../../../", import.meta.url);

/** `from "..."`, `import "..."` and `import("...")` specifiers of one source file. */
const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(?\s*)["']([^"']+)["']/g;

/** Every `.ts` file under `dir`. */
async function* sourceFiles(dir: URL): AsyncGenerator<URL> {
  for await (const entry of Deno.readDir(dir)) {
    if (entry.name === "node_modules" || entry.name === "dist") continue;
    const url = new URL(entry.name + (entry.isDirectory ? "/" : ""), dir);
    if (entry.isDirectory) yield* sourceFiles(url);
    else if (entry.name.endsWith(".ts")) yield url;
  }
}

/** Each import of each file under `dir`: the file (relative to the repo) and the specifier. */
async function importsUnder(
  dir: string,
): Promise<{ readonly file: URL; readonly name: string; readonly specifier: string }[]> {
  const found: { file: URL; name: string; specifier: string }[] = [];
  for await (const file of sourceFiles(new URL(dir, repoRoot))) {
    const source = await Deno.readTextFile(file);
    const name = file.href.slice(repoRoot.href.length);
    for (const match of source.matchAll(SPECIFIER)) found.push({ file, name, specifier: match[1] });
  }
  return found;
}

Deno.test("no render file imports @toyart/animation or @toyart/physics (tests included)", async () => {
  const forbidden = ["packages/animation/", "packages/physics/"].map((dir) =>
    new URL(dir, repoRoot).href
  );
  const problems: string[] = [];
  const imports = await importsUnder("packages/render/");
  for (const { file, name, specifier } of imports) {
    const byName = specifier.startsWith("@toyart/animation") ||
      specifier.startsWith("@toyart/physics");
    const byPath = specifier.startsWith(".") &&
      forbidden.some((dir) => new URL(specifier, file).href.startsWith(dir));
    if (byName || byPath) problems.push(`${name}: ${specifier}`);
  }
  assertEquals(problems, []);
  assertEquals(imports.length > 100, true, "the scan found render's imports");
});

Deno.test("tools/visual imports only @toyart/style's OKLab helpers (and encodePng in tests)", async () => {
  const packagesDir = new URL("packages/", repoRoot).href;
  const problems: string[] = [];
  const imports = await importsUnder("tools/visual/");
  for (const { file, name, specifier } of imports) {
    const isTest = name.endsWith("_test.ts");
    if (specifier.startsWith(".")) {
      if (new URL(specifier, file).href.startsWith(packagesDir)) {
        problems.push(`${name}: ${specifier}`);
      }
      continue;
    }
    if (!specifier.startsWith("@toyart/")) continue;
    const allowed = specifier === "@toyart/style" || (isTest && specifier === "@toyart/render");
    if (!allowed) problems.push(`${name}: ${specifier}`);
  }
  assertEquals(problems, []);
  // The named imports from @toyart/style are OKLab helpers only.
  for (const { file, name, specifier } of imports) {
    if (specifier !== "@toyart/style") continue;
    const source = await Deno.readTextFile(file);
    const names = [
      ...source.matchAll(/import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*["']@toyart\/style["']/g),
    ].flatMap((match) => match[1].split(",").map((part) => part.trim()).filter((part) => part));
    for (const imported of names) {
      const isColor = /oklab|srgb|linear/i.test(imported);
      if (!isColor) problems.push(`${name}: ${imported} from @toyart/style`);
    }
  }
  assertEquals(problems, []);
});

/** Source files of a scan, tests included, minus generated and vendored code. */
function isScanned(name: string): boolean {
  return !name.includes("/vendor/") && !name.includes("/generated/");
}

/** Tests, benches and test support: excluded from the Client package, allowed to import engine. */
const TEST_SUPPORT_FILE =
  /(_test|_bench|_benches|test_support|_kit|_fixture)\.ts$|\/bench_\w+\.ts$/;

Deno.test("M04 §2: only tests, benches and test support of other packages import @toyart/engine", async () => {
  const problems = (await importsUnder("packages/"))
    .filter(({ name, specifier }) =>
      !name.startsWith("packages/engine/") && !TEST_SUPPORT_FILE.test(name) &&
      specifier.startsWith("@toyart/engine")
    )
    .map(({ name, specifier }) => `${name}: ${specifier}`);
  assertEquals(problems, []);
});

Deno.test("M04 §2: no package source imports the import tooling (ajv only in tests)", async () => {
  const tooling =
    /^(npm:)?(@gltf-transform\/|meshoptimizer|ktx2-encoder|ktx-parse|draco3dgltf|ajv)(@|\/|$)/;
  const problems = (await importsUnder("packages/"))
    .filter(({ name, specifier }) =>
      isScanned(name) && !name.endsWith("_test.ts") && tooling.test(specifier)
    )
    .map(({ name, specifier }) => `${name}: ${specifier}`);
  assertEquals(problems, []);
});

Deno.test("M04 §2: only load_gltf_addons.ts imports three's glTF loader addons and the meshopt decoder", async () => {
  const addon =
    /^three\/addons\/(loaders\/|libs\/meshopt_decoder\.module\.js$|utils\/SkeletonUtils)/;
  const allowed = "packages/render/src/backend/assets/load_gltf_addons.ts";
  const problems = (await importsUnder("packages/"))
    .filter(({ name }) => !name.endsWith("_test.ts") && name !== allowed)
    .filter(({ specifier }) => addon.test(specifier))
    .map(({ name, specifier }) => `${name}: ${specifier}`);
  assertEquals(problems, []);
});

Deno.test("M04 §2: no import specifier under packages/ or apps/ contains a query (?url, ?raw)", async () => {
  const problems = [
    ...await importsUnder("packages/"),
    ...await importsUnder("apps/"),
  ].filter(({ specifier }) => specifier.includes("?"))
    .map(({ name, specifier }) => `${name}: ${specifier}`);
  assertEquals(problems, []);
});

Deno.test("M04 §2: vite only in packages/assets/vite/, re-exported only by packages/engine/vite.ts", async () => {
  const problems: string[] = [];
  for (const { name, specifier } of await importsUnder("packages/")) {
    const isVite = /^(npm:)?vite(@|\/|$)/.test(specifier);
    const isAssetsVite = specifier === "@toyart/assets/vite";
    if (isVite && !name.startsWith("packages/assets/vite/")) problems.push(`${name}: ${specifier}`);
    const reExporter = name === "packages/engine/vite.ts" || name.endsWith("_test.ts");
    if (isAssetsVite && !reExporter) problems.push(`${name}: ${specifier}`);
  }
  assertEquals(problems, []);
});

Deno.test("M04 §14.4: fileAssetSource never reaches engine sources, the demo or an app's main.ts", async () => {
  const scanned = [
    ...await importsUnder("packages/engine/src/"),
    ...await importsUnder("apps/demo/"),
    ...await importsUnder("apps/sandbox/"),
  ].filter(({ name }) =>
    name.startsWith("packages/engine/src/") || name.startsWith("apps/demo/") ||
    /^apps\/[^/]+\/main\.ts$/.test(name)
  );
  const problems: string[] = [];
  const self = import.meta.url;
  for (const file of new Set(scanned.map(({ file }) => file.href))) {
    if (file === self) continue;
    const source = await Deno.readTextFile(new URL(file));
    if (/\bfileAssetSource\b/.test(source)) problems.push(file.slice(repoRoot.href.length));
  }
  assertEquals(problems, []);
});
