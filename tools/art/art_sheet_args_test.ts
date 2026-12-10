/**
 * `deno task art:sheet` arguments and subjects (M21 contract §17.3): defaults, every flag, bad
 * input, the subject rows in order with missing Look Target Levels noted, and the sheet plan.
 *
 * @module
 */

import { assert, assertEquals, assertStringIncludes, assertThrows } from "@std/assert";
import { DEFAULT_SHEET_OUT, parseArtSheetArgs } from "./art_sheet_args.ts";
import {
  appsFor,
  cellFileName,
  DEMO_SHEET_LEVELS,
  perQuality,
  planSubjects,
  selectSubjects,
  sheetPlanOf,
} from "./art_sheet_subjects.ts";

Deno.test("defaults: auto renderer, low/high/ultra, demo and editor on, not strict", () => {
  assertEquals(parseArtSheetArgs([]), {
    out: DEFAULT_SHEET_OUT,
    renderer: "auto",
    qualities: ["low", "high", "ultra"],
    urls: [],
    demo: true,
    editor: true,
    strict: false,
    subjects: null,
    merge: null,
  });
});

Deno.test("--subjects and --merge: a partial sheet and the merge of partial sheets", () => {
  const args = parseArtSheetArgs(["--subjects", "lookGlade, editor", "--merge=parts"]);
  assertEquals(args.subjects, ["lookGlade", "editor"]);
  assertEquals(args.merge, "parts");
  assertThrows(() => parseArtSheetArgs(["--subjects", " , "]), Error, "at least one");
  assertThrows(() => parseArtSheetArgs(["--subjects", "a,a"]), Error, "repeats");
});

Deno.test("flags: renderer, qualities in sheet order, urls, switches, inline values", () => {
  const args = parseArtSheetArgs([
    "--renderer",
    "webgl2",
    "--qualities=high,low",
    "--url",
    "topdown=http://localhost:5080/",
    "--url=side=https://example.test/game?x=1",
    "--no-demo",
    "--no-editor",
    "--strict",
    "--out",
    "out/sheet",
  ]);
  assertEquals(args.renderer, "webgl2");
  assertEquals(args.qualities, ["low", "high"]);
  assertEquals(args.urls, [
    { label: "topdown", url: "http://localhost:5080/" },
    { label: "side", url: "https://example.test/game?x=1" },
  ]);
  assertEquals([args.demo, args.editor, args.strict], [false, false, true]);
  assertEquals(args.out, "out/sheet");
});

Deno.test("bad arguments throw with a readable message", () => {
  assertThrows(() => parseArtSheetArgs(["--renderer", "vulkan"]), Error, "webgpu or webgl2");
  assertThrows(() => parseArtSheetArgs(["--qualities", "low,epic"]), Error, '"epic"');
  assertThrows(() => parseArtSheetArgs(["--qualities", "low,low"]), Error, "repeats");
  assertThrows(() => parseArtSheetArgs(["--url", "nolabel"]), Error, "<label>=<url>");
  assertThrows(() => parseArtSheetArgs(["--url", "a=ftp://x/"]), Error, "http and https");
  assertThrows(() => parseArtSheetArgs(["--url", "a=http://x/", "--url", "a=http://y/"]), Error);
  assertThrows(() => parseArtSheetArgs(["--fast"]), Error, "Unknown argument --fast");
  assertThrows(() => parseArtSheetArgs(["--out"]), Error, "needs a value");
});

Deno.test("subjects: Look Targets, crowd, demo, Screens, editor, urls; missing Levels noted", () => {
  const args = parseArtSheetArgs(["--url", "topdown=http://localhost:5080/"]);
  const subjects = planSubjects(args, (level) => level === "lookVillage");
  assertEquals(subjects.map((s) => s.subject), [
    "lookMeadow",
    "lookGlade",
    "lookVillage",
    "lookDesert",
    "toyFigureCrowd",
    ...DEMO_SHEET_LEVELS.map((d) => d.subject),
    "title",
    "pause",
    "settings",
    "dialogue",
    "hud",
    "editor",
    "topdown",
  ]);
  const missing = subjects.filter((s) => s.missing !== undefined).map((s) => s.subject);
  assertEquals(missing, ["lookMeadow", "lookGlade", "lookDesert", "toyFigureCrowd"]);
  assertStringIncludes(subjects[0].missing!, "look-meadow.level.json");
  const none = planSubjects(parseArtSheetArgs(["--no-demo", "--no-editor"]), () => true);
  assert(!none.some((s) => s.kind === "demoLevel" || s.kind === "editor"));
});

Deno.test("the sheet plan has a cell per Quality, and one for Screens and the editor", () => {
  const args = parseArtSheetArgs([]);
  const subjects = planSubjects(args, () => true);
  const plan = sheetPlanOf(subjects, args.qualities);
  assertEquals(plan.columns, ["low", "high", "ultra"]);
  for (const [index, row] of plan.rows.entries()) {
    const expected = perQuality(subjects[index]) ? 3 : 1;
    assertEquals(row.cells.length, expected, row.subject);
  }
  const title = plan.rows.find((row) => row.subject === "title")!;
  assertEquals(title.cells[0], { subject: "title", quality: "screen", column: 0 });
  assertEquals(
    cellFileName({ subject: "lookVillage", quality: "ultra" }),
    "cells/lookVillage-ultra.png",
  );
  assertEquals(cellFileName({ subject: "a b/c", quality: "low" }), "cells/a-b-c-low.png");
});

Deno.test("selectSubjects keeps the named subjects in row order; appsFor names their apps", () => {
  const subjects = planSubjects(parseArtSheetArgs([]), () => true);
  assertEquals(selectSubjects(subjects, null).length, subjects.length);
  const picked = selectSubjects(subjects, ["editor", "lookGlade"]);
  assertEquals(picked.map((s) => s.subject), ["lookGlade", "editor"]);
  assertEquals(appsFor(picked), ["sandbox"]);
  assertEquals(appsFor(selectSubjects(subjects, ["title", "demoTabletop"])), ["demo", "examples"]);
  assertEquals(appsFor(subjects), ["sandbox", "demo", "examples"]);
  // M22 §21.1: the dialogue and HUD rows open in the sandbox through __toyart.ui.openScreen.
  assertEquals(appsFor(selectSubjects(subjects, ["dialogue", "hud"])), ["sandbox"]);
  assertEquals(appsFor(selectSubjects(subjects, ["pause"])), ["examples"]);
  assertThrows(() => selectSubjects(subjects, ["lookMoon"]), Error, "unknown lookMoon");
});
