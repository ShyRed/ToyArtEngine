/**
 * `check_packages.ts`: nuspec parsing, every TAE9714 rule, a folder of real (test-built) zips and
 * the command line.
 *
 * Needs --allow-read --allow-write (temp folder).
 *
 * @module
 */

import { assertEquals, assertRejects, assertStringIncludes, assertThrows } from "@std/assert";
import {
  checkPackages,
  type PackageInfo,
  packageInfoFromNuspec,
  packageSetProblems,
  parseCheckPackagesArguments,
  RELEASE_BUILD_FILES,
  RELEASE_PACKAGE_IDS,
} from "./check_packages.ts";
import { buildTestZip } from "./zip_test_support.ts";

function nuspec(id: string, version: string, extra = ""): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://schemas.microsoft.com/packaging/2011/10/nuspec.xsd">
  <metadata>
    <id>${id}</id>
    <version>${version}</version>
    <license type="expression">MIT</license>
    <licenseUrl>https://licenses.nuget.org/MIT</licenseUrl>
    <readme>README.md</readme>${extra}
  </metadata>
</package>`;
}

function info(id: string, version = "0.1.0", overrides: Partial<PackageInfo> = {}): PackageInfo {
  return {
    ...packageInfoFromNuspec(`${id}.${version}.nupkg`, nuspec(id, version), [
      `${id}.nuspec`,
      "README.md",
      ...(RELEASE_BUILD_FILES[id] ?? []),
    ]),
    ...overrides,
  };
}

const RELEASE = RELEASE_PACKAGE_IDS.map((id) => info(id));

Deno.test("packageInfoFromNuspec reads id, version, license expression and readme", () => {
  const parsed = packageInfoFromNuspec(
    "ToyArtEngine.Client.0.1.0-preview.1.nupkg",
    nuspec(
      "ToyArtEngine.Client",
      "0.1.0-preview.1",
      "\n    <dependencies><id>x</id></dependencies>",
    ),
    ["README.md"],
  );
  assertEquals(
    [parsed.id, parsed.version, parsed.license, parsed.readme],
    ["ToyArtEngine.Client", "0.1.0-preview.1", "MIT", "README.md"],
  );
  const bare = packageInfoFromNuspec("x.nupkg", "<package><metadata /></package>", []);
  assertEquals([bare.id, bare.license, bare.readme], [null, null, null]);
});

Deno.test("packageSetProblems accepts the five lockstep packages", () => {
  assertEquals(packageSetProblems(RELEASE, null), []);
  assertEquals(packageSetProblems(RELEASE, "0.1.0"), []);
});

Deno.test("packageSetProblems reports missing, duplicate and unknown packages", () => {
  const problems = packageSetProblems([
    ...RELEASE.filter((p) => p.id !== "ToyArtEngine.Testing"),
    info("ToyArtEngine.Server", "0.1.0", { file: "copy/ToyArtEngine.Server.0.1.0.nupkg" }),
    info("ToyArtEngine.Extra"),
  ], null);
  assertStringIncludes(problems.join("\n"), "ToyArtEngine.Testing is missing");
  assertStringIncludes(problems.join("\n"), "ToyArtEngine.Server is there 2 times");
  assertStringIncludes(problems.join("\n"), "ToyArtEngine.Extra is not a release package");
});

Deno.test("packageSetProblems reports versions that differ from each other or from --version", () => {
  const mixed = [...RELEASE.slice(1), info(RELEASE_PACKAGE_IDS[0], "0.1.1")];
  assertStringIncludes(packageSetProblems(mixed, null).join("\n"), "different versions");
  assertStringIncludes(
    packageSetProblems(RELEASE, "0.1.0-preview.1").join("\n"),
    "expected version 0.1.0-preview.1, found 0.1.0",
  );
});

Deno.test("packageSetProblems reports license, readme, file name and nuspec problems", () => {
  const [first, ...rest] = RELEASE;
  const check = (changed: Partial<PackageInfo>) =>
    packageSetProblems([{ ...first, ...changed }, ...rest], null).join("\n");
  assertStringIncludes(check({ license: "Apache-2.0" }), "license expression is Apache-2.0");
  assertStringIncludes(check({ license: null }), "license expression is missing");
  assertStringIncludes(check({ readme: null }), "names no readme");
  assertStringIncludes(check({ entries: [] }), "readme README.md is not in the package");
  assertStringIncludes(check({ file: "renamed.nupkg" }), "file name does not match");
  assertStringIncludes(check({ id: null }), "the nuspec has no id or version");
});

Deno.test("packageSetProblems reports a missing buildTransitive targets file", () => {
  const packages = RELEASE.map((pkg) =>
    pkg.id === "ToyArtEngine.Protocol"
      ? { ...pkg, entries: pkg.entries.filter((entry) => !entry.startsWith("buildTransitive/")) }
      : pkg
  );
  assertEquals(packageSetProblems(packages, null), [
    "ToyArtEngine.Protocol.0.1.0.nupkg: buildTransitive/ToyArtEngine.Protocol.targets is not in the package",
  ]);
});

Deno.test("checkPackages reads a folder of .nupkg files and throws TAE9714", async () => {
  const dir = await Deno.makeTempDir({ prefix: "toyart-check-packages-" });
  try {
    for (const id of RELEASE_PACKAGE_IDS) {
      const zip = await buildTestZip([
        { name: `${id}.nuspec`, text: nuspec(id, "0.2.0-preview.1"), deflate: true },
        { name: "README.md", text: `# ${id}` },
        ...(RELEASE_BUILD_FILES[id] ?? []).map((name) => ({ name, text: "<Project />" })),
      ]);
      await Deno.writeFile(`${dir}/${id}.0.2.0-preview.1.nupkg`, zip);
    }
    await Deno.writeTextFile(`${dir}/ToyArtEngine.Server.0.2.0-preview.1.snupkg`, "ignored");
    const packages = await checkPackages(dir, "0.2.0-preview.1");
    assertEquals(packages.length, 5);
    await assertRejects(() => checkPackages(dir, "0.2.0"), Error, "TAE9714");
    await Deno.remove(`${dir}/ToyArtEngine.Client.0.2.0-preview.1.nupkg`);
    await assertRejects(() => checkPackages(dir, null), Error, "ToyArtEngine.Client is missing");
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});

Deno.test("parseCheckPackagesArguments reads <dir> and --version", () => {
  assertEquals(parseCheckPackagesArguments(["out"]), { dir: "out", version: null });
  assertEquals(parseCheckPackagesArguments(["out", "--version", "1.0.0"]), {
    dir: "out",
    version: "1.0.0",
  });
  assertEquals(parseCheckPackagesArguments(["--version=1.0.0", "out"]).version, "1.0.0");
  assertThrows(() => parseCheckPackagesArguments([]), Error, "usage");
  assertThrows(() => parseCheckPackagesArguments(["a", "b"]), Error, "unexpected argument");
  assertThrows(() => parseCheckPackagesArguments(["a", "--version"]), Error, "needs a value");
  assertThrows(() => parseCheckPackagesArguments(["a", "--fast"]), Error, "unknown option");
});
