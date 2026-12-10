/**
 * The core error catalog: TAE10xx World/Entities/schemas, TAE11xx Systems/loop/events,
 * TAE12xx registry, TAE13xx random/math/debug draw. Docs: docs/errors.md.
 *
 * @module
 */

import { defineErrors, errorTemplate } from "./define_errors.ts";
import { formatDidYouMean as hint } from "./did_you_mean.ts";

/** "mover" -> "Mover": the naming convention for definition constants. */
function pascal(name: string): string {
  return name.length === 0 ? name : name[0].toUpperCase() + name.slice(1);
}

/** Names that reach object prototypes (M04 D16); kept in sync with RESERVED_NAMES in names.ts. */
const RESERVED_WORDS: readonly string[] = ["__proto__", "constructor", "prototype"];

/** Parameters shared by "unknown name" errors. */
interface UnknownName {
  /** The name that was not found. */
  readonly name: string;
  /** Where it was used, e.g. "world.spawn()". */
  readonly site: string;
  /** didYouMean() suggestions. */
  readonly candidates: readonly string[];
}

/** The catalog templates (code, title, level, text). Tests and docs read these. */
export const coreErrorTemplates = {
  unknownComponent: errorTemplate<UnknownName>()({
    code: "TAE1001",
    title: "Unknown Component",
    level: "error",
    what: (p) => `"${p.name}" in ${p.site}.`,
    why: (p) => `No Component named "${p.name}" is registered in this Game.${hint(p.candidates)}`,
    fix: (p) =>
      `Register its definition in a Plugin's \`components\` (definePlugin({ name, components: [${
        pascal(p.name)
      }] })) and pass the Plugin to createGame({ plugins }), or fix the name.`,
  }),
  entityNotAlive: errorTemplate<{ entity: number; operation: string }>()({
    code: "TAE1002",
    title: "Entity not alive",
    level: "error",
    what: (p) => `${p.operation} on Entity ${p.entity}, which has been despawned.`,
    why: () => "The Entity's despawn was already flushed, so it no longer exists in this World.",
    fix: () =>
      "Check world.isAlive(entity) first, or make the change before despawning the Entity.",
  }),
  invalidComponentData: errorTemplate<{ site: string; level?: string }>()({
    code: "TAE1003",
    title: "Invalid Component data",
    level: "error",
    what: (p) =>
      p.level === undefined
        ? `${p.site} got data that does not match its schema.`
        : `${p.site} for Level "${p.level}" got data that does not match its schema.`,
    why: () => "Every listed field breaks a rule of its Component or event schema.",
    fix: () =>
      "Fix each problem listed below; the allowed values come from the field definitions (registry.component(name).fields).",
  }),
  invalidName: errorTemplate<{ kind: string; name: string }>()({
    code: "TAE1004",
    title: "Invalid name",
    level: "error",
    what: (p) => `${p.kind} name "${p.name}".`,
    why: (p) =>
      p.name === "id"
        ? 'A Component may not be named "id": every Entity object already has an `id` key.'
        : RESERVED_WORDS.includes(p.name)
        ? `"${p.name}" is reserved: names become object keys in documents and records, and "__proto__", "constructor" and "prototype" would reach object prototypes.`
        : `${p.kind} names must be camelCase: a lowercase letter followed by letters and digits (/^[a-z][a-zA-Z0-9]*$/), with no dots, and not one of the reserved words "__proto__", "constructor", "prototype".`,
    fix: () =>
      'Rename it, for example "myThing" (System keys are short names; the Plugin prefix is added for you).',
  }),
  invalidFieldDefinition: errorTemplate<{ path: string; reason: string }>()({
    code: "TAE1005",
    title: "Invalid field definition",
    level: "error",
    what: (p) => `Field "${p.path}": ${p.reason}.`,
    why: () =>
      "field.* builders check their own options so a schema can never describe impossible data.",
    fix: () =>
      "Fix the field options: defaults must lie within min/max, an enum needs at least one value, maxLength must be >= 0, and an entity field is never wrapped in field.optional() (null already means no reference).",
  }),
  parentCycle: errorTemplate<{ entities: readonly number[] }>()({
    code: "TAE1006",
    title: "Parent cycle",
    level: "error",
    what: (p) => `Entities ${p.entities.join(" -> ")} form a parent loop.`,
    why: () =>
      "core.hierarchy computes each child from its parent; a loop has no root to start from.",
    fix: () => "Set one parent.entity in the loop to null or to an Entity outside the loop.",
  }),
  flushRunaway: errorTemplate<{ rounds: number }>()({
    code: "TAE1007",
    title: "Runaway hook cascade",
    level: "error",
    what: (p) => `Applying structural changes needed more than ${p.rounds} rounds.`,
    why: () => "Query hooks keep making structural changes that trigger more hooks.",
    fix: () =>
      "Make hooks idempotent: check world.has() before add/remove, and do not spawn from a hook of a query the new Entity also matches.",
  }),
  querySingleAmbiguous: errorTemplate<{ query: string; size: number }>()({
    code: "TAE1008",
    title: "Query has several members",
    level: "error",
    what: (p) => `query.single() on "${p.query}" found ${p.size} Entities.`,
    why: () => "single() is for queries with at most one member, such as the Player.",
    fix: () => "Iterate the query instead, or narrow it with more `with`/`without` Components.",
  }),
  duplicateStableId: errorTemplate<{ uid: string; entities: readonly number[] }>()({
    code: "TAE1009",
    title: "Duplicate Stable ID",
    level: "error",
    what: (p) => `Two Entities claim Stable ID "${p.uid}" (Entities ${p.entities.join(", ")}).`,
    why: () =>
      "Stable IDs are unique per World: documents, Saves and references find an Entity by its Stable ID.",
    fix: () => "Give the new Entity another id, or despawn the old one first.",
  }),
  invalidStableId: errorTemplate<{ value: string; suggestion: string }>()({
    code: "TAE1010",
    title: "Invalid Stable ID",
    level: "error",
    what: (p) => `"${p.value}" is not a Stable ID.`,
    why: () =>
      'A Stable ID is lower-case kebab segments ([a-z0-9][a-z0-9-]{0,39}) joined by "/", at most 512 characters; the first segment is never "root" and ":" is reserved.',
    fix: (p) =>
      p.suggestion === ""
        ? 'Use a lower-case kebab id such as "crate-1".'
        : `Use "${p.suggestion}".`,
  }),
  invalidComponentMigrations: errorTemplate<
    { component: string; version: number; missing: readonly number[]; found: readonly number[] }
  >()({
    code: "TAE1011",
    title: "Invalid Component migrations",
    level: "error",
    what: (p) =>
      `Component "${p.component}" version ${p.version} needs migrations from ${
        p.missing.join(", ")
      } (found: ${p.found.length === 0 ? "none" : p.found.join(", ")}).`,
    why: () =>
      "Documents store the version their Component data was written with; every older version needs exactly one upgrade step (from 1 to version - 1, contiguous).",
    fix: () => "Add the missing migration steps, remove duplicate ones, or lower `version`.",
  }),
  systemOrderCycle: errorTemplate<{ phase: string; cycle: readonly string[] }>()({
    code: "TAE1101",
    title: "System order cycle",
    level: "error",
    what: (p) => `Systems in phase "${p.phase}" form a cycle: ${p.cycle.join(" -> ")}.`,
    why: () => "after/before references must not loop, or no System could run first.",
    fix: () =>
      "Remove one after/before reference in the cycle (game.printSystems() shows the declared references).",
  }),
  unknownOrderReference: errorTemplate<
    { system: string; reference: string; candidates: readonly string[] }
  >()({
    code: "TAE1102",
    title: "Unknown order reference",
    level: "error",
    what: (p) => `"${p.reference}" in the after/before of ${p.system}.`,
    why: (p) =>
      `No full System name, label, or short name of a System in the same Plugin is "${p.reference}".${
        hint(p.candidates)
      }`,
    fix: () =>
      'Use a full System name ("render.sync"), a label ("physics"), or the short name of a System in the same Plugin ("move").',
  }),
  crossPhaseOrder: errorTemplate<
    { system: string; phase: string; reference: string; referencePhase: string }
  >()({
    code: "TAE1103",
    title: "Order reference in another phase",
    level: "error",
    what: (p) =>
      `${p.system} (${p.phase}) is ordered against ${p.reference} (${p.referencePhase}).`,
    why: () =>
      "after/before only order Systems within one phase; the phases themselves always run in PHASES order.",
    fix: () => "Remove the reference, or move one of the Systems to the other phase.",
  }),
  invalidStepCount: errorTemplate<{ ticks: unknown }>()({
    code: "TAE1104",
    title: "Invalid step count",
    level: "error",
    what: (p) => `step(${String(p.ticks)}).`,
    why: () => "step() takes a non-negative safe integer number of Ticks.",
    fix: () => "Pass an integer such as step(1) or step(60), or omit it for one Tick.",
  }),
  catchUpLimitReached: errorTemplate<{ dropped: number; maxCatchUpTicks: number }>()({
    code: "TAE1105",
    title: "Catch-up limit reached",
    level: "warn",
    what: (p) => `Dropped ${p.dropped} Ticks after running ${p.maxCatchUpTicks} this Frame.`,
    why: (p) =>
      `The Frame covered more than ${p.maxCatchUpTicks} Ticks of time (for example after a stall or a hidden tab); the simulation slows down instead of spiralling.`,
    fix: () =>
      "Harmless after a stall or a hidden tab. If it repeats, profile a Frame in the browser's performance panel (per-System timings arrive with DEV-10) or lower the tickRate.",
  }),
  timeScaleOutOfRange: errorTemplate<{ scale: number }>()({
    code: "TAE1106",
    title: "Time scale out of range",
    level: "error",
    what: (p) => `setScale(${p.scale}).`,
    why: () => "The time scale must be a number from 0 to 4 inclusive.",
    fix: () => "Clamp the scale to 0..4; use pause() to stop Ticks while Frames keep running.",
  }),
  assistScaleOutOfRange: errorTemplate<{ scale: number }>()({
    code: "TAE1116",
    title: "Assist time scale out of range",
    level: "error",
    what: (p) => `time.assistScale = ${p.scale}.`,
    why: () =>
      "The Game Speed assist (A11Y-07) slows the Game to 50-100 %: assistScale must be a number from 0.5 to 1.",
    fix: () =>
      "Set a value in 0.5..1 (the settings applier uses accessibility.gameSpeed); use setScale() for other time scales.",
  }),
  systemFailed: errorTemplate<{ system: string; phase: string; tick: number; cause: unknown }>()({
    code: "TAE1107",
    title: "System failed",
    level: "error",
    what: (p) =>
      `${p.system} threw in phase "${p.phase}" at Tick ${p.tick}: ${causeMessage(p.cause)}`,
    why: () =>
      "An error escaped the System's run function (the original error is this error's cause).",
    fix: () =>
      'Fix the System. Under onSystemError "pause" it was disabled; re-enable it with game.setSystemEnabled(name, true).',
  }),
  undeclaredEventRead: errorTemplate<{ system: string; event: string }>()({
    code: "TAE1108",
    title: "Undeclared event read",
    level: "error",
    what: (p) => `${p.system} read "${p.event}" with ctx.events.read().`,
    why: () =>
      "A System reads only the events listed in its `reads`; that is how its cursor exists from the start.",
    fix: (p) => `Add it to \`reads\`: defineSystem({ reads: ["${p.event}"], ... }).`,
  }),
  eventBacklogOverflow: errorTemplate<{ event: string; max: number }>()({
    code: "TAE1109",
    title: "Event backlog overflow",
    level: "warn",
    what: (p) => `More than ${p.max} unread "${p.event}" events; the oldest were dropped.`,
    why: () =>
      "A declared reader is not reading (for example a disabled System), or events arrive faster than they are read.",
    fix: () =>
      "Make sure every System that lists the event in `reads` runs, or raise maxEventBacklog. Per-Entity, per-Tick signals belong in Component fields.",
  }),
  calledInsidePhase: errorTemplate<{ method: string; phase: string }>()({
    code: "TAE1110",
    title: "Called inside a phase",
    level: "error",
    what: (p) => `${p.method} was called while phase "${p.phase}" runs.`,
    why: () => "It would re-enter the scheduler from inside a System.",
    fix: () =>
      "Call it from setup code, tests or automation between Frames. Inside Systems, make structural changes instead (they apply at the phase-end flush).",
  }),
  simulationDisposed: errorTemplate<{ method: string }>()({
    code: "TAE1111",
    title: "Simulation disposed",
    level: "error",
    what: (p) => `${p.method} was called after dispose().`,
    why: () => "dispose() ran the Plugin disposers and released the World.",
    fix: () => "Create a new Simulation (or Game) instead of reusing a disposed one.",
  }),
  invalidSimulationOptions: errorTemplate<{ site: string }>()({
    code: "TAE1112",
    title: "Invalid simulation options",
    level: "error",
    what: (p) => `${p.site} got options out of range.`,
    why: () =>
      "tickRate must be finite and > 0, maxCatchUpTicks an integer in 1..60, maxEventBacklog a positive integer, seed a finite number, and perspective one of full3d, topDown, sideScroller.",
    fix: () => "Fix each problem listed below, or omit the option to use its default.",
  }),
  unknownSystem: errorTemplate<{ name: string; candidates: readonly string[] }>()({
    code: "TAE1113",
    title: "Unknown System",
    level: "error",
    what: (p) => `"${p.name}" in setSystemEnabled().`,
    why: (p) => `No System has this full name.${hint(p.candidates)}`,
    fix: () => 'Use the full name "<plugin>.<key>" exactly as game.printSystems() prints it.',
  }),
  invalidPerspective: errorTemplate<
    { value: string; site: string; candidates: readonly string[] }
  >()({
    code: "TAE1114",
    title: "Invalid Perspective",
    level: "error",
    what: (p) => `${p.site} got the Perspective "${p.value}".`,
    why: (p) =>
      `A Perspective is one of "full3d", "topDown" or "sideScroller".${hint(p.candidates)}`,
    fix: () => 'Use "full3d", "topDown" or "sideScroller".',
  }),
  hotReplaceOutsideDev: errorTemplate<{ method: string }>()({
    code: "TAE1115",
    title: "Hot replace outside dev builds",
    level: "error",
    what: (p) => `${p.method} was called in a production build.`,
    why: () =>
      "Replacing Systems and Component schemas in place is a dev-build tool (behavior hot reload, M08 §18); production builds never change code at run time.",
    fix: () =>
      "Call it only in dev builds (the Vite dev server); reload the page to pick up new code elsewhere.",
  }),
  duplicateName: errorTemplate<
    { kind: string; name: string; firstPlugin: string; secondPlugin: string }
  >()({
    code: "TAE1201",
    title: "Duplicate name",
    level: "error",
    what: (p) =>
      `${p.kind} "${p.name}" is registered by Plugin "${p.firstPlugin}" and by Plugin "${p.secondPlugin}".`,
    why: () =>
      "Plugins, Components, Resources, events, Systems and labels each form one namespace per Game, and a label may not equal a System's short name.",
    fix: () =>
      "Rename one of them, or share one Plugin object (registering the same object twice is ignored).",
  }),
  unknownResource: errorTemplate<{ name: string; candidates: readonly string[] }>()({
    code: "TAE1202",
    title: "Unknown Resource",
    level: "error",
    what: (p) => `world.resource("${p.name}").`,
    why: (p) => `No Resource named "${p.name}" is registered in this Game.${hint(p.candidates)}`,
    fix: (p) =>
      `Register its definition in a Plugin's \`resources\` (definePlugin({ name, resources: [${
        pascal(p.name)
      }] })), or fix the name.`,
  }),
  registryFrozen: errorTemplate<{ kind: string; name: string }>()({
    code: "TAE1203",
    title: "Registry frozen",
    level: "error",
    what: (p) => `Registering ${p.kind} "${p.name}" after createSimulation() returned.`,
    why: () =>
      "The registry freezes when the Game is created, so the schedule, queries and Resources stay valid.",
    fix: () =>
      "Add it to a Plugin and pass the Plugin to createGame({ plugins }) (or createSimulation).",
  }),
  unknownEvent: errorTemplate<UnknownName>()({
    code: "TAE1204",
    title: "Unknown event",
    level: "error",
    what: (p) => `"${p.name}" in ${p.site}.`,
    why: (p) => `No event named "${p.name}" is registered in this Game.${hint(p.candidates)}`,
    fix: (p) =>
      `Register its definition in a Plugin's \`events\` (definePlugin({ name, events: [${
        pascal(p.name)
      }] })), or fix the name.`,
  }),
  unknownWorkQueue: errorTemplate<{ name: string; candidates: readonly string[] }>()({
    code: "TAE1205",
    title: "Unknown Work Queue",
    level: "error",
    what: (p) => `settle({ queues }) names the Work Queue "${p.name}".`,
    why: (p) =>
      `No Work Queue with this name is registered in this Game's Work Queue Registry.${
        hint(p.candidates)
      }`,
    fix: () =>
      "Use a name from game.work.list(), or register the queue (game.work.register) before settling.",
  }),
  invalidSeedPart: errorTemplate<{ part: unknown }>()({
    code: "TAE1301",
    title: "Invalid Seed part",
    level: "error",
    what: (p) => `deriveSeed() got the number ${String(p.part)}.`,
    why: () =>
      "Number parts must be safe integers (Number.isSafeInteger) so TS and C# encode them identically.",
    fix: () =>
      "Convert the value to an integer (Math.floor, a grid coordinate), or pass it as a string.",
  }),
  invalidSeedString: errorTemplate<{ part: string }>()({
    code: "TAE1302",
    title: "Invalid Seed string",
    level: "error",
    what: () => "deriveSeed() got a string with a lone surrogate.",
    why: () =>
      "String parts are hashed as UTF-8, and a lone UTF-16 surrogate has no UTF-8 encoding.",
    fix: () => "Pass well-formed text; String.prototype.toWellFormed() replaces lone surrogates.",
  }),
  invalidRandomArguments: errorTemplate<{ method: string; reason: string }>()({
    code: "TAE1303",
    title: "Invalid random arguments",
    level: "error",
    what: (p) => `SeededRandom.${p.method}(): ${p.reason}.`,
    why: () =>
      "int() needs int32 bounds with min <= max, pick() a non-empty list, and weightedIndex() non-negative weights with at least one positive.",
    fix: () => "Check the arguments before calling.",
  }),
  debugDrawOverflow: errorTemplate<{ kind: string; lifetime: string; capacity: number }>()({
    code: "TAE1304",
    title: "Debug draw overflow",
    level: "warn",
    what: (p) =>
      `More than ${p.capacity} debug ${p.kind} with ${p.lifetime} lifetime; the extra shapes were dropped.`,
    why: () => "Debug drawing records into fixed, preallocated buffers so it never allocates.",
    fix: () =>
      "Draw fewer shapes (filter by distance or Entity), or draw only while investigating.",
  }),
} as const;

/** Typed factories for every core error: `throw coreErrors.unknownComponent({ name, site, candidates })`. */
export const coreErrors = defineErrors(coreErrorTemplates);

function causeMessage(cause: unknown): string {
  if (cause instanceof Error) return cause.message;
  return String(cause);
}
