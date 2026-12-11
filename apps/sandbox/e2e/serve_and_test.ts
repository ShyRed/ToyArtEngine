/**
 * `deno task e2e`: build the sandbox, the demo game and the examples app, serve each with `vite
 * preview` (sandbox on port 4173, demo on port 4174, examples on port 4175) and run the Playwright
 * tests in `apps/sandbox/e2e/*.e2e.ts`, `apps/demo/e2e/*.e2e.ts` and `apps/examples/e2e/*.e2e.ts`
 * (QA-03, §14.4 of the M01 contract, §15.5 of the M02 contract, §13.4 and §16.3 of the M03
 * contract, §21 of the M16 contract).
 *
 * 1. Skipped (exit 0) unless `TOYART_E2E=1`, so `deno task ci` stays green on machines without
 *    Playwright browsers. CI sets `TOYART_E2E=1` on the Linux job after `deno task e2e:install`.
 * 2. `deno task build` (every app) with `VITE_TOYART_AUTOMATION=true`, so the production builds
 *    honor `?automation=1` and `?debug=1` (owner decision, M01 §8.5).
 * 3. `vite preview --port <port> --strictPort` for each app that has tests to run, then wait until
 *    they answer. Steps 2 and 3 skip an app whose selected files are all self-served
 *    ({@link SELF_SERVED_E2E}: they start their own Vite dev server or the DevHost).
 * 4. `deno test -A` with every `*.e2e.ts` file listed explicitly (a directory argument would match
 *    none, because `deno test` only collects `*_test.ts` / `*.test.ts`). The tests read the base
 *    URLs from `TOYART_E2E_URL` (sandbox), `TOYART_E2E_DEMO_URL` (demo) and
 *    `TOYART_E2E_EXAMPLES_URL` (examples).
 * 5. Stop the servers and exit with the test run's code.
 *
 * `TOYART_E2E_ONLY=<prefix>[,<prefix>...]` runs only the e2e files whose name starts with one of the
 * prefixes (`deno task visual` sets `visual`: QA-04 only); `TOYART_E2E_SKIP=<prefix>[,...]` leaves
 * out the files whose name starts with one of them. CI shards the e2e files over parallel jobs with
 * the two (`.github/workflows/ci.yml`): the last shard skips what the others run, so a new e2e file
 * always runs somewhere. The argument `--local` (`deno task visual -- --local`) sets
 * `TOYART_VISUAL_LOCAL=1` for the tests, so `visual.e2e.ts` writes missing local baselines.
 *
 * `perf/fps_probe.ts` reuses {@link buildApps}, {@link startPreview}, {@link waitForServer} and
 * {@link stopServer}.
 *
 * The file name ends in `_test.ts`, so `deno test apps/` also loads it as a test module; everything
 * runs only when it is the main module (`deno run`), so loading it there does nothing.
 *
 * Step 4 runs through `e2e_runs.ts` (ADR 0130): a JUnit report and `e2e-result.json` in the report
 * folder, the isolated retry (`TOYART_E2E_RETRIES`), the Quarantine List, `TOYART_E2E_FILTER` and
 * `TOYART_E2E_REPEAT`. Before building, `renderer_check.ts` checks the WebGL2 renderer that
 * `TOYART_E2E_RENDERER` names. A run that fails before the tests still writes `e2e-result.json`.
 *
 * @module
 */

import { type E2eRunSettings, e2eRunSettings, runE2eTests, writeE2eResult } from "./e2e_runs.ts";

/** One app served for the e2e tests. */
export interface ServedApp {
  /** Folder under `apps/`. */
  readonly name: "sandbox" | "demo" | "examples";
  readonly port: number;
  /** Environment variable the e2e tests read the base URL from. */
  readonly urlVariable: string;
}

/** The apps `deno task build` produces, each with its preview port. */
export const SERVED_APPS: readonly ServedApp[] = [
  { name: "sandbox", port: 4173, urlVariable: "TOYART_E2E_URL" },
  { name: "demo", port: 4174, urlVariable: "TOYART_E2E_DEMO_URL" },
  { name: "examples", port: 4175, urlVariable: "TOYART_E2E_EXAMPLES_URL" },
];

/** How long a preview server may take to answer. */
const SERVER_TIMEOUT_MS = 30_000;

const repoRoot = new URL("../../../", import.meta.url);
const appsDir = new URL("../../", import.meta.url);

/** `http://localhost:<port>` of a served app. */
export function baseUrl(app: ServedApp): string {
  return `http://localhost:${app.port}`;
}

/** Run a deno subcommand to completion with inherited output; returns its exit code. */
async function deno(args: string[], cwd: URL, env: Record<string, string> = {}): Promise<number> {
  const { code } = await new Deno.Command(Deno.execPath(), {
    args,
    cwd,
    env,
    stdin: "null",
    stdout: "inherit",
    stderr: "inherit",
  }).output();
  return code;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Production builds with automation enabled: both apps, or only `app`. Returns the exit code. */
export function buildApps(app?: ServedApp["name"]): Promise<number> {
  const env = { VITE_TOYART_AUTOMATION: "true" };
  return app === undefined
    ? deno(["task", "build"], repoRoot, env)
    : deno(["task", "--cwd", `apps/${app}`, "build"], repoRoot, env);
}

/** Poll the server until it answers or the timeout passes. */
export async function waitForServer(app: ServedApp, server: Deno.ChildProcess): Promise<void> {
  const exited = server.status.then((status) => status);
  const deadline = Date.now() + SERVER_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const status = await Promise.race([exited, delay(250).then(() => null)]);
    if (status !== null) {
      throw new Error(`vite preview of ${app.name} exited early (code ${status.code})`);
    }
    try {
      const response = await fetch(baseUrl(app));
      await response.body?.cancel();
      if (response.ok) return;
    } catch {
      // not listening yet
    }
  }
  throw new Error(
    `vite preview of ${app.name} did not answer on ${baseUrl(app)} within ${SERVER_TIMEOUT_MS} ms`,
  );
}

/** Start `vite preview` for one app. */
export function startPreview(app: ServedApp): Deno.ChildProcess {
  return new Deno.Command(Deno.execPath(), {
    args: ["run", "-A", "npm:vite", "preview", "--port", String(app.port), "--strictPort"],
    cwd: new URL(`./${app.name}/`, appsDir),
    stdin: "null",
    stdout: "inherit",
    stderr: "inherit",
  }).spawn();
}

/** Stop a preview server and wait for it to exit. */
export async function stopServer(server: Deno.ChildProcess): Promise<void> {
  try {
    server.kill("SIGTERM");
  } catch {
    // already exited
  }
  await server.status;
}

/** Which e2e files to run, by file name prefix (`TOYART_E2E_ONLY`, `TOYART_E2E_SKIP`). */
export interface E2eFilter {
  /** Run only files whose name starts with one of these (all when undefined or empty). */
  readonly only?: readonly string[];
  /** Leave out files whose name starts with one of these. */
  readonly skip?: readonly string[];
}

/** Split a comma-separated prefix list (`"visual,capture"`); undefined for an unset or empty value. */
export function parsePrefixes(value: string | undefined): string[] | undefined {
  const prefixes = (value ?? "").split(",").map((part) => part.trim()).filter((part) =>
    part !== ""
  );
  return prefixes.length === 0 ? undefined : prefixes;
}

/** Whether an e2e file name passes the filter. */
export function matchesFilter(name: string, filter: E2eFilter): boolean {
  const startsWithAny = (prefixes: readonly string[]) => prefixes.some((p) => name.startsWith(p));
  if (filter.only !== undefined && filter.only.length > 0 && !startsWithAny(filter.only)) {
    return false;
  }
  return filter.skip === undefined || !startsWithAny(filter.skip);
}

/**
 * Every `*.e2e.ts` file in `apps/<app>/e2e/` that passes `filter` (all when undefined), sorted,
 * relative to the repository root.
 */
export async function e2eFiles(app: ServedApp, filter: E2eFilter = {}): Promise<string[]> {
  const files: string[] = [];
  try {
    for await (const entry of Deno.readDir(new URL(`./${app.name}/e2e/`, appsDir))) {
      if (!entry.isFile || !entry.name.endsWith(".e2e.ts")) continue;
      if (!matchesFilter(entry.name, filter)) continue;
      files.push(`apps/${app.name}/e2e/${entry.name}`);
    }
  } catch (error) {
    if (!(error instanceof Deno.errors.NotFound)) throw error;
  }
  return files.sort();
}

/**
 * E2e files that start every server they need themselves (a Vite dev server, the DevHost) and
 * never read `TOYART_E2E_URL` or `TOYART_E2E_DEMO_URL`: an app whose selected files are all
 * self-served is neither built nor previewed (M06 §16.3: the `server` shard runs no `deno task
 * build`, which keeps it inside its budget with the .NET build).
 */
export const SELF_SERVED_E2E: readonly string[] = [
  "assets.e2e.ts",
  "authority.e2e.ts",
  "dev_server.e2e.ts",
  "editor_dev.e2e.ts",
  "editor_server.e2e.ts",
  "large_coords.e2e.ts",
  // M18 §17: `deno task soak` starts the DevHost (which starts Vite) for the browser session.
  "memory.e2e.ts",
  "rooms.e2e.ts",
  "server.e2e.ts",
  "streaming.e2e.ts",
  "world_edits.e2e.ts",
];

/**
 * Sandbox e2e files that also open the demo game (`TOYART_E2E_DEMO_URL`, M18 §17; since M23 §3.1
 * the frame budget's demo cases): when one of them runs, the demo is built and previewed even if
 * no `apps/demo/e2e/` file is selected.
 */
export const DEMO_USING_E2E: readonly string[] = [
  "crossbrowser.e2e.ts",
  "frame_budget.e2e.ts",
  "load_budget.e2e.ts",
];

/**
 * The apps to build and preview for the selected files: every app with a selected file that does
 * not serve itself, plus the demo when a selected sandbox file opens it ({@link DEMO_USING_E2E}).
 */
export function appsToServe(
  plan: readonly { readonly app: ServedApp; readonly files: readonly string[] }[],
): ServedApp[] {
  const fileName = (file: string) => file.slice(file.lastIndexOf("/") + 1);
  const needsDemo = plan.some((entry) =>
    entry.files.some((file) => DEMO_USING_E2E.includes(fileName(file)))
  );
  return plan.filter((entry) =>
    entry.files.some((file) => !isSelfServed(file)) || (needsDemo && entry.app.name === "demo")
  ).map((entry) => entry.app);
}

/** Whether an e2e file (name or repo-relative path) starts its own servers. */
export function isSelfServed(file: string): boolean {
  return SELF_SERVED_E2E.includes(file.slice(file.lastIndexOf("/") + 1));
}

/** A run that failed before or around the tests: record it in `e2e-result.json`, return 1. */
async function runFailed(settings: E2eRunSettings, startedAt: number, error: string) {
  console.error(`e2e: ${error}`);
  await writeE2eResult(settings.reportDir, {
    version: 1,
    shard: settings.shard,
    exitCode: 1,
    elapsedMs: Math.round(performance.now() - startedAt),
    failed: [],
    flaky: [],
    quarantined: [],
    retrySkipped: null,
    runError: error,
  });
  return 1;
}

/** Steps 1 to 5; returns the exit code. */
async function main(args: readonly string[]): Promise<number> {
  if (Deno.env.get("TOYART_E2E") !== "1") {
    console.log("e2e skipped (set TOYART_E2E=1)");
    return 0;
  }
  const startedAt = performance.now();
  const settings = e2eRunSettings((name) => Deno.env.get(name));
  await Deno.remove(settings.reportDir, { recursive: true }).catch(() => {});
  const filter: E2eFilter = {
    only: parsePrefixes(Deno.env.get("TOYART_E2E_ONLY")),
    skip: parsePrefixes(Deno.env.get("TOYART_E2E_SKIP")),
  };
  const plan = await Promise.all(
    SERVED_APPS.map(async (app) => ({ app, files: await e2eFiles(app, filter) })),
  );
  const apps = plan.filter((entry) => entry.files.length > 0);
  if (apps.length === 0) {
    return runFailed(settings, startedAt, `no *.e2e.ts file matches ${JSON.stringify(filter)}`);
  }
  // Loaded here: it imports Playwright, which the unit tests that load this module never need.
  const { checkE2eRenderer } = await import("./renderer_check.ts");
  const rendererError = await checkE2eRenderer();
  if (rendererError !== null) return runFailed(settings, startedAt, rendererError);
  const served = appsToServe(plan);
  if (served.length > 0) {
    const buildCode = await buildApps(served.length === 1 ? served[0].name : undefined);
    if (buildCode !== 0) {
      return runFailed(settings, startedAt, `the build failed (code ${buildCode})`);
    }
  }

  const servers = served.map((app) => ({ app, server: startPreview(app) }));
  let testCode = 1;
  try {
    for (const { app, server } of servers) await waitForServer(app, server);
    const files = apps.flatMap((entry) => entry.files);
    const env: Record<string, string> = Object.fromEntries(
      SERVED_APPS.map((app) => [app.urlVariable, baseUrl(app)]),
    );
    if (args.includes("--local")) env.TOYART_VISUAL_LOCAL = "1";
    testCode = await runE2eTests(
      files,
      env,
      settings,
      (testArgs, testEnv) => deno(["test", ...testArgs], repoRoot, testEnv),
      startedAt,
    );
  } catch (error) {
    testCode = await runFailed(
      settings,
      startedAt,
      error instanceof Error ? error.message : String(error),
    );
  } finally {
    for (const { server } of servers) await stopServer(server);
  }
  return testCode;
}

if (import.meta.main) Deno.exit(await main(Deno.args));
