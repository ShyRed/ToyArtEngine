/**
 * `template_smoke_arguments.ts`: `--template`, `--mode`, `--dry-run` and `--keep`, the generated
 * Game name per template and the steps of each mode (M07 §10.2, M16 §20.3).
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import {
  checksBaseLevels,
  parseTemplateSmokeArguments,
  smokeGameName,
  stepsForMode,
  TEMPLATE_SHORT_NAMES,
} from "./template_smoke_arguments.ts";

Deno.test("parseTemplateSmokeArguments defaults to all and the base template", () => {
  assertEquals(parseTemplateSmokeArguments([]), {
    mode: "all",
    template: "toyart-game",
    dryRun: false,
    keep: false,
  });
  assertEquals(parseTemplateSmokeArguments(["--mode", "run"]).mode, "run");
  assertEquals(parseTemplateSmokeArguments(["--mode=aot"]).mode, "aot");
  assertEquals(parseTemplateSmokeArguments(["--mode", "run", "--mode", "all"]).mode, "all");
  assertEquals(parseTemplateSmokeArguments(["--dry-run", "--keep"]), {
    mode: "all",
    template: "toyart-game",
    dryRun: true,
    keep: true,
  });
});

Deno.test("parseTemplateSmokeArguments reads --template for every short name", () => {
  for (const template of TEMPLATE_SHORT_NAMES) {
    assertEquals(parseTemplateSmokeArguments(["--template", template]).template, template);
    assertEquals(parseTemplateSmokeArguments([`--template=${template}`]).template, template);
  }
  assertEquals(
    parseTemplateSmokeArguments(["--template", "toyart-topdown", "--mode", "run"]),
    { mode: "run", template: "toyart-topdown", dryRun: false, keep: false },
  );
});

Deno.test("parseTemplateSmokeArguments: an unknown template is TAE9710", () => {
  const error = assertThrows(
    () => parseTemplateSmokeArguments(["--template", "toyart-racer"]),
    Error,
    "TAE9710",
  );
  assert(error.message.includes("toyart-sidescroller"), "the message lists the known names");
  assertThrows(
    () => parseTemplateSmokeArguments(["--template"]),
    Error,
    "--template needs a value",
  );
  assertThrows(
    () => parseTemplateSmokeArguments(["--template="]),
    Error,
    "--template needs a value",
  );
});

Deno.test("parseTemplateSmokeArguments rejects bad modes, unknown flags and positionals", () => {
  assertThrows(() => parseTemplateSmokeArguments(["--mode"]), Error, "--mode needs a value");
  assertThrows(() => parseTemplateSmokeArguments(["--mode", "fast"]), Error, "unknown mode");
  assertThrows(() => parseTemplateSmokeArguments(["--mode="]), Error, "--mode needs a value");
  assertThrows(() => parseTemplateSmokeArguments(["--fast"]), Error, "unknown option --fast");
  assertThrows(() => parseTemplateSmokeArguments(["run"]), Error, "unexpected argument");
  assertThrows(() => parseTemplateSmokeArguments(["-x"]), Error, "usage: deno task template:smoke");
});

Deno.test("smokeGameName derives one Game name per template", () => {
  assertEquals(TEMPLATE_SHORT_NAMES.map(smokeGameName), [
    "SmokeGame",
    "SmokeSidescroller",
    "SmokeTopdown",
    "SmokeOpenworld",
  ]);
});

Deno.test("stepsForMode: run and aot share pack/install/new; run tests after check", () => {
  const ids = (mode: "run" | "aot" | "all") => stepsForMode(mode).map((step) => step.id);
  assertEquals(ids("run"), [
    "pack",
    "install",
    "new",
    "build",
    "rebuild",
    "check",
    "codegen",
    "test",
    "browser",
    "deno-missing",
  ]);
  assertEquals(ids("aot"), ["pack", "install", "new", "publish", "server-smoke"]);
  assertEquals(ids("all"), [...ids("run"), "publish", "server-smoke"]);
});

Deno.test("stepsForMode names the template and Game; only the base checks its own Levels", () => {
  const title = (template: typeof TEMPLATE_SHORT_NAMES[number], id: string) =>
    stepsForMode("run", template).find((step) => step.id === id)?.title ?? "";
  assertEquals(
    title("toyart-sidescroller", "new"),
    "dotnet new toyart-sidescroller -n SmokeSidescroller --engine-source <feed>",
  );
  assert(title("toyart-topdown", "test").startsWith("dotnet test --solution SmokeTopdown.slnx"));
  assert(title("toyart-game", "browser").includes("yard"));
  assert(!title("toyart-openworld", "browser").includes("yard"));
  assertEquals(TEMPLATE_SHORT_NAMES.filter(checksBaseLevels), ["toyart-game"]);
});
