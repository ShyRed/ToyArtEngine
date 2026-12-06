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
 * `TOYART_SKIP_TEMPLATE_CLIENT_TESTS=1` makes `test` print a note and pass: the CI `deno` job sets
 * it because the `template-clients` job runs these tests on its own runner.
 *
 * @module
 */

/** What to run for every template client. */
export type TemplateClientCommand = "check" | "test";

/** The config every template client is checked and tested with (relative to the repo root). */
export const TEMPLATE_CHECK_CONFIG = "templates/check.deno.json";

/** Where the templates live (relative to the repo root). */
export const TEMPLATES_CONTENT = "templates/content/";

/** The environment variable that skips `test` (set by the CI `deno` job). */
export const SKIP_TESTS_VARIABLE = "TOYART_SKIP_TEMPLATE_CLIENT_TESTS";

const USAGE = "usage: deno run tools/template/template_clients.ts check|test";

/** Parses the one argument `check` or `test`; throws a usage error otherwise. */
export function parseTemplateClientCommand(args: readonly string[]): TemplateClientCommand {
  if (args.length !== 1 || (args[0] !== "check" && args[0] !== "test")) {
    throw new Error(`expected one of check or test, got ${JSON.stringify(args)}; ${USAGE}`);
  }
  return args[0];
}

/**
 * The `deno` arguments for one template client folder (such as
 * `templates/content/toyart-game/client/`).
 */
export function templateClientArgs(command: TemplateClientCommand, client: string): string[] {
  return command === "check"
    ? ["check", "--config", TEMPLATE_CHECK_CONFIG, client]
    : ["test", "--allow-read", "--config", TEMPLATE_CHECK_CONFIG, client];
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
  // The clients run at the same time (each is its own program); outputs print in order when done.
  const runs = clients.map((client) =>
    new Deno.Command(Deno.execPath(), {
      args: templateClientArgs(command, client),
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
  if (failed > 0) return 1;
  return 0;
}

if (import.meta.main) Deno.exit(await main(Deno.args));
