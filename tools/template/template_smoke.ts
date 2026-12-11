/**
 * `deno task template:smoke [--template <shortName>] [--mode run|aot|all]` (QA-15, M07 contract
 * §10.2, M16 §20.3): makes a Game the way Game Developers make one and proves it works, in a fresh
 * temp folder. `--template` picks the base template `toyart-game` (default) or a Starter Template
 * (`toyart-sidescroller`, `toyart-topdown`, `toyart-openworld`; TAE9710 for another name).
 *
 * 1. `dotnet pack` the engine into `<temp>/feed`, `dotnet new install` the template package into a
 *    custom hive (the user's template list stays untouched).
 * 2. `dotnet new <template> -n <Game> --engine-source <feed>` (`SmokeGame` for the base,
 *    `SmokeSidescroller` and so on for the starters).
 * 3. `run`: the first `dotnet build` syncs the client (Engine Stamp, engine copy, Managed Imports
 *    equal to the engine repo's import maps, I3); a second build changes no file under `client/`
 *    (I2); `deno task check` and `deno task codegen:check` (the committed Game protocol matches
 *    `protocol/schema.ts`, M10 §16.2) in `client/`; `dotnet test` of the Game's solution (its
 *    `Server.Tests` RoomFixture tests) and `deno task test` in `client/` (M16 §19.3);
 *    `dotnet run` in Development, then Playwright (SwiftShader
 *    Chromium) waits for `window.__toyart.state().ready`, then for the automatic Room join
 *    (`__toyart.state().room.status === "connected"` with a Room id; reported past 10 s, M09
 *    §15.3, and failed past 60 s), then F1 enters Edit Mode
 *    (`[data-toyart-editor]`, M08 §21.3) and F1 again leaves it, with no console errors (the base
 *    template then also checks its generated yard and its Open World); the process tree is
 *    stopped; an automation build served by `vite preview` reports its First Playable Set
 *    (`__toyart.loadReport()`), checked against the 3 MB download budget (TAE9730, M22 §18,
 *    `template_smoke_download.ts`); the Starter Templates' start Level at `low` and `high` within
 *    the frame budget, against `dotnet run` again (TAE9733, M23 §3.2,
 *    `template_smoke_frame_budget.ts`; the base template skips it); a build with Deno removed
 *    from PATH (stamp deleted) fails with TAE9701 (DEV-21).
 * 4. `aot`: `dotnet publish -c Release -r <runner rid>` and the `server:smoke` checks
 *    (`tools/server/aot_smoke.ts`) on the Game binary.
 * 5. `docker` (opt-in, M17 §14.3; `all` stays `run` + `aot`): the Game is generated with
 *    `--engine-source engine-feed` and the packages copied there, then `template_smoke_docker.ts`
 *    builds its image (≤ 100,000,000 bytes, TAE9715), runs it on a volume and checks that an
 *    Account survives a container replacement (TAE9716 without Docker).
 *
 * Package sources (M17 §12.4): `--packages <dir>` uses the `.nupkg` files there instead of
 * packing; `--feed <url> --version <v>` installs the template and the engine from a remote feed
 * (with `TOYART_FEED_TOKEN` as the feed's password in a temp `nuget.config`). The first build also
 * checks that the synced `engine_version.g.ts` carries the package version (M17 §4.1).
 *
 * Every Game step runs with `NUGET_PACKAGES` and `DOTNET_CLI_HOME` inside the temp folder, so a
 * repacked 0.1.0 never comes from a stale cache. The feed, the hive and the Game live in the run's
 * own temp folder, and the Game server and its Vite dev server listen on free ports, so smoke runs
 * of different checkouts (worktrees) can run at the same time. The repo pack itself uses the normal NuGet cache
 * (the CI job caches it for that restore). `--dry-run` prints the steps; `--keep` keeps the temp
 * folder. Not part of `deno task test` or `ci`: it needs the .NET SDK, Playwright's Chromium and
 * minutes.
 *
 * @module
 */

import { chromium, type Page } from "playwright";
import { SWIFTSHADER_FLAGS } from "../../apps/sandbox/e2e/browser_flags.ts";
import { runNegativeSmoke, runPositiveSmoke } from "../server/aot_smoke.ts";
import { findFreePort, waitForHttp } from "../server/smoke_checks.ts";
import { createLinePrefixer, timeoutWithin } from "./smoke_output.ts";
import { checkCriticalYard } from "./template_smoke_critical.ts";
import { checkOpenWorld } from "./template_smoke_open_world.ts";
import { toolchainErrors } from "../toolchain/toolchain_errors.ts";
import { DockerSmoke } from "./template_smoke_docker.ts";
import { checkTemplateDownload } from "./template_smoke_download.ts";
import {
  checkTemplateFrameBudget,
  FRAME_BUDGET_STEP_MS,
  STARTER_START_LEVELS,
} from "./template_smoke_frame_budget.ts";
import { readBudgets } from "../perf/budgets.ts";
import {
  engineVersionProblem,
  FEED_TOKEN_VARIABLE,
  feedNuGetConfig,
  packageFiles,
  SYNCED_ENGINE_VERSION_PATH,
} from "./template_smoke_packages.ts";
import {
  checksBaseLevels,
  type PackageSource,
  parseTemplateSmokeArguments,
  smokeGameName,
  type SmokeMode,
  type SmokeStepId,
  stepsForMode,
  type TemplateShortName,
} from "./template_smoke_arguments.ts";
import {
  describeSnapshotDiff,
  diffSnapshots,
  expectedFailureProblem,
  findExecutable,
  findTemplatePackage,
  gameBinaryName,
  managedImportProblems,
  type PackageImportMapLike,
  pathOf,
  pathWithout,
  runnerRid,
  smokeEnvironment,
  snapshotMtimes,
  treeKillCommand,
  withPath,
} from "./template_smoke_checks.ts";

/**
 * The whole browser step (server start, Vite, first Frame). The CI `template` job has 10 minutes
 * and spends about 5 on setup, pack, builds and `deno task check` before this step, so a hang must
 * fail here, with the Game server output, before GitHub cancels the job.
 */
const BROWSER_BUDGET_MS = 210_000;
/** `dotnet run` restores and compiles before `/healthz` answers (the Game is already built). */
const SERVER_TIMEOUT_MS = 150_000;
/** The Game server starts Vite; its first answer waits for the npm packages and the dep scan. */
const CLIENT_TIMEOUT_MS = 90_000;
/** SwiftShader on a CI runner compiles shaders slowly before the first Frame. */
const READY_TIMEOUT_MS = 90_000;
/** M09 §15.3: the Game auto-joins a Room this soon after its first Frame (reported, not failed). */
const ROOM_TARGET_MS = 10_000;
/**
 * The hang guard of the Room join (ADR 0136: runner speed never fails a check). A slow runner's
 * first Vite answer once took the join past {@link ROOM_TARGET_MS}.
 */
const ROOM_TIMEOUT_MS = 60_000;
/** How often {@link roomJoined} reads the Room state, ms. */
const ROOM_POLL_MS = 100;

const REPO_ROOT = localPath(new URL("../../", import.meta.url));

/** The local path of a file: URL without a trailing slash ("/D:/repo/" becomes "D:/repo"). */
function localPath(url: URL): string {
  return decodeURIComponent(url.pathname).replace(/^\/([A-Za-z]:)/, "$1").replace(/\/$/, "");
}

/** Everything the steps share. */
interface SmokeContext {
  /** The template short name (`dotnet new <template>`). */
  readonly template: TemplateShortName;
  /** The generated Game's name (`dotnet new -n`). */
  readonly gameName: string;
  readonly mode: SmokeMode;
  /** Where the engine packages come from (`--packages`, `--feed`). */
  readonly source: PackageSource;
  readonly temp: string;
  /** The folder with the `.nupkg` files (`<temp>/feed`, or `--packages`); unused with `--feed`. */
  readonly feed: string;
  readonly hive: string;
  readonly game: string;
  readonly server: string;
  readonly client: string;
  readonly publish: string;
  /** The parent environment with the isolated NuGet and .NET CLI folders. */
  readonly env: Record<string, string>;
  /** Absolute `dotnet` (found on the original PATH, so the Deno-missing PATH still runs it). */
  readonly dotnet: string;
  /** The running Deno. */
  readonly deno: string;
  /** Set by `pack`: the version of every package in the feed. */
  packageVersion: string;
  /** The docker steps (`--mode docker`), else null. */
  readonly docker: DockerSmoke | null;
}

function isFile(path: string): boolean {
  try {
    return Deno.statSync(path).isFile;
  } catch {
    return false;
  }
}

/** A finished command: exit code and (when captured) its output. */
interface CommandResult {
  readonly code: number;
  readonly output: string;
}

/** Runs `command args` in `cwd` with exactly `env`; output goes to the console unless captured. */
async function run(
  command: string,
  args: readonly string[],
  options: { cwd: string; env: Record<string, string>; capture?: boolean },
): Promise<CommandResult> {
  console.log(`$ ${[command, ...args].join(" ")}   (in ${options.cwd})`);
  const output = await new Deno.Command(command, {
    args: [...args],
    cwd: options.cwd,
    env: options.env,
    clearEnv: true,
    stdin: "null",
    stdout: options.capture ? "piped" : "inherit",
    stderr: options.capture ? "piped" : "inherit",
  }).output();
  const decoder = new TextDecoder();
  const text = options.capture ? decoder.decode(output.stdout) + decoder.decode(output.stderr) : "";
  return { code: output.code, output: text };
}

/** Like {@link run} but throws on a non-zero exit. */
async function runOk(
  command: string,
  args: readonly string[],
  options: { cwd: string; env: Record<string, string> },
): Promise<void> {
  const result = await run(command, args, options);
  if (result.code !== 0) {
    throw new Error(`${command} ${args.join(" ")} exited with code ${result.code}`);
  }
}

async function readJson<T>(path: string): Promise<T> {
  return JSON.parse(await Deno.readTextFile(path)) as T;
}

/**
 * The package source (M17 §12.4): packs the repo into `<temp>/feed` (default), reads the version
 * from the `--packages` folder, or takes `--version` for a `--feed` (and, when
 * `TOYART_FEED_TOKEN` is set, writes `<temp>/nuget.config` with the feed's credentials).
 */
async function pack(context: SmokeContext): Promise<void> {
  const source = context.source;
  if (source.kind === "feed") {
    context.packageVersion = source.version;
    const token = context.env[FEED_TOKEN_VARIABLE];
    if (token !== undefined && token !== "") {
      await Deno.writeTextFile(`${context.temp}/nuget.config`, feedNuGetConfig(source.url, token));
      console.log(`template:smoke: ${context.temp}/nuget.config holds the feed credentials`);
    }
    return;
  }
  if (source.kind === "pack") {
    // The repo restore uses the normal NuGet cache (CI caches it); only the Game is isolated.
    await runOk(context.dotnet, ["pack", "-c", "Release", "-o", context.feed], {
      cwd: REPO_ROOT,
      env: { ...Deno.env.toObject(), DOTNET_NOLOGO: "1", DOTNET_CLI_TELEMETRY_OPTOUT: "1" },
    });
  }
  const files: string[] = [];
  for await (const entry of Deno.readDir(context.feed)) if (entry.isFile) files.push(entry.name);
  context.packageVersion = findTemplatePackage(files).version;
}

async function install(context: SmokeContext): Promise<void> {
  const source = context.source;
  const packageArguments = source.kind === "feed"
    ? [`ToyArtEngine.Templates::${source.version}`, "--add-source", source.url]
    : [
      `${context.feed}/${
        findTemplatePackage([...Deno.readDirSync(context.feed)].map((entry) => entry.name)).file
      }`,
    ];
  await runOk(context.dotnet, [
    "new",
    "install",
    ...packageArguments,
    "--debug:custom-hive",
    context.hive,
  ], { cwd: context.temp, env: context.env });
}

/** The Game's `--engine-source`: the feed URL, `engine-feed` inside the Game (docker), or the folder. */
function engineSource(context: SmokeContext): string {
  if (context.source.kind === "feed") return context.source.url;
  return context.mode === "docker" ? "engine-feed" : context.feed;
}

async function generate(context: SmokeContext): Promise<void> {
  await runOk(context.dotnet, [
    "new",
    context.template,
    "-n",
    context.gameName,
    "-o",
    context.game,
    "--engine-source",
    engineSource(context),
    "--debug:custom-hive",
    context.hive,
  ], { cwd: context.temp, env: context.env });
  if (context.mode !== "docker") return;
  // M17 §14.3: the relative feed resolves inside the Docker build context.
  await Deno.mkdir(`${context.game}/engine-feed`, { recursive: true });
  const files = packageFiles([...Deno.readDirSync(context.feed)].map((entry) => entry.name));
  for (const file of files) {
    await Deno.copyFile(`${context.feed}/${file}`, `${context.game}/engine-feed/${file}`);
  }
  console.log(
    `template:smoke: copied ${files.length} packages into ${context.gameName}/engine-feed/`,
  );
}

function dotnetBuild(context: SmokeContext, env = context.env, capture = false) {
  return run(context.dotnet, ["build", context.server], { cwd: context.game, env, capture });
}

/** First build: Client Sync wrote the stamp, the engine copy and the Managed Imports (§4, I3). */
async function firstBuild(context: SmokeContext): Promise<void> {
  const result = await dotnetBuild(context);
  if (result.code !== 0) throw new Error(`the first dotnet build exited with ${result.code}`);
  const stamp = (await Deno.readTextFile(`${context.client}/.toyart/engine.stamp`)).trim();
  if (stamp !== context.packageVersion) {
    throw new Error(`the Engine Stamp is ${stamp}, the package version ${context.packageVersion}`);
  }
  for (const file of ["core/mod.ts", "engine/mod.ts"]) {
    if (!isFile(`${context.client}/.toyart/engine/${file}`)) {
      throw new Error(`Client Sync did not copy .toyart/engine/${file}`);
    }
  }
  // M17 §4.1: the packed engine_version.g.ts carries the package version (pre-release included).
  const versionProblem = engineVersionProblem(
    await Deno.readTextFile(`${context.client}/${SYNCED_ENGINE_VERSION_PATH}`),
    context.packageVersion,
  );
  if (versionProblem !== null) throw new Error(versionProblem);
  const mapPath = `${REPO_ROOT}/server/src/ToyArtEngine.Client/import-map.json`;
  const problems = managedImportProblems(
    await readJson(`${context.client}/deno.json`),
    await readJson(`${REPO_ROOT}/deno.json`),
    await readJson<PackageImportMapLike>(mapPath),
  );
  if (problems.length > 0) {
    throw new Error(`the Managed Imports differ from the engine:\n  ${problems.join("\n  ")}`);
  }
  console.log(`template:smoke: Client Sync ${stamp}, Managed Imports equal the engine's`);
}

/** Second build: no file under `client/` (outside `node_modules/` and `dist/`) changes (I2). */
async function secondBuild(context: SmokeContext): Promise<void> {
  const before = await snapshotMtimes(context.client);
  const result = await dotnetBuild(context);
  if (result.code !== 0) throw new Error(`the second dotnet build exited with ${result.code}`);
  const changes = describeSnapshotDiff(diffSnapshots(before, await snapshotMtimes(context.client)));
  if (changes.length > 0) {
    throw new Error(`the second build touched client/:\n  ${changes.join("\n  ")}`);
  }
  console.log(`template:smoke: the second build changed none of ${before.size} client files`);
}

async function check(context: SmokeContext): Promise<void> {
  await runOk(context.deno, ["task", "check"], { cwd: context.client, env: context.env });
}

/** M10 §16.2: the Game's codegen runs from the synced engine and finds its files up to date. */
async function codegen(context: SmokeContext): Promise<void> {
  await runOk(context.deno, ["task", "codegen:check"], { cwd: context.client, env: context.env });
}

/**
 * M16 §19.3: the Game's own tests pass: `dotnet test` of its solution (the RoomFixture tests in
 * `Server.Tests/`), then `deno task test` in `client/` (the `createTestWorld` tests).
 */
async function test(context: SmokeContext): Promise<void> {
  await runOk(context.dotnet, ["test", "--solution", `${context.game}/${context.gameName}.slnx`], {
    cwd: context.game,
    env: context.env,
  });
  await runOk(context.deno, ["task", "test"], { cwd: context.client, env: context.env });
}

/**
 * Reads `stream` into `into` and also echoes it to the console as `[game] ` lines while it runs,
 * so a job cancelled during a hang still shows what the Game server printed.
 */
async function collect(stream: ReadableStream<Uint8Array>, into: string[]): Promise<void> {
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  const prefixer = createLinePrefixer("[game] ");
  for await (const chunk of stream) {
    const text = decoder.decode(chunk, { stream: true });
    into.push(text);
    await Deno.stdout.write(encoder.encode(prefixer.push(text)));
  }
  await Deno.stdout.write(encoder.encode(prefixer.flush()));
}

/** Stops `process` and its children (`taskkill /T /F` on Windows, SIGTERM elsewhere). */
async function stopTree(process: Deno.ChildProcess): Promise<void> {
  const kill = treeKillCommand(process.pid, Deno.build.os);
  if (kill !== null) {
    await new Deno.Command(kill.command, { args: [...kill.args], stdout: "null", stderr: "null" })
      .output().catch(() => {});
  }
  try {
    process.kill("SIGTERM");
  } catch {
    // already exited
  }
  await process.status;
}

/** `dotnet run` in Development, then the first Frame in Chromium with no console errors. */
async function browser(context: SmokeContext): Promise<void> {
  await withGameServer(context, BROWSER_BUDGET_MS, async (origin, deadline) => {
    await firstFrame(origin, deadline, checksBaseLevels(context.template));
    console.log("template:smoke: the Game reached its first Frame with no console errors");
  });
}

/**
 * M23 §3.2: the Starter Template's start Level at `low` and `high` within the frame budget
 * (TAE9733), with the report `frame-budget-<template>.json` in `TOYART_TEMPLATE_REPORT_DIR`.
 */
async function frameBudget(context: SmokeContext): Promise<void> {
  const startLevel = STARTER_START_LEVELS[context.template];
  if (startLevel === undefined) throw new Error(`${context.template} has no frame-budget case`);
  const budgets = await readBudgets();
  await withGameServer(context, FRAME_BUDGET_STEP_MS, async (origin, deadline) => {
    await checkTemplateFrameBudget({
      template: context.template,
      origin,
      startLevel,
      budgets,
      reportDir: Deno.env.get("TOYART_TEMPLATE_REPORT_DIR") ?? null,
      deadline,
    });
    console.log(`template:smoke: ${startLevel} is within the frame budget at low and high`);
  });
}

/**
 * `dotnet run` in Development on a free port (its Vite on another), then `use(origin, deadline)`
 * once `/healthz` and the client answer; every wait ends `budgetMs` after the start. A failure
 * carries the Game server's output; the process tree is stopped in every case.
 */
async function withGameServer(
  context: SmokeContext,
  budgetMs: number,
  use: (origin: string, deadline: number) => Promise<void>,
): Promise<void> {
  const deadline = Date.now() + budgetMs;
  const origin = `http://127.0.0.1:${findFreePort()}`;
  // The Game's Vite dev server on a free port too (Server/appsettings.Development.json says 5173),
  // so a smoke run never meets a dev server or another smoke run on the fixed port.
  const vitePort = findFreePort();
  const process = new Deno.Command(context.dotnet, {
    args: [
      "run",
      "--no-launch-profile",
      "--project",
      context.server,
      "--",
      "--urls",
      origin,
      ...viteOnPortArguments(vitePort),
    ],
    cwd: context.game,
    env: { ...context.env, ASPNETCORE_ENVIRONMENT: "Development" },
    clearEnv: true,
    stdin: "null",
    stdout: "piped",
    stderr: "piped",
  }).spawn();
  const log: string[] = [];
  const reading = Promise.all([collect(process.stdout, log), collect(process.stderr, log)]);
  const exited = process.status.then((status) => {
    throw new Error(`the Game server exited early (code ${status.code})`);
  });
  exited.catch(() => {}); // observed through the races below
  try {
    await Promise.race([
      (async () => {
        await waitForHttp(`${origin}/healthz`, async (response) => {
          await response.body?.cancel();
          return response.status === 200;
        }, { timeoutMs: timeoutWithin(deadline, Date.now(), SERVER_TIMEOUT_MS), intervalMs: 500 });
        // The Dev Proxy answers 502 until the Vite it started serves index.html.
        await waitForHttp(`${origin}/`, async (response) => {
          const text = await response.text();
          return response.status === 200 && /<html/i.test(text);
        }, {
          timeoutMs: timeoutWithin(deadline, Date.now(), CLIENT_TIMEOUT_MS),
          intervalMs: 1_000,
        });
      })(),
      exited,
    ]);
    await Promise.race([use(origin, deadline), exited]);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`${reason}\n--- Game server output ---\n${log.join("")}`);
  } finally {
    await stopTree(process);
    await reading.catch(() => {});
  }
}

/**
 * Game server configuration arguments that move the Dev Proxy and the Vite it starts
 * (`deno task dev:vite`, then `--port <port>` appended) to `port`.
 */
function viteOnPortArguments(port: number): string[] {
  return [
    `--ToyArt:Dev:ViteUrl=http://localhost:${port}`,
    "--ToyArt:Dev:ViteArguments:2=--port",
    `--ToyArt:Dev:ViteArguments:3=${port}`,
  ];
}

/**
 * Opens `origin` in SwiftShader Chromium and waits for `__toyart.state().ready`, failing on errors;
 * every wait ends by `deadline`. With `baseLevels` (the base template) it then checks the
 * generated yard and the Open World.
 */
async function firstFrame(origin: string, deadline: number, baseLevels: boolean): Promise<void> {
  const chrome = await chromium.launch({ args: [...SWIFTSHADER_FLAGS] });
  try {
    const page = await chrome.newPage({ viewport: { width: 640, height: 360 } });
    page.setDefaultTimeout(timeoutWithin(deadline, Date.now(), READY_TIMEOUT_MS));
    const errors: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
    await page.goto(`${origin}/`, {
      timeout: timeoutWithin(deadline, Date.now(), READY_TIMEOUT_MS),
    });
    await page.waitForFunction(
      () =>
        (globalThis as unknown as { __toyart?: { state(): { ready: boolean } } }).__toyart
          ?.state().ready === true,
      undefined,
      { timeout: timeoutWithin(deadline, Date.now(), READY_TIMEOUT_MS) },
    );
    await roomJoined(page, deadline);
    await editorRoundTrip(page, deadline);
    if (errors.length > 0) throw new Error(`console errors:\n  ${errors.join("\n  ")}`);
    // Close the first page before the next ones: left open, it keeps rendering in SwiftShader on
    // the same CPU and alone took the yard page past its 90 s ready wait on a CI runner.
    await page.close();
    if (!baseLevels) return;
    // M12 §15.2: the generated yard is playable (exit criterion 4).
    await checkCriticalYard(chrome, origin, timeoutWithin(deadline, Date.now(), READY_TIMEOUT_MS));
    // M13 §17: the template's Open World streams and settles.
    await checkOpenWorld(chrome, origin, timeoutWithin(deadline, Date.now(), READY_TIMEOUT_MS));
  } finally {
    await chrome.close();
  }
}

/** `__toyart.state().room` of the page (M09 §11.6). */
type RoomProbe = { __toyart?: { state(): { room?: { status: string; roomId: string | null } } } };

/**
 * M09 §15.3: after the first Frame the template Game signs in, connects to `/ws` and quick joins a
 * Room of its start Level by itself, within {@link ROOM_TARGET_MS}: a slower join is reported, and
 * only {@link ROOM_TIMEOUT_MS} fails the check. The check polls on a timer,
 * not in `requestAnimationFrame` (Playwright's default): a SwiftShader page may run no Frame for
 * seconds while its GPU process works, and the Room state does not depend on Frames.
 */
async function roomJoined(page: Page, deadline: number): Promise<void> {
  const started = Date.now();
  await page.waitForFunction(
    () => {
      const room = (globalThis as unknown as RoomProbe).__toyart?.state().room;
      return room?.status === "connected" && room.roomId !== null;
    },
    undefined,
    { polling: ROOM_POLL_MS, timeout: timeoutWithin(deadline, Date.now(), ROOM_TIMEOUT_MS) },
  );
  const joinMs = Date.now() - started;
  console.log(`template:smoke: the Game auto-joined a Room in ${(joinMs / 1000).toFixed(1)} s`);
  if (joinMs > ROOM_TARGET_MS) {
    console.warn(
      `template:smoke: the Room join took longer than the ${
        ROOM_TARGET_MS / 1000
      } s of M09 §15.3 ` +
        "(reported only, ADR 0136)",
    );
  }
}

/** `__toyart.state().editor.mode` of the page. */
type EditorModeProbe = { __toyart?: { state(): { editor?: { mode: string } } } };

/**
 * M08 §21.3 (the editor e2e against the template Game): F1 after the first Frame mounts
 * `[data-toyart-editor]` and enters Edit Mode (the template keeps the default policy "dev"); F1
 * again leaves it.
 */
async function editorRoundTrip(page: Page, deadline: number): Promise<void> {
  const timeout = () => timeoutWithin(deadline, Date.now(), READY_TIMEOUT_MS);
  const waitForMode = (mode: string) =>
    page.waitForFunction(
      (wanted) =>
        (globalThis as unknown as EditorModeProbe).__toyart?.state().editor?.mode === wanted,
      mode,
      { timeout: timeout() },
    );
  await page.locator("canvas").first().focus().catch(() => {});
  await page.keyboard.press("F1");
  await page.locator("[data-toyart-editor]").waitFor({ timeout: timeout() });
  await waitForMode("edit");
  await page.keyboard.press("F1");
  await waitForMode("play");
  console.log("template:smoke: F1 entered and left Edit Mode");
}

/** A build with Deno removed from PATH (and no stamp, so Client Sync must run) fails with TAE9701. */
async function denoMissing(context: SmokeContext): Promise<void> {
  await Deno.remove(`${context.client}/.toyart/engine.stamp`).catch(() => {});
  const path = pathWithout("deno", pathOf(context.env), Deno.build.os, isFile);
  if (findExecutable("deno", path, Deno.build.os, isFile) !== null) {
    throw new Error("could not remove Deno from PATH");
  }
  const result = await dotnetBuild(context, withPath(context.env, path), true);
  const problem = expectedFailureProblem(result, "TAE9701");
  if (problem !== null) throw new Error(`${problem}\n--- build output ---\n${result.output}`);
  console.log("template:smoke: the build without Deno failed early with TAE9701");
}

async function publish(context: SmokeContext): Promise<void> {
  const rid = runnerRid(Deno.build.os, Deno.build.arch);
  await runOk(context.dotnet, [
    "publish",
    context.server,
    "-c",
    "Release",
    "-r",
    rid,
    "-o",
    context.publish,
    // MessagePack's summary trim and AOT warnings are silenced by ToyArtEngine.Protocol's
    // buildTransitive targets; if they come back, the publish fails here (%3B is MSBuild's ";").
    "-p:WarningsAsErrors=IL2104%3BIL3053",
  ], { cwd: context.game, env: context.env });
}

async function serverSmoke(context: SmokeContext): Promise<void> {
  const binary = `${context.publish}/${gameBinaryName(context.gameName, Deno.build.os)}`;
  if (!isFile(binary)) throw new Error(`dotnet publish wrote no ${binary}`);
  await runNegativeSmoke(binary);
  await runPositiveSmoke(binary);
  console.log("template:smoke: the Game binary passed the server:smoke checks");
}

/** A runner for one docker step (M17 §14.3); the context has a {@link DockerSmoke} in docker mode. */
function dockerStep(
  step: (docker: DockerSmoke) => Promise<void>,
): (context: SmokeContext) => Promise<void> {
  return (context) => {
    if (context.docker === null) throw new Error("docker steps run only with --mode docker");
    return step(context.docker);
  };
}

const STEP_RUNNERS: Readonly<Record<SmokeStepId, (context: SmokeContext) => Promise<void>>> = {
  "pack": pack,
  "install": install,
  "new": generate,
  "build": firstBuild,
  "rebuild": secondBuild,
  "check": check,
  "codegen": codegen,
  "test": test,
  "browser": browser,
  "download": (context) =>
    checkTemplateDownload({
      template: context.template,
      client: context.client,
      temp: context.temp,
      deno: context.deno,
      env: context.env,
    }).then(() => {}),
  "frame-budget": frameBudget,
  "deno-missing": denoMissing,
  "publish": publish,
  "server-smoke": serverSmoke,
  "docker-build": dockerStep((docker) => docker.build()),
  "docker-run": dockerStep((docker) => docker.run()),
  "docker-restart": dockerStep((docker) => docker.restart()),
};

/** The absolute "/"-separated path of the `--packages` folder, or `<temp>/feed`. */
function packageFolder(source: PackageSource, temp: string): string {
  if (source.kind !== "folder") return `${temp}/feed`;
  return Deno.realPathSync(source.dir).replaceAll("\\", "/");
}

async function main(args: readonly string[]): Promise<number> {
  let options;
  try {
    options = parseTemplateSmokeArguments(args);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    return 2;
  }
  const steps = stepsForMode(options.mode, options.template, options.source);
  const label = `--template ${options.template} --mode ${options.mode}`;
  if (options.dryRun) {
    console.log(`template:smoke ${label} would run:`);
    steps.forEach((step, index) => console.log(`  ${index + 1}. ${step.id}: ${step.title}`));
    return 0;
  }
  const parentEnv = Deno.env.toObject();
  const dotnet = findExecutable("dotnet", pathOf(parentEnv), Deno.build.os, isFile);
  if (dotnet === null) {
    console.error("template:smoke needs the .NET SDK (dotnet on PATH)");
    return 1;
  }
  const dockerPath = findExecutable("docker", pathOf(parentEnv), Deno.build.os, isFile);
  if (options.mode === "docker" && dockerPath === null) {
    // Fail before minutes of packing (M17 §14.3).
    console.error(toolchainErrors.dockerNotFound({ command: "docker" }).message);
    return 1;
  }
  const temp = (await Deno.makeTempDir({ prefix: "toyart-template-smoke-" })).replaceAll("\\", "/");
  const gameName = smokeGameName(options.template);
  const game = `${temp}/${gameName}`;
  const env = smokeEnvironment(parentEnv, temp);
  const context: SmokeContext = {
    template: options.template,
    gameName,
    mode: options.mode,
    source: options.source,
    temp,
    feed: packageFolder(options.source, temp),
    hive: `${temp}/hive`,
    game,
    server: `${game}/Server`,
    client: `${game}/client`,
    publish: `${temp}/publish`,
    env,
    dotnet,
    deno: Deno.execPath(),
    packageVersion: "",
    docker: options.mode === "docker"
      ? new DockerSmoke({ docker: dockerPath, game, env, keep: options.keep })
      : null,
  };
  const started = Date.now();
  try {
    for (const [index, step] of steps.entries()) {
      console.log(`\ntemplate:smoke [${index + 1}/${steps.length}] ${step.title}`);
      const stepStarted = Date.now();
      await STEP_RUNNERS[step.id](context);
      console.log(
        `template:smoke: ${step.id} took ${Math.round((Date.now() - stepStarted) / 1000)} s`,
      );
    }
    console.log(
      `\ntemplate:smoke ${label} passed in ${Math.round((Date.now() - started) / 1000)} s`,
    );
    return 0;
  } catch (error) {
    console.error(`template:smoke failed: ${error instanceof Error ? error.message : error}`);
    return 1;
  } finally {
    await context.docker?.cleanup();
    if (options.keep) {
      console.log(`template:smoke: kept ${temp}`);
    } else {
      await Deno.remove(temp, { recursive: true }).catch(() => {});
    }
  }
}

if (import.meta.main) Deno.exit(await main(Deno.args));
