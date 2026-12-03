/**
 * Large-coordinate shading (PROC-18, M13 contract §6.4, ADR 0088):
 *
 * - a source scan of `packages/render/src/**` and `packages/procgen/src/**` fails on a use of TSL
 *   `positionWorld` (render space) outside the allowlist: the periodic helpers (a line that passes
 *   it to a `periodic*` helper), fog's height (`positionWorld.y`), screen-space derivatives (edge
 *   highlight), type declarations, and the named file entries below; detail recipes may read
 *   `context.worldPosition` only through a periodic helper;
 * - the CPU twin of `periodicNoise` is periodic with 1024 m in x and z and continuous across the
 *   tile border; `periodicPhase` likewise.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { FLOATING_ORIGIN_TILE_M } from "@toyart/core";
import { periodicFrequency, periodicWavelength } from "./backend/materials/periodic.ts";
import { periodicNoiseCpu, periodicPhaseCpu } from "./backend/materials/periodic_reference.ts";

/** Lines allowed in one file (comments stripped), with the reason. */
const FILE_ALLOWLIST: readonly { file: string; pattern: RegExp; reason: string }[] = [
  {
    file: "backend/materials/toy_material.ts",
    pattern: /worldPosition:\s*tsl\.positionWorld/,
    reason: "hands the position to detail recipes, which sample it only through periodic helpers",
  },
  {
    file: "backend/materials/toy_material.ts",
    pattern: /const \{[^}]*positionWorld[^}]*\} =|^\s*tsl;$|^\s*const \{ dFdx/,
    reason: "edge highlight destructures positionWorld for its derivatives",
  },
  {
    file: "backend/post/recording_tsl.ts",
    pattern: /\(output\|emissive\|normalView\|positionWorld/,
    reason: "the recording stand-in's list of node names",
  },
];

/** Uses that are origin-independent wherever they appear. */
const ALLOWED_USES: readonly RegExp[] = [
  /periodic[A-Z]\w*\(/, // passed to a periodic helper
  /\breadonly positionWorld\??:/, // type declaration
  /\b(?:fwidth|dFdx|dFdy)\(/, // screen-space derivatives
];

const USE = /\bpositionWorld\b/g;

/** Source without comments, line structure kept. */
function stripComments(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, " "))
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

/** Offending `file:line` entries of one source text (`file` relative to its package's src). */
export function scanSource(file: string, text: string): string[] {
  const offenders: string[] = [];
  const lines = stripComments(text).split("\n");
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (/\bpositionWorld\b/.test(line) && !allowed(file, line)) {
      offenders.push(`${file}:${index + 1}: ${line.trim()}`);
    }
    if (
      file.includes("materials/detail/") && /\bworldPosition\b/.test(line) &&
      !/periodic[A-Z]\w*\(/.test(line) && !/readonly worldPosition/.test(line)
    ) {
      offenders.push(`${file}:${index + 1}: raw worldPosition: ${line.trim()}`);
    }
  }
  return offenders;
}

function allowed(file: string, line: string): boolean {
  if (ALLOWED_USES.some((pattern) => pattern.test(line))) return true;
  if (FILE_ALLOWLIST.some((entry) => entry.file === file && entry.pattern.test(line))) return true;
  // Fog's height: every use on the line reads only `.y`.
  const uses = [...line.matchAll(USE)];
  return uses.every((use) => line.startsWith(".y", use.index! + use[0].length)) &&
    !/\.y[a-z]/.test(line.slice(uses[0].index!));
}

async function sourceFiles(dir: URL, root: URL): Promise<{ file: string; url: URL }[]> {
  const files: { file: string; url: URL }[] = [];
  for await (const entry of Deno.readDir(dir)) {
    const url = new URL(entry.name + (entry.isDirectory ? "/" : ""), dir);
    if (entry.isDirectory) files.push(...await sourceFiles(url, root));
    else if (entry.name.endsWith(".ts") && !entry.name.endsWith("_test.ts")) {
      files.push({ file: url.href.slice(root.href.length), url });
    }
  }
  return files;
}

Deno.test("PROC-18: render and procgen sample positionWorld only through periodic helpers", async () => {
  const offenders: string[] = [];
  let scanned = 0;
  for (
    const root of [new URL("./", import.meta.url), new URL("../../procgen/src/", import.meta.url)]
  ) {
    for (const { file, url } of await sourceFiles(root, root)) {
      scanned++;
      offenders.push(...scanSource(file, await Deno.readTextFile(url)));
    }
  }
  assert(scanned > 200, `scanned ${scanned} files`);
  assertEquals(offenders, []);
});

Deno.test("PROC-18: the scan catches raw positionWorld noise and raw detail worldPosition", () => {
  assertEquals(
    scanSource("backend/x.ts", "const n = mx_noise_float(tsl.positionWorld);").length,
    1,
  );
  assertEquals(scanSource("backend/x.ts", "const p = positionWorld.xz.mul(2);").length, 1);
  assertEquals(
    scanSource("backend/materials/detail/x.ts", "const n = noise(context.worldPosition);").length,
    1,
  );
  assertEquals(scanSource("backend/x.ts", "periodicNoise(tsl, tsl.positionWorld, 0.3)"), []);
  assertEquals(scanSource("backend/x.ts", "h.mul(tsl.positionWorld.y.sub(base))"), []);
  assertEquals(scanSource("backend/x.ts", "length(fwidth(positionWorld))"), []);
  assertEquals(scanSource("backend/x.ts", "// mx_noise_float(positionWorld)"), []);
});

Deno.test("PROC-18: periodicNoise's CPU twin is periodic with the 1024 m tile in x and z", () => {
  const tile = FLOATING_ORIGIN_TILE_M;
  for (const frequency of [1 / 3, 0.7, 2, 13.37]) {
    for (let sample = 0; sample < 40; sample++) {
      const x = sample * 37.13 - 500;
      const y = sample * 0.71;
      const z = sample * -23.9 + 200;
      const base = periodicNoiseCpu(x, y, z, frequency, 4.5);
      assert(base >= -1 && base <= 1);
      for (const [i, k] of [[1, 0], [0, 1], [-3, 7], [977, -977]]) {
        const shifted = periodicNoiseCpu(x + tile * i, y, z + tile * k, frequency, 4.5);
        assertAlmostEquals(shifted, base, 1e-6, `f=${frequency} (${x}, ${z}) + tile·(${i}, ${k})`);
      }
    }
  }
});

Deno.test("PROC-18: periodicNoise's CPU twin is continuous across the tile border", () => {
  const tile = FLOATING_ORIGIN_TILE_M;
  const epsilon = 1e-4;
  for (const frequency of [1 / 3, 2, 7.9]) {
    for (let sample = 0; sample < 25; sample++) {
      const along = sample * 13.7;
      const inside = periodicNoiseCpu(tile - epsilon, 0.3, along, frequency);
      const outside = periodicNoiseCpu(tile + epsilon, 0.3, along, frequency);
      assertAlmostEquals(inside, outside, 1e-2, `x border at z=${along}`);
      const before = periodicNoiseCpu(along, 0.3, -epsilon, frequency);
      const after = periodicNoiseCpu(along, 0.3, epsilon, frequency);
      assertAlmostEquals(before, after, 1e-2, `z border at x=${along}`);
    }
  }
});

Deno.test("PROC-18: frequencies and wavelengths round to whole cells per tile; phases are periodic", () => {
  const tile = FLOATING_ORIGIN_TILE_M;
  assertEquals(periodicFrequency(1 / 3) * tile, 341);
  assertEquals(periodicFrequency(1e-6) * tile, 1, "at least one cell per tile");
  assertEquals(tile / periodicWavelength(6), 171);
  const phase = periodicPhaseCpu(12.5, -40.25, 6);
  const shifted = periodicPhaseCpu(12.5 + 5 * tile, -40.25 - 2 * tile, 6);
  assertAlmostEquals(shifted.x, phase.x, 1e-9);
  assertAlmostEquals(shifted.z, phase.z, 1e-9);
});
