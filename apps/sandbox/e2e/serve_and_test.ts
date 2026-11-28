/**
 * `deno task e2e`: build the sandbox and the demo game, serve each with `vite preview` (sandbox on
 * port 4173, demo on port 4174) and run the Playwright tests in `apps/sandbox/e2e/*.e2e.ts` and
 * `apps/demo/e2e/*.e2e.ts` (QA-03, §14.4 of the M01 contract, §15.5 of the M02 contract).
 *
 * 1. Skipped (exit 0) unless `TOYART_E2E=1`, so `deno task ci` stays green on machines without
 *    Playwright browsers. CI sets `TOYART_E2E=1` on the Linux job after `deno task e2e:install`.
 * 2. `deno task build` (both apps) with `VITE_TOYART_AUTOMATION=true`, so the production builds
 *    honor `?automation=1` and `?debug=1` (owner decision, M01 §8.5).
 * 3. `vite preview --port <port> --strictPort` for each app, then wait until both answer.
 * 4. `deno test -A` with every `*.e2e.ts` file listed explicitly (a directory argument would match
 *    none, because `deno test` only collects `*_test.ts` / `*.test.ts`). The tests read the base
 *    URLs from `TOYART_E2E_URL` (sandbox) and `TOYART_E2E_DEMO_URL` (demo).
 * 5. Stop the servers and exit with the test run's code.
 *
 * The file name ends in `_test.ts`, so `deno test apps/` also loads it as a test module; everything
 * runs only when it is the main module (`deno run`), so loading it there does nothing.
 *
 * @module
 */

/** One app served for the e2e tests. */
interface ServedApp {
  /** Folder under `apps/`. */
  readonly name: "sandbox" | "demo";
  readonly port: number;
  /** Environment variable the e2e tests read the base URL from. */
  readonly urlVariable: string;
}

/** The apps `deno task build` produces, each with its preview port. */
export const SERVED_APPS: readonly ServedApp[] = [
  { name: "sandbox", port: 4173, urlVariable: "TOYART_E2E_URL" },
  { name: "demo", port: 4174, urlVariable: "TOYART_E2E_DEMO_URL" },
];

/** How long a preview server may take to answer. */
const SERVER_TIMEOUT_MS = 30_000;

const repoRoot = new URL("../../../", import.meta.url);
const appsDir = new URL("../../", import.meta.url);

function baseUrl(app: ServedApp): string {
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

/** Poll the server until it answers or the timeout passes. */
async function waitForServer(app: ServedApp, server: Deno.ChildProcess): Promise<void> {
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
function startPreview(app: ServedApp): Deno.ChildProcess {
  return new Deno.Command(Deno.execPath(), {
    args: ["run", "-A", "npm:vite", "preview", "--port", String(app.port), "--strictPort"],
    cwd: new URL(`./${app.name}/`, appsDir),
    stdin: "null",
    stdout: "inherit",
    stderr: "inherit",
  }).spawn();
}

/** Every `*.e2e.ts` file in `apps/<app>/e2e/`, sorted, relative to the repository root. */
async function e2eFiles(app: ServedApp): Promise<string[]> {
  const files: string[] = [];
  try {
    for await (const entry of Deno.readDir(new URL(`./${app.name}/e2e/`, appsDir))) {
      if (entry.isFile && entry.name.endsWith(".e2e.ts")) {
        files.push(`apps/${app.name}/e2e/${entry.name}`);
      }
    }
  } catch (error) {
    if (!(error instanceof Deno.errors.NotFound)) throw error;
  }
  return files.sort();
}

async function stop(server: Deno.ChildProcess): Promise<void> {
  try {
    server.kill("SIGTERM");
  } catch {
    // already exited
  }
  await server.status;
}

/** Steps 1 to 5; returns the exit code. */
async function main(): Promise<number> {
  if (Deno.env.get("TOYART_E2E") !== "1") {
    console.log("e2e skipped (set TOYART_E2E=1)");
    return 0;
  }
  const buildCode = await deno(["task", "build"], repoRoot, { VITE_TOYART_AUTOMATION: "true" });
  if (buildCode !== 0) {
    console.error(`e2e: deno task build failed (code ${buildCode})`);
    return buildCode;
  }

  const servers = SERVED_APPS.map((app) => ({ app, server: startPreview(app) }));
  let testCode = 1;
  try {
    for (const { app, server } of servers) await waitForServer(app, server);
    const files = (await Promise.all(SERVED_APPS.map(e2eFiles))).flat();
    const env = Object.fromEntries(SERVED_APPS.map((app) => [app.urlVariable, baseUrl(app)]));
    testCode = await deno(["test", "-A", ...files], repoRoot, env);
  } catch (error) {
    console.error(`e2e: ${error instanceof Error ? error.message : error}`);
  } finally {
    for (const { server } of servers) await stop(server);
  }
  return testCode;
}

if (import.meta.main) Deno.exit(await main());
