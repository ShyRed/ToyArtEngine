/**
 * `template_smoke_arguments.ts`: `--template`, `--mode`, `--packages`, `--feed`, `--version`,
 * `--dry-run` and `--keep`, the generated Game name per template and the steps of each mode
 * (M07 §10.2, M16 §20.3, M17 §12.4, §14.3).
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import {
  checksBaseLevels,
  type PackageSource,
  parseTemplateSmokeArguments,
  smokeGameName,
  stepsForMode,
  TEMPLATE_SHORT_NAMES,
} from "./template_smoke_arguments.ts";

Deno.test("parseTemplateSmokeArguments defaults to all and the base template", () => {
  assertEquals(parseTemplateSmokeArguments([]), {
    mode: "all",
    template: "toyart-game",
    source: { kind: "pack" },
    dryRun: false,
    keep: false,
  });
  assertEquals(parseTemplateSmokeArguments(["--mode", "run"]).mode, "run");
  assertEquals(parseTemplateSmokeArguments(["--mode=aot"]).mode, "aot");
  assertEquals(parseTemplateSmokeArguments(["--mode", "run", "--mode", "all"]).mode, "all");
  assertEquals(parseTemplateSmokeArguments(["--dry-run", "--keep"]), {
    mode: "all",
    template: "toyart-game",
    source: { kind: "pack" },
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
    {
      mode: "run",
      template: "toyart-topdown",
      source: { kind: "pack" },
      dryRun: false,
      keep: false,
    },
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
    "download",
    "deno-missing",
  ]);
  assertEquals(ids("aot"), ["pack", "install", "new", "publish", "server-smoke"]);
  assertEquals(ids("all"), [...ids("run"), "publish", "server-smoke"]);
});

Deno.test("M23 §3.2: the Starter Templates run frame-budget after download; the base skips it", () => {
  for (const template of TEMPLATE_SHORT_NAMES) {
    const ids = stepsForMode("run", template).map((step) => step.id);
    if (template === "toyart-game") {
      assert(!ids.includes("frame-budget"), template);
      continue;
    }
    assertEquals(ids.indexOf("frame-budget"), ids.indexOf("download") + 1, template);
    assert(stepsForMode("all", template).some((step) => step.id === "frame-budget"));
    assert(!stepsForMode("aot", template).some((step) => step.id === "frame-budget"));
    assert(
      stepsForMode("run", template).find((step) => step.id === "frame-budget")!.title
        .includes(`frame-budget-${template}.json`),
    );
  }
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

const FEED = "https://nuget.pkg.github.com/owner/index.json";

Deno.test("parseTemplateSmokeArguments reads the package source options", () => {
  assertEquals(parseTemplateSmokeArguments(["--packages", "artifacts/packages"]).source, {
    kind: "folder",
    dir: "artifacts/packages",
  });
  assertEquals(parseTemplateSmokeArguments(["--packages=out"]).source, {
    kind: "folder",
    dir: "out",
  });
  assertEquals(
    parseTemplateSmokeArguments(["--feed", FEED, "--version", "0.1.0-preview.1", "--mode", "run"])
      .source,
    { kind: "feed", url: FEED, version: "0.1.0-preview.1" },
  );
  assertEquals(parseTemplateSmokeArguments(["--version=1.0.0", `--feed=${FEED}`]).source, {
    kind: "feed",
    url: FEED,
    version: "1.0.0",
  });
});

Deno.test("parseTemplateSmokeArguments rejects incomplete or mixed package sources", () => {
  const parse = parseTemplateSmokeArguments;
  assertThrows(() => parse(["--feed", FEED]), Error, "--feed needs --version");
  assertThrows(() => parse(["--version", "1.0.0"]), Error, "--version needs --feed");
  assertThrows(
    () => parse(["--packages", "out", "--feed", FEED, "--version", "1.0.0"]),
    Error,
    "cannot be combined",
  );
  assertThrows(() => parse(["--packages"]), Error, "--packages needs a value");
  assertThrows(() => parse(["--packages", "--keep"]), Error, "--packages needs a value");
  assertThrows(() => parse(["--feed="]), Error, "--feed needs a value");
  assertThrows(
    () => parse(["--mode", "docker", "--feed", FEED, "--version", "1.0.0"]),
    Error,
    "cannot use --feed",
  );
});

Deno.test("parseTemplateSmokeArguments accepts --mode docker with packing or --packages", () => {
  assertEquals(parseTemplateSmokeArguments(["--mode", "docker"]).mode, "docker");
  assertEquals(parseTemplateSmokeArguments(["--mode=docker", "--packages", "out"]).source, {
    kind: "folder",
    dir: "out",
  });
});

Deno.test("stepsForMode: docker builds and runs the image; all stays run + aot", () => {
  assertEquals(stepsForMode("docker").map((step) => step.id), [
    "pack",
    "install",
    "new",
    "docker-build",
    "docker-run",
    "docker-restart",
  ]);
  assert(!stepsForMode("all").some((step) => step.id.startsWith("docker")));
  assertEquals(
    stepsForMode("docker").find((step) => step.id === "new")?.title,
    "dotnet new toyart-game -n SmokeGame --engine-source engine-feed; " +
      "copy the packages into SmokeGame/engine-feed/",
  );
});

Deno.test("stepsForMode names the package source in the pack, install and new steps", () => {
  const titles = (source: PackageSource) =>
    stepsForMode("run", "toyart-game", source).slice(0, 3).map((step) => step.title);
  assertEquals(
    titles({ kind: "folder", dir: "artifacts/packages" })[0],
    "use the packed files in artifacts/packages (no pack)",
  );
  assertEquals(titles({ kind: "feed", url: FEED, version: "0.1.0-preview.1" }), [
    `no pack: the packages come from ${FEED} at 0.1.0-preview.1`,
    `dotnet new install ToyArtEngine.Templates::0.1.0-preview.1 --add-source ${FEED} (custom hive)`,
    `dotnet new toyart-game -n SmokeGame --engine-source ${FEED}`,
  ]);
});
