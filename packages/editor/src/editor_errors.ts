/**
 * The editor error catalog (M08 §20): TAE96xx. Docs: docs/errors.md.
 *
 * TAE1115 (hot replace outside dev builds) belongs to the core range and lives in core's catalog.
 * TAE9601 (editor role required) and TAE9611 (editor not in this build) are raised by the engine
 * before the editor loads, so their templates live in the engine (`editor_gate_errors.ts`).
 *
 * @module
 */

import { defineErrors, errorTemplate } from "@toyart/core";

/** The catalog templates (code, title, level, text). Tests and docs read these. */
export const editorErrorTemplates = {
  saveConflict: errorTemplate<{ document: string; revision: string; currentRevision: string }>()({
    code: "TAE9602",
    title: "Save conflict",
    level: "warn",
    what: (p) =>
      `"${p.document}" changed on the server (revision ${p.currentRevision}, edited from ${p.revision}).`,
    why: () => "Someone saved the document after the editor loaded it; saving now would lose that.",
    fix: () => "Merge the changes or overwrite them in the conflict dialog.",
  }),
  saveFailed: errorTemplate<{ document: string; reason: string; cause?: unknown }>()({
    code: "TAE9603",
    title: "Save failed",
    level: "error",
    what: (p) => `Saving "${p.document}" failed: ${p.reason}`,
    why: () => "The server rejected the save or the document could not be written.",
    fix: () => "Read the wrapped error code, fix the data or the connection and save again.",
  }),
  duplicateExtensionName: errorTemplate<{ kind: string; name: string }>()({
    code: "TAE9604",
    title: "Duplicate editor extension or panel",
    level: "error",
    what: (p) => `The ${p.kind} name "${p.name}" is used twice.`,
    why: () =>
      "Editor Extensions, panels, tools, gizmos and field editors are addressed by unique names; built-in panel names are reserved.",
    fix: () => "Rename one of them (camelCase, unique).",
  }),
  commandFailed: errorTemplate<{ label: string; step: "do" | "undo" | "redo"; cause?: unknown }>()(
    {
      code: "TAE9605",
      title: "Editor command failed",
      level: "error",
      what: (p) => `The editor command "${p.label}" failed in ${p.step}.`,
      why: () => "The command threw; the undo history is unchanged and the World was restored.",
      fix: () => "Read the cause; a field value or Entity the command expected may be invalid.",
    },
  ),
  noServerOrDocument: errorTemplate<{ action: string; reason: "noServer" | "noDocument" }>()({
    code: "TAE9606",
    title: "No Game server or document",
    level: "warn",
    what: (p) =>
      p.reason === "noServer"
        ? `${p.action} needs a Game server, and this Game has none.`
        : `${p.action} needs a Level document, and this Level is defined in code.`,
    why: () => "The editor saves through the Game server's documents API, never through Vite.",
    fix: () =>
      "Run the Game with its server (`deno task dev` or `dotnet run`), or edit a Level document.",
  }),
  fieldRemovedByHotReload: errorTemplate<{ component: string; field: string }>()({
    code: "TAE9607",
    title: "Field removed by hot reload",
    level: "warn",
    what: (p) => `"${p.component}.${p.field}" is in the data but no longer in the reloaded schema.`,
    why: () => "A hot reload removed the field; the value stays until the next save drops it.",
    fix: () => "Save to drop it, or restore the field in the Behavior's schema.",
  }),
  uploadFailed: errorTemplate<{ file: string; reason: string; cause?: unknown }>()({
    code: "TAE9608",
    title: "Upload failed",
    level: "error",
    what: (p) => `Uploading "${p.file}" failed: ${p.reason}`,
    why: () => "The server rejected the upload (see the wrapped TAE88xx code).",
    fix: () => "Check the file type and size, then upload again.",
  }),
  defaultSpawnPointMissing: errorTemplate<{ name: string }>()({
    code: "TAE9609",
    title: "Default spawn point missing",
    level: "warn",
    what: (p) => `No \`spawnPoint\` Entity is named "${p.name}".`,
    why: () => "Loading the Level without a spawn point name uses the default one.",
    fix: () => "Add a spawn point with that name, or change `settings.spawnPoint`.",
  }),
  spawnPointOutOfBounds: errorTemplate<{ uid: string }>()({
    code: "TAE9610",
    title: "Spawn point out of bounds",
    level: "warn",
    what: (p) => `Spawn point "${p.uid}" lies below \`killPlaneY\` or outside \`bounds\`.`,
    why: () => "An Entity placed there falls out of the Level at once.",
    fix: () => "Move the spawn point inside the bounds and above the kill plane.",
  }),
  criticalCatalogUnavailable: errorTemplate<{ reason: string }>()({
    code: "TAE9612",
    title: "Critical catalog unavailable",
    level: "warn",
    what: (p) => `The critical Generator catalog could not be loaded: ${p.reason}.`,
    why: () =>
      "Critical override rows come from the Game server's GET /api/critical-generators; without it they are read-only.",
    fix: () => "Run the editor through the Game server (deno task dev) and sign in.",
  }),
  terrainEditingUnavailable: errorTemplate<{ reason: string }>()({
    code: "TAE9613",
    title: "Terrain editing unavailable",
    level: "warn",
    what: (p) => `The Terrain brush cannot edit here: ${p.reason}.`,
    why: () =>
      "Terrain edits are Game World edits the Game server computes and stores, so the brush needs a Room whose Level has a critical terrain step.",
    fix: () =>
      "Run the Game through the Game server (deno task dev), join the Level's Room, and point the brush at generated terrain.",
  }),
  worldMapNeedsOpenWorld: errorTemplate<Record<string, never>>()({
    code: "TAE9614",
    title: "World Map needs an Open World",
    level: "warn",
    what: () =>
      "The World Map shows Open Worlds only; this Level is not one, or the Game is not in its Room.",
    why: () => "The map draws the Chunks an Open World streams around the Player (M13 §16.2).",
    fix: () =>
      "Open an Open World Level (settings.openWorld) through the Game server (deno task dev).",
  }),
  invalidWorkspaceState: errorTemplate<{ path: string; problem: string }>()({
    code: "TAE9615",
    title: "Invalid Workspace State",
    level: "warn",
    what: (p) =>
      `The stored Workspace State is invalid at ${p.path}: ${p.problem}. The default layouts were restored.`,
    why: () =>
      "The editor keeps the Workspace State per Project in localStorage; a document that does not read or migrate would leave a broken editor, so it is replaced (M22 §7).",
    fix: () =>
      "Nothing to do: arrange the panels again. Report it if a layout saved by this editor version does not load.",
  }),
  invalidWorkspaceLayout: errorTemplate<{ extension: string; layout: string; problem: string }>()({
    code: "TAE9616",
    title: "Invalid Workspace Layout",
    level: "error",
    what: (p) =>
      `Editor Extension "${p.extension}": Workspace Layout "${p.layout}" is skipped: ${p.problem}.`,
    why: () =>
      "A Workspace Layout places known panels in the left, right and bottom docks under a name no built-in or other Extension layout uses (M22 §7).",
    fix: () =>
      "Rename the layout or fix its docks and tab groups so they name only registered panels.",
  }),
} as const;

/** Typed factories: `throw editorErrors.commandFailed({ label, step, cause })`. */
export const editorErrors = defineErrors(editorErrorTemplates);
