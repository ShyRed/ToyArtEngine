/**
 * `deno task template:smoke` helpers (M07 contract §10.2): arguments, steps per mode, RIDs, the
 * smoke environment, PATH filtering, the tree-kill command, mtime snapshots and the Managed
 * Imports comparison. The smoke itself (needs .NET and minutes) runs in the CI `template` jobs.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import {
  criticalYardProblems,
  describeSnapshotDiff,
  diffSnapshots,
  expectedFailureProblem,
  findExecutable,
  findTemplatePackage,
  gameBinaryName,
  managedImportProblems,
  type PackageImportMapLike,
  parseTemplateSmokeArguments,
  pathOf,
  pathWithout,
  runnerRid,
  smokeEnvironment,
  snapshotMtimes,
  stepsForMode,
  treeKillCommand,
  withPath,
} from "./template_smoke_checks.ts";

Deno.test("parseTemplateSmokeArguments defaults to all and reads --mode, --dry-run, --keep", () => {
  assertEquals(parseTemplateSmokeArguments([]), { mode: "all", dryRun: false, keep: false });
  assertEquals(parseTemplateSmokeArguments(["--mode", "run"]).mode, "run");
  assertEquals(parseTemplateSmokeArguments(["--mode=aot"]).mode, "aot");
  assertEquals(parseTemplateSmokeArguments(["--mode", "run", "--mode", "all"]).mode, "all");
  assertEquals(parseTemplateSmokeArguments(["--dry-run", "--keep"]), {
    mode: "all",
    dryRun: true,
    keep: true,
  });
});

Deno.test("parseTemplateSmokeArguments rejects bad modes, unknown flags and positionals", () => {
  assertThrows(() => parseTemplateSmokeArguments(["--mode"]), Error, "--mode needs a value");
  assertThrows(() => parseTemplateSmokeArguments(["--mode", "fast"]), Error, "unknown mode");
  assertThrows(() => parseTemplateSmokeArguments(["--mode="]), Error, "--mode needs a value");
  assertThrows(() => parseTemplateSmokeArguments(["--fast"]), Error, "unknown option --fast");
  assertThrows(() => parseTemplateSmokeArguments(["run"]), Error, "unexpected argument");
  assertThrows(() => parseTemplateSmokeArguments(["-x"]), Error, "usage: deno task template:smoke");
});

Deno.test("stepsForMode: run and aot share pack/install/new; all runs every step in order", () => {
  const ids = (mode: "run" | "aot" | "all") => stepsForMode(mode).map((step) => step.id);
  assertEquals(ids("run"), [
    "pack",
    "install",
    "new",
    "build",
    "rebuild",
    "check",
    "codegen",
    "browser",
    "deno-missing",
  ]);
  assertEquals(ids("aot"), ["pack", "install", "new", "publish", "server-smoke"]);
  assertEquals(ids("all"), [...ids("run"), "publish", "server-smoke"]);
});

Deno.test("runnerRid maps Deno's os/arch to .NET runtime identifiers", () => {
  assertEquals(runnerRid("linux", "x86_64"), "linux-x64");
  assertEquals(runnerRid("linux", "aarch64"), "linux-arm64");
  assertEquals(runnerRid("windows", "x86_64"), "win-x64");
  assertEquals(runnerRid("darwin", "aarch64"), "osx-arm64");
  assertThrows(() => runnerRid("freebsd", "x86_64"), Error, "no .NET runtime identifier");
});

Deno.test("gameBinaryName adds .exe on Windows only", () => {
  assertEquals(gameBinaryName("SmokeGame", "linux"), "SmokeGame.Server");
  assertEquals(gameBinaryName("SmokeGame", "windows"), "SmokeGame.Server.exe");
});

Deno.test("findTemplatePackage picks the template package and its version", () => {
  assertEquals(
    findTemplatePackage([
      "ToyArtEngine.Server.0.1.0.nupkg",
      "ToyArtEngine.Templates.0.1.0.nupkg",
      "ToyArtEngine.Client.0.1.0.nupkg",
    ]),
    { file: "ToyArtEngine.Templates.0.1.0.nupkg", version: "0.1.0" },
  );
  assertEquals(
    findTemplatePackage(["ToyArtEngine.Templates.1.2.3-dev.4.nupkg"]).version,
    "1.2.3-dev.4",
  );
  assertThrows(() => findTemplatePackage([]), Error, "found 0 (empty feed)");
  assertThrows(
    () =>
      findTemplatePackage([
        "ToyArtEngine.Templates.0.1.0.nupkg",
        "ToyArtEngine.Templates.0.2.0.nupkg",
      ]),
    Error,
    "found 2",
  );
});

Deno.test("smokeEnvironment isolates NuGet and the .NET CLI home and drops runner settings", () => {
  const env = smokeEnvironment({
    Path: "C:/bin",
    NUGET_PACKAGES: "C:/cache",
    dotnet_cli_home: "C:/home",
    ASPNETCORE_ENVIRONMENT: "Production",
    OTHER: "kept",
  }, "T:/smoke");
  assertEquals(env, {
    Path: "C:/bin",
    OTHER: "kept",
    NUGET_PACKAGES: "T:/smoke/nuget",
    DOTNET_CLI_HOME: "T:/smoke/dotnet",
    DOTNET_NOLOGO: "1",
    DOTNET_CLI_TELEMETRY_OPTOUT: "1",
    DOTNET_SKIP_FIRST_TIME_EXPERIENCE: "1",
  });
});

Deno.test("pathOf and withPath keep the environment's own PATH spelling", () => {
  assertEquals(pathOf({ Path: "a;b" }), "a;b");
  assertEquals(pathOf({ PATH: "a:b" }), "a:b");
  assertEquals(pathOf({}), "");
  assertEquals(withPath({ Path: "a", X: "1" }, "b"), { Path: "b", X: "1" });
  assertEquals(withPath({}, "b"), { PATH: "b" });
});

Deno.test("findExecutable and pathWithout look for deno on Unix and Windows", () => {
  const unixFiles = new Set(["/opt/deno/bin/deno", "/usr/bin/dotnet"]);
  const unixPath = "/usr/local/bin:/opt/deno/bin/:/usr/bin";
  const onUnix = (path: string) => unixFiles.has(path);
  assertEquals(findExecutable("deno", unixPath, "linux", onUnix), "/opt/deno/bin/deno");
  assertEquals(findExecutable("dotnet", unixPath, "linux", onUnix), "/usr/bin/dotnet");
  assertEquals(findExecutable("node", unixPath, "linux", onUnix), null);
  assertEquals(pathWithout("deno", unixPath, "linux", onUnix), "/usr/local/bin:/usr/bin");

  const windowsFiles = new Set([
    "C:/Users/u/.deno/bin/deno.exe",
    "C:/Program Files/dotnet/dotnet.exe",
  ]);
  const windowsPath = "C:/Users/u/.deno/bin;;C:/Program Files/dotnet\\";
  const onWindows = (path: string) => windowsFiles.has(path);
  assertEquals(
    findExecutable("dotnet", windowsPath, "windows", onWindows),
    "C:/Program Files/dotnet/dotnet.exe",
  );
  assertEquals(
    pathWithout("deno", windowsPath, "windows", onWindows),
    ";C:/Program Files/dotnet\\",
  );
  assertEquals(
    findExecutable(
      "deno",
      pathWithout("deno", windowsPath, "windows", onWindows),
      "windows",
      onWindows,
    ),
    null,
  );
});

Deno.test("treeKillCommand uses taskkill /T /F on Windows and a signal elsewhere", () => {
  assertEquals(treeKillCommand(42, "windows"), {
    command: "taskkill",
    args: ["/PID", "42", "/T", "/F"],
  });
  assertEquals(treeKillCommand(42, "linux"), null);
});

Deno.test("snapshotMtimes skips top-level node_modules and dist; diff finds every change", async () => {
  const root = (await Deno.makeTempDir({ prefix: "toyart-template-smoke-test-" }))
    .replaceAll("\\", "/");
  try {
    await Deno.mkdir(`${root}/.toyart/engine/core`, { recursive: true });
    await Deno.mkdir(`${root}/node_modules/x`, { recursive: true });
    await Deno.mkdir(`${root}/dist`, { recursive: true });
    await Deno.mkdir(`${root}/src/dist`, { recursive: true });
    await Deno.writeTextFile(`${root}/deno.json`, "{}\n");
    await Deno.writeTextFile(`${root}/.toyart/engine.stamp`, "0.1.0\n");
    await Deno.writeTextFile(`${root}/.toyart/engine/core/mod.ts`, "export {};\n");
    await Deno.writeTextFile(`${root}/node_modules/x/index.js`, "");
    await Deno.writeTextFile(`${root}/dist/index.html`, "");
    await Deno.writeTextFile(`${root}/src/dist/kept.ts`, "");

    const before = await snapshotMtimes(root);
    assertEquals([...before.keys()].sort(), [
      ".toyart/engine.stamp",
      ".toyart/engine/core/mod.ts",
      "deno.json",
      "src/dist/kept.ts",
    ]);
    assertEquals(describeSnapshotDiff(diffSnapshots(before, await snapshotMtimes(root))), []);

    await Deno.utime(`${root}/deno.json`, new Date(2001, 0, 1), new Date(2001, 0, 1));
    await Deno.remove(`${root}/src/dist/kept.ts`);
    await Deno.writeTextFile(`${root}/main.ts`, "");
    await Deno.writeTextFile(`${root}/dist/index.html`, "changed");
    const after = await snapshotMtimes(root);
    assertEquals(diffSnapshots(before, after), {
      added: ["main.ts"],
      removed: ["src/dist/kept.ts"],
      changed: ["deno.json"],
    });
    assertEquals(describeSnapshotDiff(diffSnapshots(before, after)), [
      "added main.ts",
      "removed src/dist/kept.ts",
      "changed deno.json",
    ]);
  } finally {
    await Deno.remove(root, { recursive: true });
  }
});

const ROOT = {
  imports: {
    "three": "npm:three@0.187.0",
    "vite": "npm:vite@8.3.8",
    "@std/assert": "jsr:@std/assert@1.0.19",
  },
};

const PACKAGE_MAP: PackageImportMapLike = {
  engine: {
    "@toyart/engine": "./.toyart/engine/engine/mod.ts",
    "@toyart/engine/vite": "./.toyart/engine/engine/vite.ts",
  },
  dependencies: { "three": "npm:three@0.187.0", "vite": "npm:vite@8.3.8" },
  compilerOptions: { jsx: "react-jsx", jsxImportSource: "preact" },
};

const SYNCED_GAME = {
  imports: {
    "@toyart/engine": "./.toyart/engine/engine/mod.ts",
    "@toyart/engine/vite": "./.toyart/engine/engine/vite.ts",
    "three": "npm:three@0.187.0",
    "vite": "npm:vite@8.3.8",
    "my-lib": "npm:my-lib@1.0.0",
  },
  compilerOptions: { jsx: "react-jsx", jsxImportSource: "preact", strict: true },
};

Deno.test("managedImportProblems accepts a synced Game with its own keys", () => {
  assertEquals(managedImportProblems(SYNCED_GAME, ROOT, PACKAGE_MAP), []);
  assertEquals(managedImportProblems(SYNCED_GAME, ROOT, null), []);
});

Deno.test("managedImportProblems names stale, missing and wrong Managed Imports", () => {
  const game = {
    imports: {
      "@toyart/engine": "../packages/engine/mod.ts",
      "@toyart/old": "./.toyart/engine/old/mod.ts",
      "three": "npm:three@0.180.0",
    },
    compilerOptions: { jsx: "react" },
  };
  const problems = managedImportProblems(game, ROOT, PACKAGE_MAP);
  assertEquals(problems, [
    '@toyart/engine is "../packages/engine/mod.ts", not inside ./.toyart/engine/',
    "@toyart/old is not an engine export (stale Managed Import)",
    "@toyart/engine/vite is missing",
    "vite is missing",
    'three is "npm:three@0.180.0", the root deno.json "npm:three@0.187.0"',
    'compilerOptions.jsx is "react", the package says "react-jsx"',
    'compilerOptions.jsxImportSource is null, the package says "preact"',
  ]);
});

Deno.test("managedImportProblems flags a package map that disagrees with the root", () => {
  const map = {
    ...PACKAGE_MAP,
    dependencies: { ...PACKAGE_MAP.dependencies, three: "npm:three@1.0.0" },
  };
  const problems = managedImportProblems(SYNCED_GAME, ROOT, map);
  assert(
    problems.some((line) => line.startsWith("import-map.json has three")),
    problems.join("\n"),
  );
  assertEquals(managedImportProblems({}, ROOT, null), ["client/deno.json has no @toyart/* import"]);
});

Deno.test("expectedFailureProblem wants a non-zero exit naming the code", () => {
  assertEquals(
    expectedFailureProblem({ code: 1, output: "error TAE9701: Deno not found" }, "TAE9701"),
    null,
  );
  assertEquals(
    expectedFailureProblem({ code: 0, output: "" }, "TAE9701"),
    "the build succeeded; expected a failure with TAE9701",
  );
  assertEquals(
    expectedFailureProblem({ code: 1, output: "error CS1002" }, "TAE9701"),
    "the build failed (exit 1) without naming TAE9701",
  );
});

/** A walk on the yard that passes every check. */
const GOOD_YARD_WALK = {
  revision: 1,
  colliderKinds: ["heightfield", "capsule"],
  feetY: 1.2,
  groundY: 1.0,
  walkedM: 3.5,
  proxyHitErrorM: 0.01,
  consoleErrors: [],
};

Deno.test("criticalYardProblems passes a walk on the terrain and names every problem", () => {
  const good = GOOD_YARD_WALK;
  assertEquals(criticalYardProblems(good), []);
  assertEquals(criticalYardProblems({ ...good, colliderKinds: ["sphere"] }), []);
  const bad = criticalYardProblems({
    ...good,
    revision: 0,
    colliderKinds: ["box"],
    feetY: 2,
    groundY: 1,
  });
  assertEquals(bad.length, 3);
  assert(bad[0].includes("revision 0"));
  assert(bad[1].includes("tree or rock"));
  assert(bad[2].includes("more than 0.3 m"));
  assertEquals(
    criticalYardProblems({ ...good, groundY: null }),
    ["the Player Character is outside the terrain"],
  );
});

Deno.test("criticalYardProblems fails a character that did not walk", () => {
  const problems = criticalYardProblems({ ...GOOD_YARD_WALK, walkedM: 0.02 });
  assertEquals(problems.length, 1);
  assert(problems[0].includes("walked 0.020 m"), problems[0]);
});

Deno.test("criticalYardProblems fails a ray that misses the tree or rock proxy", () => {
  assertEquals(criticalYardProblems({ ...GOOD_YARD_WALK, proxyHitErrorM: null }), [
    "a ray aimed at a tree or rock proxy hit nothing",
  ]);
  const far = criticalYardProblems({ ...GOOD_YARD_WALK, proxyHitErrorM: 0.4 });
  assertEquals(far.length, 1);
  assert(far[0].includes("0.400 m from its surface"), far[0]);
});

Deno.test("criticalYardProblems fails console errors on the yard page", () => {
  const problems = criticalYardProblems({ ...GOOD_YARD_WALK, consoleErrors: ["boom"] });
  assertEquals(problems.length, 1);
  assert(problems[0].startsWith("console errors:") && problems[0].includes("boom"), problems[0]);
});
