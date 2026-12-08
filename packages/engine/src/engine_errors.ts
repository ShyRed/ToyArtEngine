/**
 * The engine error catalog (TAE90xx–93xx): createGame, automation, settings, the dev console,
 * dev tools, editor. Docs: docs/errors.md. TAE94xx–95xx belong to `@toyart/ui` (ADR 0055).
 *
 * @module
 */

import { defineErrors, errorTemplate, formatDidYouMean as hint } from "@toyart/core";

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
    why: () =>
      'createGame({ editor }) is false, or the policy is "dev" (the default) in a production build, or the Game is headless.',
    fix: () =>
      'Use a dev or automation build, or ship the editor: createGame({ editor: "ship" }) and toyartVite({ editor: true }).',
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
      "Valid values: ?renderer=auto|webgpu|webgl2, ?seed=<uint32>, ?log=<category>:<level>,*:<level>, ?debug=1|0, ?automation=1, ?quality=auto|low|medium|high|ultra, ?style=<presetId> or <presetId>:<weight>,<presetId>:<weight>, ?profile=1|marks|0, ?luminanceGuard=1|0, ?frozen=<seconds>, ?nocache=1|0.",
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
  invalidSettings: errorTemplate<{ site: string }>()({
    code: "TAE9013",
    title: "Invalid settings",
    level: "error",
    what: (p) => `${p.site} got settings that fail validation.`,
    why: () => "Local Settings are a `settings` Data Document; every field has a documented range.",
    fix: () => "Pass values of the documented ranges (each problem is listed below).",
  }),
  storedSettingsRejected: errorTemplate<{ key: string; reason: "parse" | "invalid" | "newer" }>()({
    code: "TAE9014",
    title: "Stored settings rejected",
    level: "warn",
    what: (p) => `The stored settings under "${p.key}" could not be used in full (${p.reason}).`,
    why: (p) =>
      p.reason === "parse"
        ? `The text is not JSON; it is kept under "${p.key}.broken" and defaults are used.`
        : p.reason === "newer"
        ? "A newer formatVersion was stored; defaults are used for this session and the key is never overwritten."
        : "The named units failed validation and were reset to defaults; the others were kept.",
    fix: () => "Usually a downgrade or a hand edit; nothing to do unless it repeats.",
  }),
  settingsStorageUnavailable: errorTemplate<{ operation: string }>()({
    code: "TAE9015",
    title: "Settings storage unavailable",
    level: "warn",
    what: (p) => `localStorage threw on ${p.operation}.`,
    why: () =>
      "Private mode, blocked storage or a full quota; settings live in memory for this page.",
    fix: () => "Allow site storage to keep settings across reloads.",
  }),
  unknownConsoleCommand: errorTemplate<{ name: string; candidates: readonly string[] }>()({
    code: "TAE9016",
    title: "Unknown Console Command",
    level: "error",
    what: (p) => `No Console Command "${p.name}".`,
    why: (p) => `It is not registered.${hint(p.candidates)}`,
    fix: () => "Run `help` to list the commands.",
  }),
  invalidConsoleArguments: errorTemplate<{ name: string; usage: string }>()({
    code: "TAE9017",
    title: "Invalid console arguments",
    level: "error",
    what: (p) => `Wrong arguments for "${p.name}".`,
    why: () => "The argument count or kind does not match the command.",
    fix: (p) => `Usage: ${p.usage}`,
  }),
  consoleCommandFailed: errorTemplate<{ name: string; message: string }>()({
    code: "TAE9018",
    title: "Console Command failed",
    level: "error",
    what: (p) => `"${p.name}" threw: ${p.message}`,
    why: () => "The command raised an error; the Game keeps running.",
    fix: () => "Fix the cause in the command (the message names it).",
  }),
  duplicateConsoleCommand: errorTemplate<{ name: string }>()({
    code: "TAE9019",
    title: "Duplicate Console Command",
    level: "error",
    what: (p) => `A Console Command "${p.name}" is already registered.`,
    why: () => "Command names are unique per Game.",
    fix: () => "Unregister the old one (the function register returned) or pick another name.",
  }),
  staleSettingsValue: errorTemplate<{ field: string; reason: string }>()({
    code: "TAE9020",
    title: "Stale settings value",
    level: "warn",
    what: (p) => `The stored setting ${p.field} could not be applied: ${p.reason}.`,
    why: () =>
      "That field fell back to its default; usually a Game update renamed or removed the value.",
    fix: () => "Nothing to do; the next save stores the corrected value.",
  }),
  criticalDataUnavailable: errorTemplate<{ level: string; reason: string }>()({
    code: "TAE9021",
    title: "Critical Data unavailable",
    level: "warn",
    what: (p) =>
      `Level \`${p.level}\` uses Critical Generators but has no Critical Data: ${p.reason}. Run it through the Game server (\`deno task dev\`).`,
    why: () =>
      "Critical steps of a Level Recipe run only on the server; without a Room (or when the server reports CriticalUnavailable) nothing that needs Critical Data is dressed.",
    fix: () =>
      "Play the Level in a Room of the Game server, or fix the server-side error the CriticalUnavailable message names.",
  }),
  groundHoldTimedOut: errorTemplate<{ level: string; timeoutMs: number }>()({
    code: "TAE9022",
    title: "Ground hold timed out",
    level: "warn",
    what: (p) =>
      `Player Characters were held for ${p.timeoutMs} ms waiting for the Critical Data of Level ${p.level}; they are released now.`,
    why: () =>
      "Characters are held in place until the Level's Critical Data and its colliders exist, so nobody falls through missing ground.",
    fix: () =>
      "Check the server's generation log (slow or failing critical steps) and the connection.",
  }),
  previewNeedsRoom: errorTemplate<{ reason: string }>()({
    code: "TAE9023",
    title: "Preview needs a Room",
    level: "error",
    what: (p) => `game.critical.preview needs a Room on the previewed Level: ${p.reason}.`,
    why: () =>
      "Critical params regenerate on the Game server, which only a Room reaches, and a Room regenerates only its own Level.",
    fix: () =>
      "Join a Room first (deno task dev) and preview the setting of the Level the Room plays.",
  }),
  invalidFloatingOrigin: errorTemplate<{ reason: string }>()({
    code: "TAE9024",
    title: "Invalid floating origin options",
    level: "error",
    what: (p) => `createGame({ floatingOrigin }) is invalid: ${p.reason}.`,
    why: () =>
      "Recenters snap the Floating Origin to a tile (a positive multiple of 1024 m, the period of procedural shading) once the focus is more than the threshold away (> 0 and at least half the tile), so periodic shading and Chunk Keys stay aligned (ADR 0088).",
    fix: () =>
      "Omit floatingOrigin for the defaults (threshold 1000 m, tile 1024 m), or pass a tile that is a multiple of 1024 and a threshold of at least half of it.",
  }),
  openWorldNeedsRoom: errorTemplate<{ level: string }>()({
    code: "TAE9025",
    title: "Open World needs a Room",
    level: "warn",
    what: (p) =>
      `Level ${p.level} is an Open World but the Game is not in its Room; only the home Chunk is built.`,
    why: () =>
      "An Open World streams its Chunks from the Game server's Open World Room; offline there is nothing to stream (M13 §8.1).",
    fix: () => "Run the Game through the Game server (deno task dev) so it joins the Level's Room.",
  }),
  teleportOutOfBounds: errorTemplate<{ x: number; z: number }>()({
    code: "TAE9026",
    title: "Teleport outside the Game World bounds",
    level: "error",
    what: (p) =>
      `game.openWorld.teleport to (${p.x}, ${p.z}) m lies outside the Open World's bounds.`,
    why: () =>
      "A bounded Open World has no Chunks outside settings.openWorld.bounds, so nothing could stream there.",
    fix: () => "Teleport inside the bounds (game.openWorld.bounds, in Chunks of 64 m).",
  }),
  chunkStalled: errorTemplate<{ chunk: string; seconds: number }>()({
    code: "TAE9027",
    title: "Chunk stalled",
    level: "warn",
    what: (p) =>
      `Owned Entities have been held at the border of Chunk ${p.chunk} for ${p.seconds} s because its colliders are not built.`,
    why: () =>
      "An owned Entity never enters a Chunk without colliders (a soft wall, never a fall, WLD-17); the Chunk was requested again but has not arrived.",
    fix: () =>
      "Check the connection and the server log for the Chunk (generation failures, TAE8959); game.openWorld.chunk(key) shows its data state.",
  }),
  impactSoundWithoutEvents: errorTemplate<{ entity: string }>()({
    code: "TAE9028",
    title: "impactSound without impact events",
    level: "warn",
    what: (p) =>
      `${p.entity} has an impactSound Component, but its collider.impactThreshold is 0, so it never makes a sound.`,
    why: () =>
      "Physics emits contactImpact only for colliders with impactThreshold > 0, and audio never changes physics Components.",
    fix: () =>
      "Set collider.impactThreshold above 0 (1 N suits small toys), or remove the impactSound Component.",
  }),
  noPlayerCharacterPrefab: errorTemplate<{ slot: number }>()({
    code: "TAE9029",
    title: "No Player Character Prefab",
    level: "error",
    what: (p) =>
      `Local Player ${
        p.slot + 1
      } (slot ${p.slot}) joined, but no Player Character Prefab is known to spawn for it.`,
    why: () =>
      "A joining Local Player gets a Player Character from localPlayers.prefab, else the Project's multiplayer.playerPrefab, else the Prefab slot 0's Character was spawned from; none of them is set, and the Level has no Character with playerInput.slot for this slot.",
    fix: () =>
      'Set createGame({ localPlayers: { prefab: "prefab.player" } }) (or multiplayer.playerPrefab), or author a Character with playerInput.slot for every slot in the Level.',
  }),
  invalidLocalCoopOption: errorTemplate<{ option: string; value: string; expected: string }>()({
    code: "TAE9030",
    title: "Invalid local co-op option",
    level: "error",
    what: (p) => `localPlayers.${p.option} is ${p.value}; expected ${p.expected}.`,
    why: () =>
      'createGame({ localPlayers }) and defineProject({ localPlayers }) configure local co-op: max is 1–4 (1 turns it off), the switches are booleans, deviceLost is "pausePlayer" or "pauseGame" and prefab is a Prefab Asset ID.',
    fix: () =>
      'Fix the listed field, or omit it for its default (max 1, joining true, keyboardSplit true, deviceLost "pausePlayer", arrows and badges true).',
  }),
} as const;

/** Typed factories for every engine error. */
export const engineErrors = defineErrors(engineErrorTemplates);
