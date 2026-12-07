/**
 * `deno task check:templates` and `deno task test:templates` (M16 contract §20.1): type-check and
 * test the client of every template (`templates/content/<template>/client/`, the base template and
 * the Starter Templates) against the repository's engine source (`templates/check.deno.json`, the
 * same import map a generated Game gets from Client Sync).
 *
 * Each client runs as its own `deno` program: two templates declare the same Components and
 * Resources (`declare module "@toyart/core"`), which would clash in one program, and the engine's
 * package tests would clash with them too.
 *
 * The clients run in parallel; each one's output is printed when it is done, in folder order.
 *
 * A starter has no `client/main.ts` of its own: the pack copies the base template's page into it
 * (ADR 0106). So `check` also type-checks the base `client/main.ts` once per starter, in the same
 * program as that starter's client, through a copy whose `./` imports point at the starter
 * (`sharedMainShim`): a starter whose `src/` or `toyart.project.ts` no longer fits the shared page
 * fails here, not only in its CI `template` job.
 *
 * `TOYART_SKIP_TEMPLATE_CLIENT_TESTS=1` makes `test` print a note and pass: the CI `unit-tests` job
 * sets it because the `template-clients` job runs these tests on its own runner.
 *
 * @module
 */

/** What to run for every template client. */
export type TemplateClientCommand = "check" | "test";

/** The config every template client is checked and tested with (relative to the repo root). */
export const TEMPLATE_CHECK_CONFIG = "templates/check.deno.json";

/** Where the templates live (relative to the repo root). */
export const TEMPLATES_CONTENT = "templates/content/";

/** The environment variable that skips `test` (set by the CI `unit-tests` job). */
export const SKIP_TESTS_VARIABLE = "TOYART_SKIP_TEMPLATE_CLIENT_TESTS";

const USAGE = "usage: deno run tools/template/template_clients.ts check|test";

/** Parses the one argument `check` or `test`; throws a usage error otherwise. */
export function parseTemplateClientCommand(args: readonly string[]): TemplateClientCommand {
  if (args.length !== 1 || (args[0] !== "check" && args[0] !== "test")) {
    throw new Error(`expected one of check or test, got ${JSON.stringify(args)}; ${USAGE}`);
  }
  return args[0];
}

/** The base template's folder name: its `client/main.ts` is the page of every starter too. */
export const BASE_TEMPLATE_FOLDER = "toyart-game";

/**
 * The `deno` arguments for one template client folder (such as
 * `templates/content/toyart-game/client/`). `extraRoots` are more files checked in the same
 * program (a starter's `sharedMainShim`); `test` ignores them.
 */
export function templateClientArgs(
  command: TemplateClientCommand,
  client: string,
  extraRoots: readonly string[] = [],
): string[] {
  return command === "check"
    ? ["check", "--config", TEMPLATE_CHECK_CONFIG, client, ...extraRoots]
    : ["test", "--allow-read", "--config", TEMPLATE_CHECK_CONFIG, client];
}

/**
 * The base template's `client/main.ts` source with every relative import (`from "./src/..."`,
 * `import("./...")`) pointed at `clientFolder`, a starter's client folder (a `file:` URL ending in
 * "/"). Type-checking the result checks the shared page against that starter.
 */
export function sharedMainShim(mainSource: string, clientFolder: URL): string {
  return mainSource.replace(
    /(\bfrom\s+|\bimport\s*\(\s*)"\.\/([^"]+)"/g,
    (_match, lead: string, path: string) => `${lead}"${new URL(path, clientFolder).href}"`,
  );
}

/**
 * The client folders among `templates` (template folder names with whether their client has a
 * `toyart.project.ts`), sorted, as `templates/content/<template>/client/`.
 */
export function templateClientFolders(
  templates: readonly { readonly name: string; readonly hasProject: boolean }[],
): string[] {
  return templates.filter((template) => template.hasProject).map((template) => template.name)
    .sort().map((name) => `${TEMPLATES_CONTENT}${name}/client/`);
}

/** The template folders under `root` and whether each has `client/toyart.project.ts`. */
function readTemplates(root: URL): { name: string; hasProject: boolean }[] {
  const templates: { name: string; hasProject: boolean }[] = [];
  for (const entry of Deno.readDirSync(new URL(TEMPLATES_CONTENT, root))) {
    if (!entry.isDirectory) continue;
    let hasProject = false;
    try {
      hasProject = Deno.statSync(
        new URL(`${TEMPLATES_CONTENT}${entry.name}/client/toyart.project.ts`, root),
      ).isFile;
    } catch {
      hasProject = false;
    }
    templates.push({ name: entry.name, hasProject });
  }
  return templates;
}

async function main(args: readonly string[]): Promise<number> {
  let command: TemplateClientCommand;
  try {
    command = parseTemplateClientCommand(args);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    return 2;
  }
  if (command === "test" && Deno.env.get(SKIP_TESTS_VARIABLE) === "1") {
    console.log(
      `test:templates: skipped (${SKIP_TESTS_VARIABLE}=1; CI runs them in their own job)`,
    );
    return 0;
  }
  const root = new URL("../../", import.meta.url);
  const clients = templateClientFolders(readTemplates(root));
  const shims = command === "check" ? await writeSharedMainShims(root, clients) : undefined;
  // The clients run at the same time (each is its own program); outputs print in order when done.
  const runs = clients.map((client) =>
    new Deno.Command(Deno.execPath(), {
      args: templateClientArgs(command, client, shims?.roots.get(client)),
      cwd: root,
      stdin: "null",
      stdout: "piped",
      stderr: "piped",
    }).output()
  );
  const decoder = new TextDecoder();
  let failed = 0;
  for (const [index, run] of runs.entries()) {
    const output = await run;
    console.log(`${command}:templates: ${clients[index]}`);
    await Deno.stdout.write(output.stdout);
    await Deno.stderr.write(output.stderr);
    if (!output.success) {
      failed++;
      console.error(`${command}:templates: ${clients[index]} failed (exit code ${output.code})`);
      if (output.stderr.length === 0) console.error(decoder.decode(output.stdout).slice(-2000));
    }
  }
  if (shims !== undefined) await Deno.remove(shims.folder, { recursive: true });
  if (failed > 0) return 1;
  return 0;
}

/**
 * Writes one `sharedMainShim` per starter client into a temp folder; returns the folder and, per
 * starter client folder, the shim to check in its program.
 */
async function writeSharedMainShims(
  root: URL,
  clients: readonly string[],
): Promise<{ folder: string; roots: Map<string, string[]> }> {
  const base = `${TEMPLATES_CONTENT}${BASE_TEMPLATE_FOLDER}/client/`;
  const main = await Deno.readTextFile(new URL(`${base}main.ts`, root));
  const folder = await Deno.makeTempDir({ prefix: "toyart-template-main-" });
  const roots = new Map<string, string[]>();
  for (const client of clients) {
    if (client === base) continue;
    const name = client.slice(TEMPLATES_CONTENT.length).split("/")[0];
    const shim = `${folder}/${name}.main.ts`;
    await Deno.writeTextFile(shim, sharedMainShim(main, new URL(client, root)));
    roots.set(client, [shim]);
  }
  return { folder, roots };
}

if (import.meta.main) Deno.exit(await main(Deno.args));
