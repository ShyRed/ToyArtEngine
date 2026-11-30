/**
 * Keeps the toyart-game template server project safe to reference (M07 §9): the
 * `ToyArtEngine.Client` targets ship under `buildTransitive/`, so without `PrivateAssets="all"`
 * every project that references `Server/` (a test project, say) would also run Client Sync and the
 * client embed, against a client folder relative to itself.
 */

import { assertMatch } from "@std/assert";

const SERVER_PROJECT = new URL(
  "../../templates/content/toyart-game/Server/ToyGame.Server.csproj",
  import.meta.url,
);

Deno.test("template server project keeps the ToyArtEngine.Client targets private", async () => {
  const project = await Deno.readTextFile(SERVER_PROJECT);
  assertMatch(
    project,
    /<PackageReference\s+Include="ToyArtEngine\.Client"[^>]*\sPrivateAssets="all"[^>]*\/>/,
    'ToyArtEngine.Client needs PrivateAssets="all" so projects referencing Server/ skip its targets',
  );
});
