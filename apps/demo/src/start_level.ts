/**
 * `?level=<name>` of the demo (M23 contract §3.1): with `?automation=1` in a build that honours it
 * (dev builds and builds made with `VITE_TOYART_AUTOMATION=true`, the e2e build), the demo opens
 * that Level directly, with no title Screen and no route step, like the sandbox. The frame budget
 * e2e measures each demo Level this way. A plain production build, or a page without
 * `automation=1`, starts at the title over the Tabletop as before.
 *
 * Pure: `main.ts` passes `location.search` and whether the build allows automation.
 *
 * @module
 */

/** The demo's Levels by their `?level=` names (the frame budget cases use these names). */
export const DEMO_LEVEL_IDS = {
  tabletop: "level.tabletop",
  shelfOne: "level.shelf-one",
  windowsill: "level.windowsill",
} as const;

/** A `?level=` name of the demo. */
export type DemoLevelName = keyof typeof DEMO_LEVEL_IDS;

/** What the page starts with. */
export interface DemoStart {
  /** The Level to open directly (its Asset ID), or null for the normal start (title, Tabletop). */
  readonly level: string | null;
  /** A warning for an unknown `?level=` that would otherwise apply, else null. */
  readonly warning: string | null;
}

/**
 * The demo's start from the page's query string. `?level=` applies only with `automation=1` in a
 * build that allows automation; it takes a name of {@link DEMO_LEVEL_IDS} or one of their Asset
 * IDs. Anything else starts normally (with a warning for an unknown name).
 */
export function demoStart(search: string, automationBuild: boolean): DemoStart {
  const params = new URLSearchParams(search);
  const name = params.get("level");
  if (name === null || !automationBuild || params.get("automation") !== "1") {
    return { level: null, warning: null };
  }
  const ids: Readonly<Record<string, string>> = DEMO_LEVEL_IDS;
  const level = ids[name] ?? (Object.values(ids).includes(name) ? name : null);
  if (level !== null) return { level, warning: null };
  return {
    level: null,
    warning: `Unknown ?level=${name}; known Levels: ${Object.keys(ids).join(", ")}. ` +
      "Starting at the title.",
  };
}
