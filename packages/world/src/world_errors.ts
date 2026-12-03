/**
 * The world error catalog (M04 §15): TAE73xx Levels, TAE74xx Prefabs, TAE75xx Chunk Keys and Open
 * Worlds (M13 §18). The document codes TAE72xx live in `assetsErrors` (the document model is in `@toyart/assets`; see
 * the implementation note in M04 §15). Docs: docs/errors.md.
 *
 * TAE7309 and TAE7310 replace the engine codes TAE9007 and TAE9010 (retired in M04) with the same
 * level and text: LevelControl moved to this package, which may not import engine.
 *
 * @module
 */

import { defineErrors, errorTemplate, formatDidYouMean as hint } from "@toyart/core";

/** The catalog templates (code, title, level, text). Tests and docs read these. */
export const worldErrorTemplates = {
  levelEntityWithoutId: errorTemplate<{ level: string; count: number }>()({
    code: "TAE7301",
    title: "Level entity without id",
    level: "error",
    what: (p) =>
      `Level "${p.level}" has ${p.count} entr${p.count === 1 ? "y" : "ies"} without an "id".`,
    why: () =>
      "Every Level entry has a Stable ID, so references, saves and hot reload can find it.",
    fix: () =>
      'Add an "id" (one lower-case kebab segment) to each listed entry; the problems suggest ids from `name` values.',
  }),
  unknownLevel: errorTemplate<{ level: string; candidates: readonly string[] }>()({
    code: "TAE7302",
    title: "Unknown Level",
    level: "error",
    what: (p) => `No Level "${p.level}".${hint(p.candidates)}`,
    why: () =>
      "A Level is a code Level (createGame({ levels })), a Level document or a level.* Asset ID of the manifest.",
    fix: () => "Fix the name or Asset ID, or register the code Level in createGame({ levels }).",
  }),
  unknownLevelScript: errorTemplate<
    { name: string; candidates: readonly string[]; duplicate?: boolean }
  >()({
    code: "TAE7303",
    title: "Unknown Level Script",
    level: "error",
    what: (p) =>
      p.duplicate === true
        ? `Level Script "${p.name}" is registered twice.`
        : `Level Script "${p.name}" is not registered.${hint(p.candidates)}`,
    why: () => "A Level document's `script` names a Level Script registered once by name.",
    fix: () =>
      "Register it once in createGame({ levelScripts }) or the Project Definition, or fix the name.",
  }),
  levelStillLoading: errorTemplate<{ level: string }>()({
    code: "TAE7305",
    title: "Level still loading",
    level: "error",
    what: (p) =>
      `step() reached a Tick while Level "${p.level}" is still loading (Ticks are held).`,
    why: () =>
      "A Level switch by Asset ID holds Ticks until its Assets are loaded, so the switch Tick never depends on load time.",
    fix: () =>
      'Use `await game.stepAsync(n)`, or `await game.world.resource("level").ready` before stepping.',
  }),
  unknownSpawnPoint: errorTemplate<{ level: string; spawnPoint: string }>()({
    code: "TAE7306",
    title: "Unknown Spawn Point",
    level: "warn",
    what: (p) =>
      `Level "${p.level}" has no Spawn Point "${p.spawnPoint}"; Players keep their authored positions.`,
    why: () => "atSpawnPoint Entities are placed at the Spawn Point the request names.",
    fix: () => "Add a spawnPoint with that name to the Level, or request another one.",
  }),
  hotReloadFailed: errorTemplate<{ asset: string; count: number }>()({
    code: "TAE7307",
    title: "Hot reload failed",
    level: "warn",
    what: (p) =>
      `Edited "${p.asset}" does not load (${p.count} problem(s)); the running Level is unchanged.`,
    why: () => "Only documents that load are applied to the running Level.",
    fix: () => "Fix the listed problems and save again.",
  }),
  levelAssetsFailed: errorTemplate<{ level: string; count: number; failed: readonly string[] }>()({
    code: "TAE7308",
    title: "Level Assets failed",
    level: "warn",
    what: (p) =>
      `Level "${p.level}" loaded with ${p.count} failed Asset(s) (placeholders): ${
        p.failed.join(", ")
      }.`,
    why: () =>
      "Failed Assets and missing Prefabs do not fail the Level: placeholders stand in, and overrides and references to missing Prefab children are set aside.",
    fix: () => "Import or fix the listed Assets (see the earlier TAE70xx/TAE74xx logs).",
  }),
  levelRequestReplaced: errorTemplate<{ previous: string; next: string }>()({
    code: "TAE7309",
    title: "Level request replaced",
    level: "warn",
    what: (p) => `level.request("${p.next}") replaced the pending request for "${p.previous}".`,
    why: () => "Only one Level switch happens per Tick boundary.",
    fix: () => "Request once per switch; the last request wins.",
  }),
  levelRequestBeforeStart: errorTemplate<{ level: string }>()({
    code: "TAE7310",
    title: "Level request before the Simulation exists",
    level: "error",
    what: (p) => `level.request("${p.level}") ran before the Game's Simulation existed.`,
    why: () =>
      "Plugin setup runs inside createGame, before the Simulation and its Tick boundaries exist, so there is no Tick boundary to switch at yet.",
    fix: () =>
      "Pass the first Level as createGame({ level }), call game.loadLevel() after start(), or request the switch from a System.",
  }),
  unsavableRemoval: errorTemplate<{ path: string }>()({
    code: "TAE7311",
    title: "Level save cannot write a removal",
    level: "error",
    what: (p) => `Saving the Level cannot write that the record key at ${p.path} was removed.`,
    why: () =>
      "A Prefab instance saves only its differences from the Prefab, and a record in such a patch merges key by key: a key the Prefab has comes back on load unless the patch clears it with null, which only a record of optional values allows.",
    fix: () =>
      "Keep the key in the live record, make the record's values optional in the Component schema, or remove the key in the Prefab itself.",
  }),
  invalidLevelRecipe: errorTemplate<{ level: string; problems: readonly string[] }>()({
    code: "TAE7312",
    title: "Invalid Level Recipe setting",
    level: "error",
    what: (p) => `Level "${p.level}" has an invalid \`settings.recipe\`: ${p.problems.join("; ")}.`,
    why: () =>
      "`settings.recipe` names the Level Recipe: a Recipe name, a uint32 world seed and at most 256 overrides `<stepId>.<param>` of numbers, strings (at most 256 characters) or booleans (M12 §5.1).",
    fix: () =>
      "Fix every listed problem in the Level's settings (the Generation section of the Level settings writes a valid setting), or set `settings.recipe` to null.",
  }),
  unknownPrefab: errorTemplate<{ prefab: string; candidates: readonly string[] }>()({
    code: "TAE7401",
    title: "Unknown Prefab",
    level: "error",
    what: (p) => `No Prefab "${p.prefab}".${hint(p.candidates)}`,
    why: () => "Prefabs are prefab.* Assets of the manifest.",
    fix: () => "Fix the Asset ID, or add the Prefab file under the content folder.",
  }),
  prefabNotLoaded: errorTemplate<{ prefab: string }>()({
    code: "TAE7402",
    title: "Prefab not loaded",
    level: "error",
    what: (p) => `Prefab "${p.prefab}" is not loaded.`,
    why: () =>
      "spawnPrefab works synchronously on loaded Prefabs; Level dependencies preload automatically.",
    fix: (p) => `\`await game.assets.preload(["${p.prefab}"])\` before spawning it.`,
  }),
  prefabCycle: errorTemplate<{ chain: readonly string[] }>()({
    code: "TAE7403",
    title: "Prefab cycle",
    level: "error",
    what: (p) => `The Prefab chain loops: ${p.chain.join(" -> ")}.`,
    why: () => "A Prefab cannot reach itself through `base` or nested instances.",
    fix: () => "Remove one link of the loop.",
  }),
  prefabTooDeep: errorTemplate<{ chain: readonly string[] }>()({
    code: "TAE7404",
    title: "Prefab too deep",
    level: "error",
    what: (p) => `Prefab nesting is deeper than 8: ${p.chain.join(" -> ")}.`,
    why: () => "Nesting is limited to 8 Prefabs, which also bounds Stable ID length.",
    fix: () => "Flatten the nesting.",
  }),
  prefabRootInvalid: errorTemplate<{ prefab: string }>()({
    code: "TAE7405",
    title: "Invalid Prefab root",
    level: "error",
    what: (p) => `\`entities[0]\` of "${p.prefab}" is not a valid root.`,
    why: () => 'A Prefab\'s first entry is its root: "id": "root" and no `parent`.',
    fix: () => 'Make entities[0] the root ("id": "root", no parent).',
  }),
  prefabChildWithoutParent: errorTemplate<{ prefab: string; entry: string; base?: string }>()({
    code: "TAE7406",
    title: "Prefab child without parent",
    level: "error",
    what: (p) =>
      p.base === undefined
        ? `Prefab "${p.prefab}" entry "${p.entry}" does not reach the root through \`parent\`.`
        : `Variant patch entry "${p.entry}" of "${p.prefab}" matches no entity of base prefab "${p.base}".`,
    why: () =>
      "Every Prefab entity hangs below the root; a variant's patch entries name entities of its base.",
    fix: (p) =>
      p.base === undefined
        ? "Give the entry a `parent` chain to the root."
        : 'Add `"$add": true` to add a new entity.',
  }),
  overrideTargetUnknown: errorTemplate<
    { path: string; prefab: string; candidates: readonly string[] }
  >()({
    code: "TAE7407",
    title: "Override target unknown",
    level: "error",
    what: (p) => `Override "${p.path}" names no entity of "${p.prefab}".${hint(p.candidates)}`,
    why: () =>
      "`$overrides` keys are child paths of the instanced Prefab (after its `renamed` map).",
    fix: () => "Fix the path, or remove the override.",
  }),
  removalOutsideInstance: errorTemplate<{ path: string }>()({
    code: "TAE7408",
    title: "Removal outside an instance",
    level: "error",
    what: (p) => `A Component is set to null at ${p.path}, outside a Prefab instance or variant.`,
    why: () =>
      "null removes an inherited Component, so it is valid only where something is inherited.",
    fix: () => "Delete the key instead.",
  }),
  prefabExpansionTooLarge: errorTemplate<
    { prefab: string; limit: number; chain: readonly string[] }
  >()({
    code: "TAE7409",
    title: "Prefab expansion too large",
    level: "error",
    what: (p) =>
      `"${p.prefab}" expands to more than ${p.limit} Entities (${p.chain.join(" -> ")}).`,
    why: () =>
      "`maxExpandedEntities` bounds Prefab fan-out, so a small document cannot expand to millions of Entities.",
    fix: () => "Reduce the nesting fan-out, or raise the limit for trusted content.",
  }),
  chunkKeyOutOfRange: errorTemplate<{ value: string }>()({
    code: "TAE7501",
    title: "Chunk Key out of range",
    level: "error",
    what: (p) =>
      `${p.value} is outside the Chunk Key range (±2^25 Chunks, ±2.1e9 m) or not finite.`,
    why: () => "Chunk Keys pack into one safe integer, which bounds the playable range.",
    fix: () => "Keep positions within ±2.1e9 m and finite.",
  }),
  invalidChunkKeyText: errorTemplate<{ text: string }>()({
    code: "TAE7502",
    title: "Invalid Chunk Key text",
    level: "error",
    what: (p) => `"${p.text}" is not a Chunk Key.`,
    why: () => 'Chunk Keys are written "x,z" with two integers ("-3,12").',
    fix: () => 'Write "x,z" with integers.',
  }),
  invalidOpenWorldSetting: errorTemplate<{ level: string; problems: readonly string[] }>()({
    code: "TAE7503",
    title: "Invalid Open World setting",
    level: "error",
    what: (p) =>
      `Level "${p.level}" has an invalid \`settings.openWorld\`: ${p.problems.join("; ")}.`,
    why: () =>
      "`settings.openWorld` makes the Level an Open World: ring radii 0 ≤ simulate ≤ render ≤ lowDetail ≤ 16, integer Chunk bounds with min ≤ max around the home Chunk, a finite sea level, and a Level Recipe that generates every Chunk (M13 §4).",
    fix: () =>
      "Fix every listed problem in the Level's settings, add `settings.recipe`, or set `settings.openWorld` to null.",
  }),
  positionOutsideBounds: errorTemplate<{ entity: string; x: number; z: number }>()({
    code: "TAE7504",
    title: "Position outside the Game World bounds",
    level: "warn",
    what: (p) =>
      `${p.entity} at (${p.x.toFixed(1)}, ${
        p.z.toFixed(1)
      }) m was outside the Open World's bounds and was moved back inside.`,
    why: () =>
      "An Open World with `settings.openWorld.bounds` streams no Chunk outside them, so owned Entities are clamped into the bounds' soft border (0.5 m inside).",
    fix: () => "Keep teleports and spawns inside the bounds, or widen `settings.openWorld.bounds`.",
  }),
} as const;

/** Typed factories for every world error: `throw worldErrors.unknownPrefab({ prefab, candidates })`. */
export const worldErrors = defineErrors(worldErrorTemplates);
