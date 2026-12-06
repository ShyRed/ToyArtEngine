/**
 * The error catalog of the opt-in engine entries (M16 contract §22): the Gameplay Kit, the default
 * Screens and the Game test kit (TAE9031–TAE9044, inside the engine's TAE90xx–93xx range). It lives
 * apart from `engine_errors.ts` so a Game that never imports `@toyart/engine/kit`, `/screens` or
 * `/testing` does not ship its text (§2.3); `tools/catalog.ts` adds it to the engine catalog like the
 * editor's. Docs: docs/errors.md.
 *
 * @module
 */

import { defineErrors, errorTemplate } from "@toyart/core";

/** The catalog templates (code, title, level, text). Tests and docs read these. */
export const kitErrorTemplates = {
  invalidKitOption: errorTemplate<{ option: string; value: string; expected: string }>()({
    code: "TAE9031",
    title: "Invalid kit option",
    level: "error",
    what: (p) => `createKitPlugin option ${p.option} is ${p.value}; expected ${p.expected}.`,
    why: () =>
      "createKitPlugin (and each kitPlugins factory) checks its options once, before any System runs.",
    fix: () =>
      "Fix the listed option, or omit it for its default (every feature, hitStopMs 60, respawn 0.25 / 0.15 / 0.25 s, maxPrompts 4).",
  }),
  invalidKitComponent: errorTemplate<{ entity: string; component: string; problem: string }>()({
    code: "TAE9032",
    title: "Invalid kit Component data",
    level: "error",
    what: (p) => `${p.entity}: ${p.component} ${p.problem}.`,
    why: () =>
      "Kit Components pass their schema, but some combinations cannot work (a Spawner without points and with a zero area, a signalGate without inputs).",
    fix: () =>
      "Fix the Component in the Level or Prefab (the editor's inspector shows the fields).",
  }),
  unknownSignalSource: errorTemplate<{ signal: string; entity: string }>()({
    code: "TAE9033",
    title: "Unknown Signal source",
    level: "warn",
    what: (p) =>
      `${p.entity} reads the Signal "${p.signal}", but no source in the Level drives it.`,
    why: () =>
      "Signals are driven by signalSwitch, pressurePlate, signalTimer and signalGate outputs (or signals.set); a name no source writes stays off.",
    fix: () => "Check the spelling, or add a source that drives the Signal.",
  }),
  unknownNpcState: errorTemplate<{ entity: string; state: string; site: string }>()({
    code: "TAE9034",
    title: "NPC state unknown",
    level: "error",
    what: (p) =>
      `${p.entity}: npcBrain ${p.site} names the state "${p.state}", which does not exist.`,
    why: () => "npcBrain.initial and every transition's to must name one of npcBrain.states.",
    fix: () => "Add the state or fix the name (states are camelCase).",
  }),
  damageWithoutHealth: errorTemplate<{ entity: string }>()({
    code: "TAE9035",
    title: "Damage to an Entity without health",
    level: "warn",
    what: (p) => `applyDamage on ${p.entity}, which has no health Component; ignored.`,
    why: () => 'Only Entities with health take damage; applyDamage returns "ignored" for the rest.',
    fix: () => "Add a health Component to the target, or skip the call for such Entities.",
  }),
  kitComponentNotReplicated: errorTemplate<{ component: string }>()({
    code: "TAE9036",
    title: "Kit Component not replicated",
    level: "warn",
    what: (p) =>
      `The kit is installed online, but multiplayer.replicate does not list "${p.component}".`,
    why: () =>
      "Remote Copies only see kit state (health, switch state, NPC state) when its Component replicates.",
    fix: () => "Add the names of KIT_REPLICATED_COMPONENTS to the Project's multiplayer.replicate.",
  }),
  flagsServerOwned: errorTemplate<{ name: string }>()({
    code: "TAE9037",
    title: "Flags are server-owned online",
    level: "error",
    what: (p) => `flags.set("${p.name}") was called while in a Room.`,
    why: () =>
      "Online, Flags are tracked by the server (ADR 0104); the client mirrors FlagsChanged and never writes them.",
    fix: () =>
      "Change Flags through a Game Action whose Rule Handler writes IGameRoom.Flags (or a dialogue effect).",
  }),
  invalidFlagName: errorTemplate<{ name: string; kind: string }>()({
    code: "TAE9038",
    title: "Invalid Flag or Signal name",
    level: "error",
    what: (p) => `"${p.name}" is not a valid ${p.kind} name.`,
    why: () =>
      "Flag and Signal names are camelCase segments joined by dots, at most 64 characters (FLAG_NAME_PATTERN).",
    fix: () => 'Rename it, for example "metGardener" or "garden.gateOpen".',
  }),
  invalidDialogue: errorTemplate<{ dialogue: string; path: string; problem: string }>()({
    code: "TAE9039",
    title: "Invalid dialogue",
    level: "error",
    what: (p) => `Dialogue ${p.dialogue} is invalid at ${p.path}: ${p.problem}.`,
    why: () =>
      "Dialogue documents are validated on import and on load: node and choice ids, next references, at most 64 nodes, 6 choices, 8 conditions and 8 effects.",
    fix: () => "Fix the document at the listed path (deno task assets:check shows every problem).",
  }),
  invalidTransformation: errorTemplate<{ transformation: string; path: string; problem: string }>()(
    {
      code: "TAE9040",
      title: "Invalid World Transformation",
      level: "error",
      what: (p) =>
        `World Transformation ${p.transformation} is invalid at ${p.path}: ${p.problem}.`,
      why: () =>
        "worldTransformation documents need a Flag, at most 16 stages with non-decreasing atS, at most 8 particle bursts and 32 patches per stage.",
      fix: () => "Fix the document at the listed path (deno task assets:check).",
    },
  ),
  transformationPlayOnline: errorTemplate<{ id: string }>()({
    code: "TAE9041",
    title: "Transformation play online",
    level: "error",
    what: (p) => `transformations.play("${p.id}") was called while in a Room.`,
    why: () =>
      "Online, World Transformation Events start on the server clock for every member (ADR 0108).",
    fix: () => "Start it from a Rule Handler with IGameRoom.Transformations.Start(id).",
  }),
  testWorldLookupFailed: errorTemplate<{ what: string }>()({
    code: "TAE9042",
    title: "Test World lookup failed",
    level: "error",
    what: (p) => `The Test World found no ${p.what}.`,
    why: () =>
      "TestWorld.player(slot) needs a joined Local Player with a Player Character; TestWorld.entity(stableId) needs an Entity with that Stable ID.",
    fix: () =>
      "Check the Level (a Character with playerInput for the slot, the Stable ID spelling) and localPlayers.",
  }),
  buildModeUnavailable: errorTemplate<{ problem: string }>()({
    code: "TAE9043",
    title: "Build Mode unavailable",
    level: "error",
    what: (p) => `createBuildMode failed: ${p.problem}.`,
    why: () =>
      "Build Mode needs a palette with at least one entry, and every Kit Piece or Prefab entry must be known.",
    fix: () => "Pass a palette, and check each entry's kit, piece or prefab Asset ID.",
  }),
  defaultScreenReplacedWrongly: errorTemplate<{ key: string; name: string }>()({
    code: "TAE9044",
    title: "Default Screen replaced wrongly",
    level: "error",
    what: (p) => `installDefaultScreens replace["${p.key}"] is a Screen named "${p.name}".`,
    why: () => "A replacement must carry the name of the default Screen it replaces.",
    fix: () =>
      `Define the replacement with the key as its name, for example defineScreen("engine.menu.pause", ...).`,
  }),
} as const;

/** Typed factories for every kit, default Screen and test kit error. */
export const kitErrors = defineErrors(kitErrorTemplates);
