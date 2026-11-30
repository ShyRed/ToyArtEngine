/**
 * The `ToyArtEngine.Client` package contents (M07 §2, §3.1, §7.2): no packed engine file imports
 * an unpacked file by relative path, `.tsx` files are packed, and the packed Client Sync script
 * and its neighbours import only each other.
 *
 * Needs --allow-read.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import {
  CLIENT_CSPROJ,
  importSpecifiers,
  listPackedEngineFiles,
  REPOSITORY_ROOT,
} from "./client_import_map.ts";

const packed = await listPackedEngineFiles();
const packedSet = new Set(packed);

/** `from` (a path below packages/) joined with a relative specifier, normalized. */
function resolveRelative(from: string, specifier: string): string {
  const parts = from.split("/").slice(0, -1);
  for (const segment of specifier.split("/")) {
    if (segment === "..") parts.pop();
    else if (segment !== ".") parts.push(segment);
  }
  return parts.join("/");
}

Deno.test("every relative import of a packed engine file is packed", async () => {
  const dangling: string[] = [];
  for (const file of packed.filter((path) => /\.tsx?$/.test(path))) {
    const source = await Deno.readTextFile(new URL(`packages/${file}`, REPOSITORY_ROOT));
    for (const specifier of importSpecifiers(source)) {
      if (!specifier.startsWith("./") && !specifier.startsWith("../")) continue;
      const target = resolveRelative(file, specifier);
      if (!packedSet.has(target)) dangling.push(`${file} -> ${specifier}`);
    }
  }
  assertEquals(dangling, []);
});

Deno.test("every file a packed engine file loads with new URL(…, import.meta.url) is packed", async () => {
  const dangling: string[] = [];
  const urls: string[] = [];
  const pattern = /new URL\(\s*"(\.{1,2}\/[^"]+)",\s*import\.meta\.url,?\s*\)/g;
  for (const file of packed.filter((path) => /.tsx?$/.test(path))) {
    const source = await Deno.readTextFile(new URL(`packages/${file}`, REPOSITORY_ROOT));
    for (const match of source.matchAll(pattern)) {
      const target = resolveRelative(file, match[1]);
      urls.push(target);
      if (!packedSet.has(target)) dangling.push(`${file} -> ${match[1]}`);
    }
  }
  assertEquals(dangling, []);
  // The Basis transcoder render runs for KTX2 textures (packages/render/vendor/basis/).
  assert(urls.includes("render/vendor/basis/basis_transcoder.wasm"), JSON.stringify(urls));
});

Deno.test("the package includes .tsx files and every package's deno.json, but no tests", () => {
  assert(packed.some((path) => path.endsWith(".tsx")), "a .tsx file is packed");
  assert(packed.includes("engine/deno.json"));
  assert(packed.includes("core/mod.ts"));
  assertEquals(packed.filter((path) => /_test\.tsx?$/.test(path)), []);
});

/** The files the csproj packs under tools/. */
async function packedToolFiles(): Promise<string[]> {
  const csproj = await Deno.readTextFile(new URL(CLIENT_CSPROJ, REPOSITORY_ROOT));
  const match = /<EngineToolFile\s+Include="([^"]*)"/.exec(csproj);
  assert(match !== null, "the csproj has an EngineToolFile item");
  return match[1].split(";").map((path) => path.replace("$(EngineToolchainRoot)", "")).sort();
}

Deno.test("the packed tools are client_sync.ts, the files it imports and versions.ts", async () => {
  const tools = await packedToolFiles();
  const reached = new Set<string>();
  const pending = ["client_sync.ts"];
  while (pending.length > 0) {
    const file = pending.pop()!;
    if (reached.has(file)) continue;
    reached.add(file);
    const source = await Deno.readTextFile(new URL(file, import.meta.url));
    for (const specifier of importSpecifiers(source)) {
      assert(/^\.\/[a-z_]+\.ts$/.test(specifier), `${file} imports "${specifier}"`);
      pending.push(specifier.slice(2));
    }
  }
  // versions.ts is packed too (M07 §3.1) for the doctor and future tools, though sync needs none.
  assertEquals([...new Set([...reached, "versions.ts"])].sort(), tools);
});

Deno.test("the doctor imports only its shipped neighbours", async () => {
  const source = await Deno.readTextFile(new URL("doctor.ts", import.meta.url));
  for (const specifier of importSpecifiers(source)) {
    assert(["./toolchain_errors.ts", "./versions.ts"].includes(specifier), specifier);
  }
});
