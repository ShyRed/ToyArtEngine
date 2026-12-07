/**
 * Keeps the toyart-game template server project safe to reference (M07 §9): the
 * `ToyArtEngine.Client` targets ship under `buildTransitive/`, so without `PrivateAssets="all"`
 * every project that references `Server/` (a test project, say) would also run Client Sync and the
 * client embed, against a client folder relative to itself.
 */

import { assert, assertEquals, assertMatch } from "@std/assert";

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

const TEMPLATES_CONTENT = new URL("../../templates/content/", import.meta.url);

/** `Server.Tests/ToyGame.Server.Tests.csproj` of every template (base and starters each have one). */
function testProjects(): URL[] {
  return [...Deno.readDirSync(TEMPLATES_CONTENT)]
    .filter((entry) => entry.isDirectory)
    .map((entry) =>
      new URL(`${entry.name}/Server.Tests/ToyGame.Server.Tests.csproj`, TEMPLATES_CONTENT)
    )
    .filter((url) => {
      try {
        return Deno.statSync(url).isFile;
      } catch {
        return false;
      }
    });
}

/** `Include` → `Version` of every `PackageReference` or `PackageVersion` in an MSBuild file. */
function packageVersions(text: string, element: string): Map<string, string> {
  const versions = new Map<string, string>();
  const pattern = new RegExp(String.raw`<${element}\s+Include="([^"]+)"\s+Version="([^"]+)"`, "g");
  for (const match of text.matchAll(pattern)) versions.set(match[1], match[2]);
  return versions;
}

Deno.test("template server tests pin the engine's test packages and reference ToyArtEngine.Testing", async () => {
  // M16 §19.3: the Game pins versions per PackageReference (central package management is off),
  // so the test packages carry the same versions the engine tests itself with. Server.Tests/ is a
  // starter overlay path, so every template has its own copy of the project to keep in step.
  const engine = packageVersions(
    await Deno.readTextFile(new URL("../../Directory.Packages.props", import.meta.url)),
    "PackageVersion",
  );
  const projects = testProjects();
  assertEquals(projects.length, 4, "the base template and the three starters");
  for (const project of projects) {
    const text = await Deno.readTextFile(project);
    const tests = packageVersions(text, "PackageReference");
    for (const name of ["xunit.v3", "Microsoft.NET.Test.Sdk", "xunit.runner.visualstudio"]) {
      assert(engine.has(name), `the engine pins ${name}`);
      assertEquals(tests.get(name), engine.get(name), `${name} in ${project.pathname}`);
    }
    assertEquals(tests.get("ToyArtEngine.Testing"), "TOYART_ENGINE_VERSION", project.pathname);
    // GameContent.Root reads this metadata (M16 §19.3, F1a): RoomFixture needs an absolute path.
    assertMatch(text, /<_Parameter1>ToyGame\.ContentRoot<\/_Parameter1>/, project.pathname);
  }
});
