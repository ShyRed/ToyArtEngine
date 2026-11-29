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
 * - M05 §2: Preact only in the Preact binding, dev panels, the editor and apps; no scheduling
 *   (`requestAnimationFrame`, `queueMicrotask`, `setTimeout`, `setInterval`), no `innerHTML`
 *   (except the Glyph template cache) and no locale-less `Intl` constructor in `packages/ui/src/`;
 *   `axe-core` only in app e2e tests; dev panels and built-in Console Commands only behind the
 *   literal dev gate (never `devToolsAllowed(`).
 *
 * Needs --allow-read.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";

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

// ---------------------------------------------------------------------------------- M05 §2 rules

/** Every `.ts` and `.tsx` file under `dir` (relative to the repo), with its source. */
async function sourcesUnder(
  dir: string,
): Promise<{ readonly name: string; readonly source: string }[]> {
  const found: { name: string; source: string }[] = [];
  const walk = async (url: URL): Promise<void> => {
    for await (const entry of Deno.readDir(url)) {
      if (entry.name === "node_modules" || entry.name === "dist") continue;
      const child = new URL(entry.name + (entry.isDirectory ? "/" : ""), url);
      if (entry.isDirectory) await walk(child);
      else if (/\.tsx?$/.test(entry.name)) {
        found.push({
          name: child.href.slice(repoRoot.href.length),
          source: await Deno.readTextFile(child),
        });
      }
    }
  };
  await walk(new URL(dir, repoRoot));
  return found;
}

/** The source without `//` and block comments (strings are kept). */
export function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
}

/** Where Preact may be imported (M05 §2). */
const PREACT_ALLOWED =
  /^(packages\/ui\/preact\/|packages\/engine\/preact\.ts$|packages\/engine\/src\/dev\/panels\/|packages\/editor\/|apps\/)/;
/** Preact specifiers, however they are spelled. */
const PREACT_SPECIFIER = /^(npm:)?(preact|@preact\/signals(-core)?)(@|\/|$)/;

Deno.test("M05 §2: preact and @preact/signals are imported only by the Preact binding, dev panels, the editor and apps", async () => {
  const problems: string[] = [];
  for (const { name, source } of await sourcesUnder("packages/")) {
    if (PREACT_ALLOWED.test(name)) continue;
    for (const match of source.matchAll(SPECIFIER)) {
      if (PREACT_SPECIFIER.test(match[1])) problems.push(`${name}: ${match[1]}`);
    }
  }
  assertEquals(problems, []);
});

/** Tokens no shipped file under packages/ui/src/ may contain (I2, I10). */
const UI_FORBIDDEN = /\b(requestAnimationFrame|queueMicrotask|setTimeout|setInterval)\b/;
/** The one file allowed to use innerHTML (cached engine Glyph templates, I10). */
const INNER_HTML_EXCEPTION = "packages/ui/src/glyphs/glyph_templates.ts";

Deno.test("M05 §2: packages/ui/src schedules nothing itself, uses innerHTML only for Glyph templates and passes every Intl a locale", async () => {
  const problems: string[] = [];
  const files = (await sourcesUnder("packages/ui/src/")).filter(({ name }) =>
    !TEST_SUPPORT_FILE.test(name)
  );
  assert(files.length > 10, "the scan found ui's sources");
  for (const { name, source } of files) {
    const code = stripComments(source);
    const forbidden = UI_FORBIDDEN.exec(code);
    if (forbidden !== null) problems.push(`${name}: ${forbidden[1]}`);
    if (name !== INNER_HTML_EXCEPTION && /\binnerHTML\b/.test(code)) {
      problems.push(`${name}: innerHTML`);
    }
    if (/\bIntl\.[A-Za-z]+\(\s*\)/.test(code)) {
      problems.push(`${name}: Intl constructor without a locale`);
    }
  }
  assertEquals(problems, []);
});

Deno.test("M05 §2: axe-core is imported only under apps/*/e2e/", async () => {
  const problems = [
    ...await importsUnder("packages/"),
    ...await importsUnder("apps/"),
    ...await importsUnder("tools/"),
  ]
    .filter(({ name, specifier }) =>
      /^(npm:)?axe-core(@|\/|$)/.test(specifier) && !/^apps\/[^/]+\/e2e\//.test(name)
    )
    .map(({ name, specifier }) => `${name}: ${specifier}`);
  assertEquals(problems, []);
});

/** The literal dev gate of M05 §15.2. */
const DEV_GATE =
  'import.meta.env?.DEV !== false || import.meta.env?.VITE_TOYART_AUTOMATION === "true"';

/** The condition of the closest `if (...)` before `index` whose condition ends before it, or null. */
function enclosingCondition(code: string, index: number): string | null {
  let at = code.lastIndexOf("if (", index);
  while (at >= 0) {
    let depth = 0;
    for (let i = at + 3; i < code.length; i++) {
      if (code[i] === "(") depth++;
      else if (code[i] === ")" && --depth === 0) {
        if (i < index) return code.slice(at + 4, i);
        break;
      }
    }
    at = code.lastIndexOf("if (", at - 1);
  }
  return null;
}

/**
 * M05 §2, §15.2: every `import(` of a dev panel and every `registerBuiltinCommands(` call sits in an
 * `if` whose condition contains the literal gate (or a const of it declared in the same file), and
 * no such condition calls `devToolsAllowed(`. Returns "file: problem" strings.
 */
export function devGateViolations(name: string, source: string): string[] {
  const code = stripComments(source);
  const gateConsts = [...code.matchAll(/\bconst\s+(\w+)\s*=\s*\(?\s*([^;]+);/g)]
    .filter((match) => match[2].includes(DEV_GATE))
    .map((match) => match[1]);
  const sites = [
    ...[...code.matchAll(/\bimport\(\s*["']([^"']*panels\/[^"']*)["']\s*\)/g)].map((m) => m.index!),
    ...[...code.matchAll(/(?<!function\s)\bregisterBuiltinCommands\(/g)]
      .filter((m) =>
        !/^\s*(import|export)\b/.test(code.slice(code.lastIndexOf("\n", m.index!) + 1, m.index!))
      )
      .map((m) => m.index!),
  ];
  const problems: string[] = [];
  for (const site of sites) {
    const condition = enclosingCondition(code, site);
    const gated = condition !== null &&
      (condition.includes(DEV_GATE) ||
        gateConsts.some((name) => new RegExp(`\\b${name}\\b`).test(condition)));
    if (!gated) problems.push(`${name}: dev-only code outside the literal gate`);
    else if (condition.includes("devToolsAllowed(")) {
      problems.push(`${name}: devToolsAllowed( in a gate`);
    }
  }
  return problems;
}

Deno.test("M05 §2: dev panels and the built-in Console Commands load only behind the literal dev gate", async () => {
  const problems = (await sourcesUnder("packages/engine/"))
    .filter(({ name }) => !TEST_SUPPORT_FILE.test(name) && !name.endsWith("_test.tsx"))
    .flatMap(({ name, source }) => devGateViolations(name, source));
  assertEquals(problems, []);
});

Deno.test("the dev gate scan accepts the literal gate and a same-file const, and rejects the rest", () => {
  const inline =
    `if (${DEV_GATE}) {\n  const { mountDevPanels } = await import("./panels/mount_dev_panels.tsx");\n}`;
  assertEquals(devGateViolations("a.ts", inline), []);
  const viaConst = `const DEV = ${DEV_GATE};\nif (DEV && debug) registerBuiltinCommands(commands);`;
  assertEquals(devGateViolations("b.ts", viaConst), []);
  assertEquals(devGateViolations("c.ts", `await import("./panels/console_panel.tsx");`).length, 1);
  assertEquals(
    devGateViolations("d.ts", `if (devToolsAllowed()) registerBuiltinCommands(c);`).length,
    1,
  );
  assertEquals(
    devGateViolations("e.ts", `if (${DEV_GATE} && devToolsAllowed()) registerBuiltinCommands(c);`),
    ["e.ts: devToolsAllowed( in a gate"],
  );
  assertEquals(devGateViolations("f.ts", `export function registerBuiltinCommands(c) {}`), []);
  assertEquals(
    devGateViolations("g.ts", `import { registerBuiltinCommands } from "./builtin_commands.ts";`),
    [],
  );
});
