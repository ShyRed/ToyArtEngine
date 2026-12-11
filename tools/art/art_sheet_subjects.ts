/**
 * What the Art Review sheet shows (M21 contract §17.3), in row order: the four Look Target Levels
 * at each Quality (frozen render time), the Toy Figure crowd, the demo's Levels at each Quality,
 * the default Screens (title, pause, settings) and the dialogue and HUD states (M22 §21.1), the
 * editor shell (F1 open on `lookVillage`) and
 * every `--url` page at each Quality. A subject whose Level does not exist yet is planned with a
 * `missing` note (drawn as a "missing" row; `--strict` turns it into TAE9724). Pure.
 *
 * @module
 */

import {
  LOOK_LEVELS,
  missingLevelNote,
  TOY_FIGURE_CROWD,
} from "../../apps/sandbox/e2e/look_levels.ts";
import type { ArtSheetArgs, SheetQuality } from "./art_sheet_args.ts";
import type { SheetCellPlan, SheetPlan } from "./sheet_layout.ts";

/** The demo's Levels (Asset IDs) and their sheet subject names. */
export const DEMO_SHEET_LEVELS: readonly { readonly subject: string; readonly level: string }[] = [
  { subject: "demoTabletop", level: "level.tabletop" },
  { subject: "demoShelfOne", level: "level.shelf-one" },
];

/** The default Screens on the sheet, in order (the examples app's `default-screens` example). */
export const EXAMPLE_SCREENS = ["title", "pause", "settings"] as const;

/**
 * The UI states the sandbox opens through `__toyart.ui.openScreen` (the dialogue box with its
 * line revealed, the HUD kit sample; M22 §21.1).
 */
export const SANDBOX_SCREENS = ["dialogue", "hud"] as const;

/** Every Screen row of the sheet, in order. */
export const SHEET_SCREENS = [...EXAMPLE_SCREENS, ...SANDBOX_SCREENS] as const;

/** The app a Screen row is captured in. */
export function screenApp(screen: typeof SHEET_SCREENS[number]): "examples" | "sandbox" {
  return (EXAMPLE_SCREENS as readonly string[]).includes(screen) ? "examples" : "sandbox";
}

/** The Level the editor shell opens on. */
export const EDITOR_SHEET_LEVEL = "lookVillage";

/** One row of the sheet. */
export type ArtSubject =
  /** A sandbox Level at each Quality, frozen (Look Targets, the Toy Figure crowd). */
  | { readonly kind: "sandboxLevel"; readonly subject: string; readonly level: string }
  /** A demo Level (Asset ID) at each Quality. */
  | { readonly kind: "demoLevel"; readonly subject: string; readonly level: string }
  /** A default Screen (one cell). */
  | { readonly kind: "screen"; readonly subject: typeof SHEET_SCREENS[number] }
  /** The editor shell on {@link EDITOR_SHEET_LEVEL} (one cell). */
  | { readonly kind: "editor"; readonly subject: "editor"; readonly level: string }
  /** A `--url` page at each Quality. */
  | { readonly kind: "url"; readonly subject: string; readonly url: string };

/** A planned subject, with why it cannot be captured when its Level does not exist yet. */
export type PlannedSubject = ArtSubject & { readonly missing?: string };

/** Whether a subject has one cell per Quality (else one cell in the first column). */
export function perQuality(subject: ArtSubject): boolean {
  return subject.kind !== "screen" && subject.kind !== "editor";
}

/** The subjects of a run, in row order; `available(level)` says whether a Level exists. */
export function planSubjects(
  args: ArtSheetArgs,
  available: (level: string) => boolean,
): PlannedSubject[] {
  const subjects: PlannedSubject[] = [];
  const missing = (level: string, subject: string) =>
    available(level) ? {} : { missing: missingLevelNote(level, `art sheet ${subject}`) };
  for (const level of LOOK_LEVELS) {
    subjects.push({
      kind: "sandboxLevel",
      subject: level.name,
      level: level.name,
      ...missing(level.name, level.name),
    });
  }
  subjects.push({
    kind: "sandboxLevel",
    subject: TOY_FIGURE_CROWD.name,
    level: TOY_FIGURE_CROWD.name,
    ...missing(TOY_FIGURE_CROWD.name, TOY_FIGURE_CROWD.name),
  });
  if (args.demo) {
    for (const demo of DEMO_SHEET_LEVELS) subjects.push({ kind: "demoLevel", ...demo });
  }
  for (const screen of SHEET_SCREENS) subjects.push({ kind: "screen", subject: screen });
  if (args.editor) {
    subjects.push({
      kind: "editor",
      subject: "editor",
      level: EDITOR_SHEET_LEVEL,
      ...missing(EDITOR_SHEET_LEVEL, "editor"),
    });
  }
  for (const page of args.urls) subjects.push({ kind: "url", subject: page.label, url: page.url });
  return subjects;
}

/** The sheet layout plan: columns are the Qualities, one row per subject. */
export function sheetPlanOf(
  subjects: readonly ArtSubject[],
  qualities: readonly SheetQuality[],
): SheetPlan {
  return {
    columns: [...qualities],
    rows: subjects.map((subject) => {
      const cells: SheetCellPlan[] = perQuality(subject)
        ? qualities.map((quality, column) => ({ subject: subject.subject, quality, column }))
        : [{ subject: subject.subject, quality: subject.kind, column: 0 }];
      return { subject: subject.subject, cells };
    }),
  };
}

/** The file name of a cell's own PNG (`cells/<subject>-<quality>.png`). */
export function cellFileName(cell: Pick<SheetCellPlan, "subject" | "quality">): string {
  const safe = (text: string) => text.replace(/[^a-zA-Z0-9-]+/g, "-");
  return `cells/${safe(cell.subject)}-${safe(cell.quality)}.png`;
}

/**
 * The planned subjects `--subjects` names, in row order; null keeps every subject. A name that is
 * not a planned subject throws, listing the known names.
 */
export function selectSubjects(
  subjects: readonly PlannedSubject[],
  names: readonly string[] | null,
): PlannedSubject[] {
  if (names === null) return [...subjects];
  const known = subjects.map((subject) => subject.subject);
  const unknown = names.filter((name) => !known.includes(name));
  if (unknown.length > 0) {
    throw new Error(`--subjects: unknown ${unknown.join(", ")} (known: ${known.join(", ")})`);
  }
  return subjects.filter((subject) => names.includes(subject.subject));
}

/** An app the sheet builds and serves. */
export type SheetApp = "sandbox" | "demo" | "examples";

/** The apps a capture of `subjects` needs built and served (Look Targets and the editor: sandbox). */
export function appsFor(subjects: readonly PlannedSubject[]): SheetApp[] {
  const needed = new Set<SheetApp>();
  for (const subject of subjects) {
    if (subject.missing !== undefined) continue;
    if (subject.kind === "sandboxLevel" || subject.kind === "editor") needed.add("sandbox");
    if (subject.kind === "demoLevel") needed.add("demo");
    if (subject.kind === "screen") needed.add(screenApp(subject.subject));
  }
  return (["sandbox", "demo", "examples"] as const).filter((app) => needed.has(app));
}
