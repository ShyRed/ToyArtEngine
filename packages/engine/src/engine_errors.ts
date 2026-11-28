/**
 * The engine error catalog (TAE9xxx): createGame, automation, dev tools, editor. Docs: docs/errors.md.
 *
 * @module
 */

import { defineErrors, errorTemplate } from "@toyart/core";

/** The catalog templates (code, title, level, text). Tests and docs read these. */
export const engineErrorTemplates = {
  containerNotFound: errorTemplate<{ container: string }>()({
    code: "TAE9001",
    title: "Container not found",
    level: "error",
    what: (p) => `No element matches the container ${p.container}.`,
    why: () => "A browser Game mounts its canvas and the Overlay into this element.",
    fix: () =>
      'Add the element (for example <div id="game"></div>) before start(), or pass the HTMLElement itself.',
  }),
  editorDisabled: errorTemplate<{ method: string }>()({
    code: "TAE9002",
    title: "Editor disabled",
    level: "error",
    what: (p) => `${p.method} was called, but the editor is disabled.`,
    why: () => "createGame({ editor }) is false (the default until the editor exists).",
    fix: () => "Pass createGame({ editor: true }) in dev builds.",
  }),
  gameStopped: errorTemplate<{ method: string }>()({
    code: "TAE9003",
    title: "Game stopped",
    level: "error",
    what: (p) => `${p.method} was called after stop().`,
    why: () =>
      "stop() released the loop, devices, renderer and World; a stopped Game cannot run again.",
    fix: () => "Create a new Game with createGame().",
  }),
  invalidUrlOption: errorTemplate<{ option: string; value: string; reason: string }>()({
    code: "TAE9004",
    title: "Invalid URL option",
    level: "warn",
    what: (p) => `?${p.option}=${p.value} is ignored: ${p.reason}.`,
    why: () => "URL options are parsed strictly; an invalid value is ignored with this warning.",
    fix: () =>
      "Valid values: ?renderer=auto|webgpu|webgl2, ?seed=<uint32>, ?log=<category>:<level>,*:<level>, ?debug=1|0, ?automation=1, ?quality=auto|low|medium|high, ?style=<presetId> or <presetId>:<weight>,<presetId>:<weight>.",
  }),
  unknownEntity: errorTemplate<{ method: string; entity: number }>()({
    code: "TAE9005",
    title: "Unknown Entity",
    level: "error",
    what: (p) => `${p.method}(${p.entity}): no live Entity has this id.`,
    why: () => "The Entity was despawned or never existed (ids are never reused).",
    fix: () => "Get current ids from __toyart.find() right before using them.",
  }),
  gameAlreadyStarted: errorTemplate<{ state: string }>()({
    code: "TAE9006",
    title: "Game already started",
    level: "error",
    what: (p) => `start() was called again (state "${p.state}").`,
    why: () => "A Game starts exactly once.",
    fix: () => "Call start() once; to restart, stop() this Game and create a new one.",
  }),
  replayLevelMismatch: errorTemplate<{ recorded: string; given: string }>()({
    code: "TAE9008",
    title: "Replay Level mismatch",
    level: "error",
    what: (p) =>
      `The recording was made in Level "${p.recorded}", but replayRecording() got Level "${p.given}".`,
    why: () => "A recording replays only from the Level it was made in.",
    fix: () => "Pass the Level the recording was made in, or fix recording.meta.level.",
  }),
  replayStartsAfterTickZero: errorTemplate<{ startTick: number }>()({
    code: "TAE9009",
    title: "Replay of a recording started after Tick 0",
    level: "error",
    what: (p) =>
      `The recording started at Game Tick ${p.startTick}, but replayRecording() replays from Tick 0 of a fresh Game.`,
    why: () =>
      "Jump press stamps, timers, coyote time and platform phases count absolute Ticks and depend on everything since the Level loaded, so a late recording replays to a different State Hash.",
    fix: () =>
      "Record from Tick 0 of a fresh Game right after the Level load (createGame({ level }), start(), startRecording()), or replay it with game.input.replay() in the Game it was made in.",
  }),
  levelAndStartLevel: errorTemplate<{ level: string; startLevel: string }>()({
    code: "TAE9011",
    title: "Level and startLevel",
    level: "error",
    what: (p) =>
      `createGame got both \`level\` (${p.level}) and \`startLevel\` ("${p.startLevel}").`,
    why: () => "Both name the Level start() loads; only one can win.",
    fix: () => "Keep one of them (a Project Definition's startLevel is used when both are unset).",
  }),
  invalidProject: errorTemplate<{ project: string; reason: string }>()({
    code: "TAE9012",
    title: "Invalid project",
    level: "error",
    what: (p) => `Project "${p.project}" is invalid: ${p.reason}.`,
    why: () =>
      "A Project Definition (defineProject in an app's toyart.project.ts) is read by the Game, the importer, the schema and catalog tools and the headless tests, so it must be valid everywhere.",
    fix: () =>
      'Use a lower-case kebab name ("sandbox"), a level.* Asset ID as startLevel, camelCase Level Script names, and export exactly one ProjectDefinition per toyart.project.ts.',
  }),
} as const;

/** Typed factories for every engine error. */
export const engineErrors = defineErrors(engineErrorTemplates);
