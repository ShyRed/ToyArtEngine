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

const GAME_ROOT = new URL("../../templates/content/toyart-game/", import.meta.url);

Deno.test("template Game root stops MSBuild from importing an enclosing repo's build files", async () => {
  // A Game generated inside another repo (an engine clone) would otherwise inherit its
  // Directory.Build.props and central package management and fail restore with NU1008.
  for (const name of ["Directory.Build.props", "Directory.Build.targets"]) {
    const text = await Deno.readTextFile(new URL(name, GAME_ROOT));
    assertMatch(text, /<Project>/, `${name} must be an MSBuild project file`);
  }
  const packages = await Deno.readTextFile(new URL("Directory.Packages.props", GAME_ROOT));
  assertMatch(
    packages,
    /<ManagePackageVersionsCentrally>false<\/ManagePackageVersionsCentrally>/,
    "Directory.Packages.props must turn central package management off for the Game",
  );
});
