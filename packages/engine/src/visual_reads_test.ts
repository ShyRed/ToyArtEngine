/**
 * Invariant U5 (M03 contract §1, §2.1): gameplay Tick code never reads visual Components. A source
 * scan over `packages/physics/src`, `packages/input/src` and `packages/engine/src/glue` (tests and
 * comments excluded) finds no visual Component name used as a string (`"feelPose"`) or a property
 * (`.squash`, `?.lean`), except in `glue/feel_triggers_system.ts`, the one glue System allowed to
 * trigger squashes. The visual names come from a Game's registry, so a new visual Component is
 * covered without editing this test.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { createGame, setLogLevel } from "../mod.ts";

/** Directories of gameplay Tick code, relative to this file. */
const SCANNED = [
  new URL("../../physics/src/", import.meta.url),
  new URL("../../input/src/", import.meta.url),
  new URL("./glue/", import.meta.url),
];
/** The glue System that may name `squash` (§12.4). */
const ALLOWED = new URL("./glue/feel_triggers_system.ts", import.meta.url).href;

/** Every visual Component name a default headless Game registers. */
function visualComponentNames(): string[] {
  const game = createGame({ headless: true });
  try {
    return game.registry.components().filter((c) => c.visual).map((c) => c.name);
  } finally {
    game.stop();
    setLogLevel("*", "info");
  }
}

/** Non-test, non-bench TypeScript files under `dir`, recursively. */
async function sourceFiles(dir: URL): Promise<URL[]> {
  const files: URL[] = [];
  for await (const entry of Deno.readDir(dir)) {
    const url = new URL(entry.name + (entry.isDirectory ? "/" : ""), dir);
    if (entry.isDirectory) files.push(...await sourceFiles(url));
    else if (
      entry.name.endsWith(".ts") && !entry.name.endsWith("_test.ts") &&
      !entry.name.endsWith("_bench.ts")
    ) files.push(url);
  }
  return files;
}

/** Code lines of a file: comment lines and trailing `//` comments removed. */
function codeLines(text: string): string[] {
  return text.split("\n")
    .filter((line) => !/^\s*(\*|\/\/|\/\*)/.test(line))
    .map((line) => line.replace(/\s\/\/.*$/, ""));
}

Deno.test("U5: physics, input and engine glue never name a visual Component (feel_triggers_system excepted)", async () => {
  const names = visualComponentNames();
  assert(names.includes("feelPose") && names.includes("squash"), names.join(", "));
  const pattern = new RegExp(`(["'\`](${names.join("|")})["'\`])|(\\??\\.(${names.join("|")})\\b)`);
  const offenders: string[] = [];
  let scanned = 0;
  for (const dir of SCANNED) {
    for (const file of await sourceFiles(dir)) {
      scanned++;
      if (file.href === ALLOWED) continue;
      const lines = codeLines(await Deno.readTextFile(file));
      for (const line of lines) {
        if (pattern.test(line)) offenders.push(`${file.pathname}: ${line.trim()}`);
      }
    }
  }
  assert(scanned > 20, `scanned ${scanned} files`);
  assertEquals(offenders, []);
});

Deno.test("U5 scan sanity: the pattern catches a string and a property read", () => {
  const names = visualComponentNames();
  const pattern = new RegExp(`(["'\`](${names.join("|")})["'\`])|(\\??\\.(${names.join("|")})\\b)`);
  assert(pattern.test(`world.get(id)?.feelPose`));
  assert(pattern.test(`queries: { toys: { with: ["squash"] } }`));
  assert(!pattern.test(`const squashed = 1;`));
  assert(!pattern.test(`entity.leaning`));
});
