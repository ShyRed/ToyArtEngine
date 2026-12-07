/**
 * `changelog.ts`: section parsing, the `--check` rules (order, headings, TAE9713), release notes
 * (TAE9712), SemVer ordering, the command line, and the repository's own CHANGELOG.md.
 *
 * Needs --allow-read (the last tests read CHANGELOG.md and Directory.Build.props).
 *
 * @module
 */

import { assert, assertEquals, assertStringIncludes, assertThrows } from "@std/assert";
import {
  changelogProblems,
  compareVersions,
  parseChangelog,
  parseChangelogArguments,
  releaseNotes,
  upgradePagePath,
} from "./changelog.ts";
import { readVersionPrefix, VERSION_PROPS } from "../toolchain/engine_version.ts";

const GOOD = `# Changelog

Intro text.

## [Unreleased]

### Added

- Releases.

## [0.2.0] - 2027-01-10

### Breaking

- Renamed a thing; see [the upgrade page](docs/upgrading/0.2.0.md).

## [0.2.0-preview.1] - 2027-01-02

### Fixed

- A bug.

## [0.1.0] - 2026-12-07

### Added

- First packages.

[Unreleased]: https://example.invalid/compare/v0.2.0...HEAD
[0.1.0]: https://example.invalid/releases/tag/v0.1.0
`;

const always = () => true;

Deno.test("parseChangelog splits sections and drops link references", () => {
  const sections = parseChangelog(GOOD.replaceAll("\n", "\r\n"));
  assertEquals(sections.map((section) => [section.name, section.date]), [
    ["Unreleased", null],
    ["0.2.0", "2027-01-10"],
    ["0.2.0-preview.1", "2027-01-02"],
    ["0.1.0", "2026-12-07"],
  ]);
  assertEquals(sections[3].body, "### Added\n\n- First packages.");
  assertEquals(sections[0].line, 5);
});

Deno.test("changelogProblems accepts a well-formed changelog", () => {
  assertEquals(changelogProblems(GOOD, always), []);
});

Deno.test("changelogProblems requires [Unreleased] first", () => {
  const problems = changelogProblems(GOOD.replace("## [Unreleased]\n", ""), always);
  assertStringIncludes(problems.join("\n"), 'must start with a "## [Unreleased]"');
  const moved = changelogProblems(
    "## [0.1.0] - 2026-12-07\n\n## [Unreleased]\n",
    always,
  );
  assert(moved.some((problem) => problem.includes("must come first")));
});

Deno.test("changelogProblems requires dated version headings, newest first", () => {
  const undated = changelogProblems("## [Unreleased]\n\n## [0.1.0]\n", always);
  assertStringIncludes(undated.join("\n"), 'is not "## [X.Y.Z(-pre)] - YYYY-MM-DD"');
  const badVersion = changelogProblems("## [Unreleased]\n\n## [next] - 2026-12-07\n", always);
  assertEquals(badVersion.length, 1);
  const order = changelogProblems(
    "## [Unreleased]\n\n## [0.1.0] - 2026-12-07\n\n## [0.2.0] - 2027-01-01\n",
    always,
  );
  assertStringIncludes(order.join("\n"), "[0.2.0] must come after newer versions only");
  const duplicate = changelogProblems(
    "## [Unreleased]\n\n## [0.1.0] - 2026-12-07\n\n## [0.1.0] - 2026-12-07\n",
    always,
  );
  assertEquals(duplicate.length, 1);
});

Deno.test("changelogProblems: breaking changes need a linked, existing upgrade page (TAE9713)", () => {
  const missingPage = changelogProblems(GOOD, (path) => path !== "docs/upgrading/0.2.0.md");
  assertEquals(missingPage.length, 1);
  assertStringIncludes(missingPage[0], "TAE9713");
  assertStringIncludes(missingPage[0], "docs/upgrading/0.2.0.md");
  const unlinked = changelogProblems(
    GOOD.replace("see [the upgrade page](docs/upgrading/0.2.0.md)", "no link"),
    always,
  );
  assertStringIncludes(unlinked.join("\n"), "TAE9713");
  const unreleased = changelogProblems("## [Unreleased]\n\n### Breaking\n\n- x\n", always);
  assertStringIncludes(unreleased.join("\n"), "links no docs/upgrading/X.Y.Z.md page");
});

Deno.test("upgradePagePath drops the pre-release part", () => {
  assertEquals(upgradePagePath("0.3.0-preview.2"), "docs/upgrading/0.3.0.md");
  assertEquals(upgradePagePath("1.0.0"), "docs/upgrading/1.0.0.md");
});

Deno.test("releaseNotes prints a version's section; a missing one is TAE9712", () => {
  assertEquals(releaseNotes(GOOD, "0.2.0-preview.1"), "### Fixed\n\n- A bug.");
  assertThrows(() => releaseNotes(GOOD, "9.9.9"), Error, "TAE9712");
  assertThrows(() => releaseNotes(GOOD, "Unreleased"), Error, "TAE9712");
});

Deno.test("compareVersions follows SemVer precedence", () => {
  const sorted = [
    "1.0.0-alpha",
    "1.0.0-alpha.1",
    "1.0.0-alpha.beta",
    "1.0.0-beta",
    "1.0.0-beta.2",
    "1.0.0-beta.11",
    "1.0.0-rc.1",
    "1.0.0",
    "1.0.1",
    "1.10.0",
  ];
  for (let index = 1; index < sorted.length; index++) {
    assert(compareVersions(sorted[index - 1], sorted[index]) < 0, sorted[index]);
    assert(compareVersions(sorted[index], sorted[index - 1]) > 0, sorted[index]);
  }
  assertEquals(compareVersions("0.1.0", "0.1.0"), 0);
});

Deno.test("parseChangelogArguments reads --check and --notes", () => {
  assertEquals(parseChangelogArguments(["--check"]), { kind: "check" });
  assertEquals(parseChangelogArguments(["--notes", "0.1.0"]), { kind: "notes", version: "0.1.0" });
  assertEquals(parseChangelogArguments(["--notes=0.1.0"]), { kind: "notes", version: "0.1.0" });
  for (const bad of [[], ["--notes"], ["--notes="], ["--check", "x"], ["--fix"]]) {
    assertThrows(() => parseChangelogArguments(bad), Error, "usage");
  }
});

const REPOSITORY = new URL("../../", import.meta.url);

/** True when `path` (relative to the repository root) is a file. */
function repositoryFileExists(path: string): boolean {
  try {
    return Deno.statSync(new URL(path, REPOSITORY)).isFile;
  } catch {
    return false;
  }
}

/**
 * CONTRIBUTING.md's release step 1: the `[Unreleased]` entries move under a new
 * `## [version] - date` heading directly below an emptied `## [Unreleased]`.
 */
function moveUnreleasedTo(text: string, version: string, date: string): string {
  const lines = text.replaceAll("\r\n", "\n").split("\n");
  const at = lines.indexOf("## [Unreleased]");
  assert(at >= 0, "CHANGELOG.md has no [Unreleased] section");
  lines.splice(at + 1, 0, "", `## [${version}] - ${date}`);
  return lines.join("\n");
}

Deno.test("the repository CHANGELOG.md passes the check", () => {
  const text = Deno.readTextFileSync(new URL("CHANGELOG.md", REPOSITORY));
  assertEquals(changelogProblems(text, repositoryFileExists), []);
});

Deno.test("the next pre-release of VersionPrefix can be released as CONTRIBUTING.md describes", () => {
  // M17 §0: practice tags are v<VersionPrefix>-preview.N, cut without bumping VersionPrefix. The
  // next one's section goes directly below [Unreleased], so no dated section may already claim
  // VersionPrefix itself (that would sort below its own pre-release and fail the check).
  const text = Deno.readTextFileSync(new URL("CHANGELOG.md", REPOSITORY));
  const prefix = readVersionPrefix(Deno.readTextFileSync(new URL(VERSION_PROPS, REPOSITORY)));
  const sections = parseChangelog(text);
  const released = sections.some((section) => section.date !== null && section.name === prefix);
  if (released) return; // VersionPrefix is out: the next release bumps it first (step 2).
  const previews = sections.flatMap((section) => {
    const match = new RegExp(`^${prefix.replaceAll(".", "\\.")}-preview\\.(\\d+)$`)
      .exec(section.name);
    return match === null ? [] : [Number(match[1])];
  });
  const version = `${prefix}-preview.${Math.max(0, ...previews) + 1}`;
  // Right after a release [Unreleased] is empty; the next release has at least one entry.
  const unreleased = sections.find((section) => section.name === "Unreleased");
  const withEntry = unreleased !== undefined && unreleased.body === ""
    ? text.replace("## [Unreleased]\n", "## [Unreleased]\n\n### Fixed\n\n- A sample fix.\n")
    : text;
  const releasedText = moveUnreleasedTo(withEntry, version, "2026-12-08");
  assertEquals(changelogProblems(releasedText, repositoryFileExists), []);
  assert(releaseNotes(releasedText, version).length > 0);
});
