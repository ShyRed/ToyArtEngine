/**
 * Invariant U5 (M03 contract §1, §2.1): gameplay Tick code never reads visual Components. A source
 * scan over `packages/physics/src`, `packages/input/src` and `packages/engine/src/glue` (tests and
 * comments excluded) finds no visual Component name used as a string (`"feelPose"`) or a property
 * (`.squash`, `?.lean`), except in `glue/feel_triggers_system.ts`, the one glue System allowed to
 * trigger squashes, and `glue/animator_lint.ts`, a spawn-time hook (no Tick System) that warns about
 * animators without a skinned model (M04 §14.5). The visual names come from a Game's registry, so a
 * new visual Component is covered without editing this test; the M04 ones (`animator`,
 * `animatorPose`, `animationEvent`, `model`) are asserted to be in the list (D11).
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
/** The glue files that may name visual Components: the squash trigger (§12.4) and the animator lint. */
const ALLOWED = new Set([
  new URL("./glue/feel_triggers_system.ts", import.meta.url).href,
  new URL("./glue/animator_lint.ts", import.meta.url).href,
]);

/** Events only visual consumers may read (M04 D11). */
const VISUAL_EVENTS = ["animationEvent"];

/** Every visual Component (and event) name a default headless Game registers. */
function visualComponentNames(): string[] {
  const game = createGame({ headless: true });
  try {
    const visual = game.registry.components().filter((c) => c.visual).map((c) => c.name);
    // Events carry no visual flag: animationEvent comes from the visual animator (D11).
    return [
      ...visual,
      ...VISUAL_EVENTS.filter((name) => game.registry.events().some((e) => e.name === name)),
    ];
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
  for (const name of ["animator", "animatorPose", "animationEvent", "model"]) {
    assert(names.includes(name), `${name} is visual (D11): ${names.join(", ")}`);
  }
  const pattern = new RegExp(`(["'\`](${names.join("|")})["'\`])|(\\??\\.(${names.join("|")})\\b)`);
  const offenders: string[] = [];
  let scanned = 0;
  for (const dir of SCANNED) {
    for (const file of await sourceFiles(dir)) {
      scanned++;
      if (ALLOWED.has(file.href)) continue;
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
