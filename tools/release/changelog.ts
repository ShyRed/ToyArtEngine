/**
 * `CHANGELOG.md` checks and release notes (DIST-11, M17 contract §12.2, §13).
 *
 * - `deno task release:check` (`changelog.ts --check`, in `ci:static`): the file starts with
 *   `## [Unreleased]`, then `## [X.Y.Z(-pre)] - YYYY-MM-DD` sections newest first; every section
 *   with a `### Breaking` list links `docs/upgrading/X.Y.Z.md` and that page exists (TAE9713).
 * - `changelog.ts --notes <version>` (release workflow): prints the section's body, the release
 *   notes of the GitHub release (no section: TAE9712).
 *
 * The layout follows Keep a Changelog: `### Added`, `Changed`, `Fixed`, `Removed`, `Security` and
 * `Breaking` under each version heading; link reference lines (`[0.1.0]: https://...`) at the end
 * of the file are not part of any section.
 *
 * @module
 */

import { toolchainErrors } from "../toolchain/toolchain_errors.ts";
import { parseVersion } from "./release_version.ts";

/** The heading of the section for changes not yet released. */
export const UNRELEASED = "Unreleased";

/** One `## [...]` section of the changelog. */
export interface ChangelogSection {
  /** `Unreleased` or a version (`0.1.0`, `0.2.0-preview.1`). */
  readonly name: string;
  /** `YYYY-MM-DD` of a released version; null for `Unreleased` or a heading without a date. */
  readonly date: string | null;
  /** The heading line as written. */
  readonly heading: string;
  /** 1-based line number of the heading. */
  readonly line: number;
  /** The lines after the heading up to the next section (link references removed), trimmed. */
  readonly body: string;
}

const SECTION_HEADING = /^## \[([^\]]+)\](?: - (\d{4}-\d{2}-\d{2}))?\s*$/;
const LINK_REFERENCE = /^\[[^\]]+\]:\s+\S+/;

/** Splits the changelog into its `## [...]` sections (text before the first one is skipped). */
export function parseChangelog(text: string): ChangelogSection[] {
  const lines = text.replaceAll("\r\n", "\n").split("\n");
  const sections: ChangelogSection[] = [];
  let current: { name: string; date: string | null; heading: string; line: number } | null = null;
  let body: string[] = [];
  const finish = () => {
    if (current === null) return;
    const kept = body.filter((line) => !LINK_REFERENCE.test(line));
    sections.push({ ...current, body: kept.join("\n").trim() });
  };
  lines.forEach((line, index) => {
    if (line.startsWith("## ")) {
      finish();
      const match = SECTION_HEADING.exec(line);
      current = {
        name: match?.[1] ?? line.slice(3).trim(),
        date: match?.[2] ?? null,
        heading: line,
        line: index + 1,
      };
      body = [];
    } else if (current !== null) {
      body.push(line);
    }
  });
  finish();
  return sections;
}

/** The upgrade page a version's breaking changes link: `docs/upgrading/X.Y.Z.md` (pre-release dropped). */
export function upgradePagePath(version: string): string {
  return `docs/upgrading/${parseVersion(version)?.core ?? version}.md`;
}

/** True when `section` has a `### Breaking` heading. */
export function hasBreakingChanges(section: ChangelogSection): boolean {
  return /^### Breaking\s*$/m.test(section.body);
}

/** Compares two SemVer versions by precedence (negative when `a` is older). */
export function compareVersions(a: string, b: string): number {
  const left = parseVersion(a);
  const right = parseVersion(b);
  if (left === null || right === null) return 0;
  const leftCore = left.core.split(".").map(Number);
  const rightCore = right.core.split(".").map(Number);
  for (let index = 0; index < 3; index++) {
    if (leftCore[index] !== rightCore[index]) return leftCore[index] - rightCore[index];
  }
  if (left.suffix === right.suffix) return 0;
  if (left.suffix === "") return 1;
  if (right.suffix === "") return -1;
  const leftParts = left.suffix.split(".");
  const rightParts = right.suffix.split(".");
  for (let index = 0; index < Math.min(leftParts.length, rightParts.length); index++) {
    const l = leftParts[index];
    const r = rightParts[index];
    if (l === r) continue;
    const lNumeric = /^\d+$/.test(l);
    const rNumeric = /^\d+$/.test(r);
    if (lNumeric && rNumeric) return Number(l) - Number(r);
    if (lNumeric) return -1;
    if (rNumeric) return 1;
    return l < r ? -1 : 1;
  }
  return leftParts.length - rightParts.length;
}

/**
 * Every problem of the changelog `text`, each a message; `pageExists` answers whether a path
 * (relative to the repository root) exists. A missing upgrade page is a TAE9713 message.
 */
export function changelogProblems(
  text: string,
  pageExists: (path: string) => boolean,
): string[] {
  const sections = parseChangelog(text);
  const problems: string[] = [];
  if (sections.length === 0 || sections[0].name !== UNRELEASED) {
    problems.push(`CHANGELOG.md must start with a "## [${UNRELEASED}]" section`);
  }
  let newer: ChangelogSection | null = null;
  for (const [index, section] of sections.entries()) {
    if (section.name === UNRELEASED) {
      if (index !== 0) problems.push(`line ${section.line}: "## [${UNRELEASED}]" must come first`);
      if (hasBreakingChanges(section) && !/docs\/upgrading\/\d+\.\d+\.\d+\.md/.test(section.body)) {
        problems.push(
          `line ${section.line}: [${UNRELEASED}] lists breaking changes but links no docs/upgrading/X.Y.Z.md page`,
        );
      }
      continue;
    }
    if (parseVersion(section.name) === null || section.date === null) {
      problems.push(
        `line ${section.line}: "${section.heading}" is not "## [X.Y.Z(-pre)] - YYYY-MM-DD"`,
      );
      continue;
    }
    if (newer !== null && compareVersions(newer.name, section.name) <= 0) {
      problems.push(
        `line ${section.line}: [${section.name}] must come after newer versions only (above it: [${newer.name}])`,
      );
    }
    newer = section;
    if (hasBreakingChanges(section)) {
      const page = upgradePagePath(section.name);
      if (!section.body.includes(page) || !pageExists(page)) {
        problems.push(toolchainErrors.upgradePageMissing({ version: section.name, page }).message);
      }
    }
  }
  return problems;
}

/** The release notes of `version`: its section's body; TAE9712 when there is no such section. */
export function releaseNotes(text: string, version: string): string {
  const section = parseChangelog(text).find((candidate) => candidate.name === version);
  if (section === undefined || section.date === null) {
    throw toolchainErrors.changelogSectionMissing({ version });
  }
  return section.body;
}

const USAGE = "usage: changelog.ts --check | --notes <version>";

/** The parsed command line: `--check` or `--notes <version>`. */
export type ChangelogCommand = { readonly kind: "check" } | {
  readonly kind: "notes";
  readonly version: string;
};

/** Parses `--check` or `--notes <version>` (`--notes=<version>`); a usage error otherwise. */
export function parseChangelogArguments(args: readonly string[]): ChangelogCommand {
  if (args.length === 1 && args[0] === "--check") return { kind: "check" };
  if (args.length === 2 && args[0] === "--notes" && args[1] !== "") {
    return { kind: "notes", version: args[1] };
  }
  if (args.length === 1 && args[0].startsWith("--notes=") && args[0].length > 8) {
    return { kind: "notes", version: args[0].slice("--notes=".length) };
  }
  throw new Error(USAGE);
}

async function main(args: readonly string[]): Promise<number> {
  const root = new URL("../../", import.meta.url);
  try {
    const command = parseChangelogArguments(args);
    const text = await Deno.readTextFile(new URL("CHANGELOG.md", root));
    if (command.kind === "notes") {
      console.log(releaseNotes(text, command.version));
      return 0;
    }
    const problems = changelogProblems(text, (path) => {
      try {
        return Deno.statSync(new URL(path, root)).isFile;
      } catch {
        return false;
      }
    });
    if (problems.length > 0) {
      console.error(`CHANGELOG.md has ${problems.length} problem(s):\n${problems.join("\n")}`);
      return 1;
    }
    console.log("CHANGELOG.md: ok");
    return 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

if (import.meta.main) Deno.exit(await main(Deno.args));
