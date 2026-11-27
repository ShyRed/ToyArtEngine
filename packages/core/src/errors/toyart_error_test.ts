import { assert, assertEquals, assertFalse, assertInstanceOf } from "@std/assert";
import { coreErrors } from "./core_errors.ts";
import { defineErrors, type ErrorTemplate } from "./define_errors.ts";
import { didYouMean } from "./did_you_mean.ts";
import { isToyArtError, ToyArtError } from "./toyart_error.ts";

Deno.test("TAE1001 message matches the contract example character for character", () => {
  // The contract example registers a `mover` Component and spawns `movr`; world.spawn() builds
  // exactly this error (stream A asserts the same text through a real World).
  const error = coreErrors.unknownComponent({
    name: "movr",
    site: "world.spawn()",
    candidates: didYouMean("movr", ["transform", "parent", "name", "hidden", "mover"]),
  });
  assertEquals(
    error.message,
    [
      'TAE1001 Unknown Component: "movr" in world.spawn().',
      'Why: No Component named "movr" is registered in this Game. Did you mean "mover"?',
      "Fix: Register its definition in a Plugin's `components` (definePlugin({ name, components: [Movr] })) and pass the Plugin to createGame({ plugins }), or fix the name.",
      "Docs: docs/errors.md#tae1001",
    ].join("\n"),
  );
  assertEquals(error.code, "TAE1001");
  assertEquals(error.title, "Unknown Component");
  assertEquals(error.docs, "docs/errors.md#tae1001");
  assertEquals(error.name, "ToyArtError");
  assertEquals(error.details, { name: "movr", site: "world.spawn()", candidates: ["mover"] });
  assertEquals(error.problems, []);
});

Deno.test("problems are listed after the docs line, one per line", () => {
  const error = coreErrors.invalidComponentData({ site: "world.spawn()" }, [
    { path: "mesh.size.x", message: "expected a finite number", received: "NaN" },
    { path: "mover.sped", message: 'unknown field "sped" (did you mean "speed"?)' },
  ]);
  const lines = error.message.split("\n");
  assertEquals(lines.slice(4), [
    "Problems:",
    "- mesh.size.x: expected a finite number",
    '- mover.sped: unknown field "sped" (did you mean "speed"?)',
  ]);
  assertEquals(error.problems.length, 2);
});

Deno.test("the hint is left out when there are no candidates and lists up to three otherwise", () => {
  const none = coreErrors.unknownResource({ name: "bord", candidates: [] });
  assertEquals(none.why, 'No Resource named "bord" is registered in this Game.');
  const three = coreErrors.unknownEvent({
    name: "ab",
    site: "emit()",
    candidates: ["a", "b", "c"],
  });
  assert(three.why.endsWith('Did you mean "a", "b" or "c"?'), three.why);
});

Deno.test("isToyArtError checks the type and, optionally, the code", () => {
  const error = coreErrors.registryFrozen({ kind: "Component", name: "mover" });
  assertInstanceOf(error, Error);
  assert(isToyArtError(error));
  assert(isToyArtError(error, "TAE1203"));
  assertFalse(isToyArtError(error, "TAE1001"));
  assertFalse(isToyArtError(new Error("plain")));
  assertFalse(isToyArtError({ code: "TAE1203" }));
  assertFalse(isToyArtError(undefined));
});

Deno.test("defineErrors builds typed factories with JSON-safe details and a cause", () => {
  const templates = {
    exploded: {
      code: "TAE9999",
      title: "Exploded",
      level: "error",
      what: (p: { thing: string; cause: unknown }) => `${p.thing} exploded.`,
      why: (_: { thing: string; cause: unknown }) => "Too much pressure.",
      fix: (_: { thing: string; cause: unknown }) => "Open the valve.",
    },
  } as const satisfies Record<string, ErrorTemplate<never>>;
  const errors = defineErrors(templates);
  const cause = new RangeError("pressure 9000");
  const error = errors.exploded({ thing: "boiler", cause });
  assertEquals(error.what, "boiler exploded.");
  assertEquals(error.cause, cause);
  assertEquals(error.details, {
    thing: "boiler",
    cause: { name: "RangeError", message: "pressure 9000" },
  });
  assertEquals(JSON.parse(JSON.stringify(error.details)), error.details);
});

Deno.test("ToyArtError can be constructed directly with defaults", () => {
  const error = new ToyArtError({
    code: "TAE1104",
    title: "Invalid step count",
    what: "step(-1).",
    why: "Why.",
    fix: "Fix.",
  });
  assertEquals(error.docs, "docs/errors.md#tae1104");
  assertEquals(error.details, {});
  assertEquals(error.cause, undefined);
});

Deno.test("didYouMean returns names within edit distance 2, closest first, at most 3", () => {
  assertEquals(didYouMean("movr", ["mover", "transform"]), ["mover"]);
  assertEquals(didYouMean("sped", ["speed", "spread", "turnRate"]), ["speed", "spread"]);
  // A swap of neighbouring letters costs 1.
  assertEquals(didYouMean("mvoer", ["mover"]), ["mover"]);
  assertEquals(didYouMean("zzzz", ["mover"]), []);
  assertEquals(didYouMean("ab", ["abc", "abd", "abe", "abf", "ab"]), ["ab", "abc", "abd"]);
  assertEquals(didYouMean("mesh", ["mesh", "mesh"]), ["mesh"]);
});
