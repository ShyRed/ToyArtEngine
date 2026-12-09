/**
 * The parts of CI's `art-sheet` job (M21 contract §17.3, §20.2): every cell of the default sheet
 * (every subject at `low`, `high` and `ultra`; one cell for the Screens and the editor) is
 * captured by exactly one part, and every part's `--subjects` and `--qualities` parse.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { parseArtSheetArgs } from "./art_sheet_args.ts";
import { planSubjects, selectSubjects, sheetPlanOf } from "./art_sheet_subjects.ts";

/** One `- { name: .., subjects: .., qualities: .. }` part of the art-sheet matrix. */
interface SheetPart {
  readonly name: string;
  readonly subjects: string;
  readonly qualities: string;
}

/** The art-sheet job's matrix parts (whitespace collapsed: `deno fmt` wraps long entries). */
async function sheetParts(): Promise<SheetPart[]> {
  const workflow = await Deno.readTextFile(
    new URL("../../.github/workflows/ci.yml", import.meta.url),
  );
  const job = /\n {2}art-sheet:\n([\s\S]*?)(?=\n {2}[a-z-]+:\n)/.exec(workflow);
  assert(job !== null, "ci.yml has an art-sheet job");
  const value = '("[^"]*"|[^,"}\\s]*)';
  const entry = new RegExp(
    `- \\{ ?name: ([\\w-]+), subjects: ${value}, qualities: ${value},? ?\\}`,
    "g",
  );
  const unquote = (raw: string) => raw.startsWith('"') ? raw.slice(1, -1) : raw;
  return [...job[1].replace(/\s+/g, " ").matchAll(entry)].map((match) => ({
    name: match[1],
    subjects: unquote(match[2]),
    qualities: unquote(match[3]),
  }));
}

Deno.test("M21 §20.2: every cell of the default sheet is captured by exactly one art-sheet part", async () => {
  const parts = await sheetParts();
  assert(parts.length > 1, `found ${parts.length} parts`);
  const defaults = parseArtSheetArgs([]);
  const all = planSubjects(defaults, () => true);
  const captured = new Map<string, string[]>();
  for (const part of parts) {
    const args = parseArtSheetArgs(["--subjects", part.subjects, "--qualities", part.qualities]);
    const subjects = selectSubjects(all, args.subjects);
    for (const row of sheetPlanOf(subjects, args.qualities).rows) {
      for (const cell of row.cells) {
        const key = `${cell.subject} at ${cell.quality}`;
        captured.set(key, [...(captured.get(key) ?? []), part.name]);
      }
    }
  }
  const expected = sheetPlanOf(all, defaults.qualities).rows.flatMap((row) =>
    row.cells.map((cell) => `${cell.subject} at ${cell.quality}`)
  );
  for (const key of expected) assertEquals(captured.get(key)?.length, 1, key);
  assertEquals([...captured.keys()].filter((key) => !expected.includes(key)), []);
});
