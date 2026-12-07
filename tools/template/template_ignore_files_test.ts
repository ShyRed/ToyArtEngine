/**
 * The base template's `.dockerignore`, `.gitignore` and `nuget.config` (M17 §14.2): the Game's
 * server runs from `Server/`, so its data folder and backups land in `Server/toyart-data/` and
 * `Server/toyart-backups/` and must stay out of the Docker build context and out of git; and the
 * engine packages must come only from the engine source, never from a same-version nuget.org copy.
 *
 * @module
 */

import { assert, assertMatch } from "@std/assert";

const GAME_ROOT = new URL("../../templates/content/toyart-game/", import.meta.url);

/** The non-comment, non-empty lines of an ignore file. */
async function ignorePatterns(name: string): Promise<string[]> {
  const text = await Deno.readTextFile(new URL(name, GAME_ROOT));
  return text.split(/\r?\n/).map((line) => line.trim()).filter((line) =>
    line !== "" && !line.startsWith("#")
  );
}

Deno.test(".dockerignore keeps the data and backup folders out at any depth", async () => {
  const patterns = await ignorePatterns(".dockerignore");
  // Docker matches a pattern without `**/` from the build-context root only, and the server's
  // content root is Server/.
  for (const folder of ["toyart-data/", "toyart-backups/"]) {
    assert(
      patterns.includes(`**/${folder}`),
      `.dockerignore needs **/${folder} (Server/${folder} is where the server writes it)`,
    );
  }
});

Deno.test(".gitignore keeps the data and backup folders out of git", async () => {
  const patterns = await ignorePatterns(".gitignore");
  // A git pattern without a slash before its end matches at any depth.
  for (const folder of ["toyart-data/", "toyart-backups/"]) {
    assert(patterns.includes(folder), `.gitignore needs ${folder}`);
  }
});

Deno.test("nuget.config maps the ToyArtEngine packages to the engine source only", async () => {
  const config = await Deno.readTextFile(new URL("nuget.config", GAME_ROOT));
  assertMatch(
    config,
    /<packageSourceMapping>[\s\S]*<packageSource key="toyart-local">\s*<package pattern="ToyArtEngine\.\*" \/>\s*<\/packageSource>[\s\S]*<\/packageSourceMapping>/,
  );
  assertMatch(
    config,
    /<packageSource key="nuget\.org">\s*<package pattern="\*" \/>\s*<\/packageSource>/,
  );
});
