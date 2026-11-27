/**
 * Declaration-merging regression test (§3.1, §14.2 of the M01 contract).
 *
 * (1) `testdata/type_maps/workspace_game.ts` augments `@toyart/engine` and uses every typed API;
 *     `deno task check` checks it through the workspace.
 * (2) Here it is copied to a temp directory outside the repo with a generated `deno.json` whose
 *     import map points every `@toyart/*` at the absolute `file://` URL of `packages/<name>/mod.ts`
 *     (Client Sync style); `deno check` must pass.
 * (3) A copy without the augmentation must fail with TS2353 at the marked `spawn` line.
 *
 * Needs --allow-read, --allow-write (temp dir) and --allow-run=deno.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";

const repoRoot = new URL("../../../", import.meta.url);
const fixtureUrl = new URL("../testdata/type_maps/workspace_game.ts", import.meta.url);
const SPAWN_MARKER = "// type-maps-test: spawn line";
const AUGMENTATION = /\/\/ BEGIN augmentation[^\n]*\n[\s\S]*?\/\/ END augmentation\n/;

/** The generated Client Sync style deno.json: root compiler options and imports plus @toyart/*. */
async function clientSyncConfig(): Promise<string> {
  const root = JSON.parse(await Deno.readTextFile(new URL("deno.json", repoRoot)));
  const imports: Record<string, string> = { ...root.imports };
  for await (const entry of Deno.readDir(new URL("packages/", repoRoot))) {
    if (!entry.isDirectory) continue;
    const modUrl = new URL(`packages/${entry.name}/mod.ts`, repoRoot);
    try {
      await Deno.stat(modUrl);
    } catch {
      continue;
    }
    imports[`@toyart/${entry.name}`] = modUrl.href;
  }
  return JSON.stringify({ compilerOptions: root.compilerOptions, imports }, null, 2);
}

/** Runs `deno check` on one file inside `dir` with that directory's deno.json. */
async function denoCheck(dir: string, file: string): Promise<{ code: number; output: string }> {
  const { code, stdout, stderr } = await new Deno.Command(Deno.execPath(), {
    args: ["check", "--no-lock", "--config", `${dir}/deno.json`, `${dir}/${file}`],
    cwd: dir,
    env: { NO_COLOR: "1" },
    stdout: "piped",
    stderr: "piped",
  }).output();
  const decoder = new TextDecoder();
  return { code, output: decoder.decode(stdout) + decoder.decode(stderr) };
}

Deno.test({
  name: "augmenting @toyart/engine types every API through a Client Sync import map",
  sanitizeResources: false,
  async fn(t) {
    const fixture = await Deno.readTextFile(fixtureUrl);
    assert(fixture.includes(SPAWN_MARKER), "the fixture marks its spawn line");
    assert(AUGMENTATION.test(fixture), "the fixture marks its augmentation block");
    const dir = await Deno.makeTempDir({ prefix: "toyart-type-maps-" });
    try {
      await Deno.writeTextFile(`${dir}/deno.json`, await clientSyncConfig());

      await t.step("the fixture type-checks outside the workspace", async () => {
        await Deno.writeTextFile(`${dir}/workspace_game.ts`, fixture);
        const result = await denoCheck(dir, "workspace_game.ts");
        assertEquals(result.code, 0, result.output);
      });

      await t.step("without the augmentation, spawn fails with TS2353", async () => {
        const broken = fixture.replace(AUGMENTATION, "");
        await Deno.writeTextFile(`${dir}/broken_game.ts`, broken);
        const spawnLine = broken.split("\n").findIndex((line) => line.includes(SPAWN_MARKER)) + 1;
        const result = await denoCheck(dir, "broken_game.ts");
        assert(result.code !== 0, "the broken copy must not type-check");
        // Each diagnostic starts with "TS<code> [ERROR]" and names its location in an "at" line.
        const diagnostics = result.output.split(/\n(?=TS\d+ \[ERROR\])/);
        const atSpawnLine = diagnostics.filter((d) => d.includes(`broken_game.ts:${spawnLine}:`));
        assert(
          atSpawnLine.some((d) => d.startsWith("TS2353")),
          `expected TS2353 at broken_game.ts:${spawnLine}, got:\n${atSpawnLine.join("\n")}`,
        );
      });
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});
