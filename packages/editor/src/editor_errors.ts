/**
 * The editor error catalog (M08 §20): TAE96xx. Docs: docs/errors.md.
 *
 * TAE1115 (hot replace outside dev builds) belongs to the core range and lives in core's catalog.
 *
 * @module
 */

import { defineErrors, errorTemplate } from "@toyart/core";

/** The catalog templates (code, title, level, text). Tests and docs read these. */
export const editorErrorTemplates = {
  editorRoleRequired: errorTemplate<{ account: string | null }>()({
    code: "TAE9601",
    title: "Editor role required",
    level: "error",
    what: (p) =>
      p.account === null
        ? "Opening the editor needs a signed-in Account with the `editor` or `admin` role."
        : `Account "${p.account}" has neither the \`editor\` nor the \`admin\` role.`,
    why: () =>
      'With the editor policy "ship", a production build only lets editors and admins enter Edit Mode.',
    fix: () =>
      "Sign in with an Account that has the `editor` or `admin` role, or grant the role on the server.",
  }),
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
  editorNotInBuild: errorTemplate<Record<string, never>>()({
    code: "TAE9611",
    title: "Editor not in this build",
    level: "error",
    what: () => "This production build does not contain the editor.",
    why: () =>
      'The editor policy is "ship", but the build was made without `toyartVite({ editor: true })`.',
    fix: () => "Build with `toyartVite({ editor: true })` to ship the editor.",
  }),
} as const;

/** Typed factories: `throw editorErrors.commandFailed({ label, step, cause })`. */
export const editorErrors = defineErrors(editorErrorTemplates);
