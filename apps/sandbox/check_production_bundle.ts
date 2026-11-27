/**
 * `deno task check:bundle`: verify that the plain production build in `apps/sandbox/dist` (from
 * `deno task build`, without `VITE_TOYART_AUTOMATION`) is gated like a production build (owner
 * decision 1, §8.5 of docs/architecture/m01-runtime-api.md):
 *
 * 1. Vite replaced every `import.meta.env` (otherwise `build_flags.ts` would treat the bundle as a
 *    dev build and install `window.__toyart`);
 * 2. the replaced env object says `DEV:!1` and never `DEV:!0`;
 * 3. it does not set `VITE_TOYART_AUTOMATION` to "true".
 *
 * Run it right after `deno task build`; `deno task e2e` rebuilds `dist` with automation on, so
 * running this after the e2e build fails on purpose.
 *
 * @module
 */

const assetsDir = new URL("./dist/assets/", import.meta.url);

/** Problems found in one bundle file. */
function problemsIn(name: string, code: string): string[] {
  const problems: string[] = [];
  if (code.includes("import.meta.env")) {
    problems.push(`${name}: import.meta.env was not replaced, so the bundle counts as a dev build`);
  }
  if (/[{,]DEV:!0[,}]/.test(code)) problems.push(`${name}: env object says DEV:!0 (a dev build)`);
  if (/VITE_TOYART_AUTOMATION:\s*["'`]true["'`]/.test(code)) {
    problems.push(`${name}: VITE_TOYART_AUTOMATION is "true" (an automation build)`);
  }
  return problems;
}

async function main(): Promise<number> {
  const problems: string[] = [];
  let sawProductionEnv = false;
  let files = 0;
  try {
    for await (const entry of Deno.readDir(assetsDir)) {
      if (!entry.isFile || !entry.name.endsWith(".js")) continue;
      files += 1;
      const code = await Deno.readTextFile(new URL(entry.name, assetsDir));
      problems.push(...problemsIn(entry.name, code));
      if (/[{,]DEV:!1[,}]/.test(code)) sawProductionEnv = true;
    }
  } catch (error) {
    if (!(error instanceof Deno.errors.NotFound)) throw error;
  }
  if (files === 0) problems.push("no bundle in apps/sandbox/dist/assets (run `deno task build`)");
  else if (!sawProductionEnv) problems.push("no replaced env object with DEV:!1 found");
  if (problems.length > 0) {
    console.error(`Production bundle check failed:\n- ${problems.join("\n- ")}`);
    return 1;
  }
  console.log(`Production bundle check passed (${files} files): no dev tools, no automation.`);
  return 0;
}

if (import.meta.main) Deno.exit(await main());
