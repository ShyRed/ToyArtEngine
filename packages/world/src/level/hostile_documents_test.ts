/**
 * Untrusted Level documents (D16, M04 §3.3 R6): Levels whose record fields, `$overrides` paths,
 * `componentVersions` and `settings.style.overrides.materials` carry "__proto__", "constructor" or
 * "prototype" keys (as `JSON.parse` produces them) are rejected with TAE7201 listing TAE7208, and
 * `Object.prototype` stays unchanged, also under `deno eval --unstable-unsafe-proto` (browser
 * `__proto__` semantics). Size limits: entity counts (TAE7210) and Prefab fan-out (TAE7409).
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { captureLogs, createGame } from "@toyart/engine";

/** Hostile Level texts: each puts a forbidden key where data-driven lookups happen. */
const HOSTILE_LEVELS: readonly string[] = [
  `{"type":"level","formatVersion":2,"id":"level.h1","name":"h1","componentVersions":{"__proto__":{"w":7},"transform":1},"entities":[]}`,
  `{"type":"level","formatVersion":2,"id":"level.h2","name":"h2","settings":{"style":{"blend":{"diorama":1},"overrides":{"materials":{"__proto__":{"w":7}}}}},"componentVersions":{},"entities":[]}`,
  `{"type":"level","formatVersion":2,"id":"level.h3","name":"h3","componentVersions":{"mesh":1},"entities":[{"id":"a","$prefab":"prefab.x","$overrides":{"__proto__":{"mesh":{"color":"ink"}}}}]}`,
  `{"type":"level","formatVersion":2,"id":"level.h4","name":"h4","componentVersions":{"animator":1},"entities":[{"id":"a","animator":{"params":{"__proto__":{"w":7},"constructor":1}}}]}`,
  `{"type":"level","formatVersion":2,"id":"level.h5","name":"h5","componentVersions":{},"entities":[{"id":"a","prototype":{"w":7}}],"constructor":{"prototype":{"w":7}}}`,
];

/** Loads every hostile Level into a headless Game; reports the rejection codes and the prototype state. */
export async function runHostileLevelProbe(): Promise<Record<string, unknown>> {
  const game = createGame({ headless: true });
  await game.start();
  const codes: string[] = [];
  const problemCodes = new Set<string>();
  const logs = captureLogs(); // the rejections are logged by the level logger; keep the output clean
  try {
    for (const text of HOSTILE_LEVELS) {
      try {
        await game.loadLevel(JSON.parse(text));
        codes.push("loaded");
      } catch (error) {
        const e = error as { code?: string; problems?: readonly { message: string }[] };
        codes.push(String(e.code));
        for (const problem of e.problems ?? []) problemCodes.add(problem.message.slice(0, 7));
      }
    }
  } finally {
    logs.dispose();
    game.stop();
  }
  return {
    codes,
    reportsForbiddenKeys: problemCodes.has("TAE7208"),
    polluted: ({} as Record<string, unknown>).w ?? null,
    prototypeKeys: Object.getOwnPropertyNames(Object.prototype).filter((key) => key === "w"),
  };
}

const EXPECTED = {
  codes: ["TAE7201", "TAE7201", "TAE7201", "TAE7201", "TAE7201"],
  reportsForbiddenKeys: true,
  polluted: null,
  prototypeKeys: [],
};

Deno.test("hostile Levels are rejected (TAE7201 listing TAE7208); Object.prototype is unchanged", async () => {
  assertEquals(await runHostileLevelProbe(), EXPECTED);
});

Deno.test("the same probe under --unstable-unsafe-proto (browser __proto__ semantics)", async () => {
  const probeUrl = new URL(import.meta.url).href;
  const code = `
    import { runHostileLevelProbe } from ${JSON.stringify(probeUrl)};
    const hasAccessor = Object.getOwnPropertyDescriptor(Object.prototype, "__proto__") !== undefined;
    console.log(JSON.stringify({ hasAccessor, ...(await runHostileLevelProbe()) }));
  `;
  const { code: exitCode, stdout, stderr } = await new Deno.Command(Deno.execPath(), {
    args: ["eval", "--unstable-unsafe-proto", "--ext=ts", code],
    stdout: "piped",
    stderr: "piped",
  }).output();
  const text = new TextDecoder().decode(stdout).trim().split("\n").at(-1) ?? "";
  assertEquals(exitCode, 0, new TextDecoder().decode(stderr));
  assertEquals(JSON.parse(text), { hasAccessor: true, ...EXPECTED });
});

Deno.test("an entity count past maxEntitiesPerDocument is TAE7210, before anything spawns", async () => {
  const game = createGame({ headless: true });
  await game.start();
  try {
    const entities = Array.from({ length: 20_001 }, (_, i) => ({ id: `e${i}` }));
    const error = await game.loadLevel({
      type: "level",
      formatVersion: 3,
      id: "level.big",
      name: "big",
      componentVersions: {},
      entities,
    } as never).then(() => null, (e) => e);
    assert(error !== null);
    assert((error.problems as { message: string }[]).some((p) => p.message.startsWith("TAE7210")));
    assertEquals(game.world.size, 0);
  } finally {
    game.stop();
  }
});
