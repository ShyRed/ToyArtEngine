/**
 * Serialization flags of every built-in Component (M04 §4.4, D7, WLD-15): the registry of a Game
 * with every engine Plugin matches the table (visual, authored, persist, runtime fields), every
 * engine Component is in the table, and in authored Components a field's doc starts with "State:"
 * or "Runtime:" exactly when the field is runtime (`runtime: true`, or a `tick` field, which is
 * runtime by default).
 *
 * Components with `authored: false` never appear in authored documents, so the doc rule does not
 * apply to their fields.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { FieldDef, Fields, RegisteredComponent } from "@toyart/core";
import { createGame } from "@toyart/engine";

/** One table row: flags and the runtime field paths besides the `tick` fields. */
interface FlagRow {
  readonly visual: boolean;
  readonly authored: boolean;
  readonly persist: boolean;
  /** Paths of fields marked `runtime: true` ("list[].elapsed"); tick fields are added by the walk. */
  readonly runtime: readonly string[];
}

const plain = (visual: boolean, runtime: readonly string[] = []): FlagRow => ({
  visual,
  authored: true,
  persist: true,
  runtime,
});

/** The §4.4 table. */
const TABLE: Readonly<Record<string, FlagRow>> = {
  transform: plain(false),
  parent: plain(false),
  name: plain(false),
  hidden: plain(false),
  uid: { visual: false, authored: false, persist: true, runtime: [] },
  mesh: plain(false),
  camera: plain(false, ["trauma", "zoomPunch"]),
  light: plain(false),
  readability: plain(true),
  paperCutout: plain(true),
  parallaxLayer: plain(true),
  particleEmitter: plain(true),
  feltTufts: plain(true),
  model: plain(true),
  rigidBody: plain(false),
  collider: plain(false),
  joint: plain(false),
  characterController: plain(false),
  platformPath: plain(false, ["progress", "direction"]),
  characterIntent: { visual: false, authored: false, persist: true, runtime: [] },
  characterState: { visual: false, authored: false, persist: true, runtime: [] },
  playerInput: plain(false),
  cameraZone: plain(false, ["occupants"]),
  styleOverride: plain(true),
  styleZone: plain(true),
  styleAnchor: plain(true),
  tweens: plain(false, ["list[].elapsed", "list[].started", "nextId"]),
  squash: plain(true, ["kind", "intensity", "lastY", "airStretch", "airVelocity"]),
  idleMotion: plain(true, ["spinDeg"]),
  cutoutMotion: plain(true, ["action"]),
  jiggle: plain(true, ["value", "velocity", "lastVelocityY", "lastY"]),
  lean: plain(true, ["angleDeg", "velocityDeg", "lastPosition", "lastVelocity"]),
  followThrough: plain(true, [
    "angleDeg",
    "velocityDeg",
    "lastParentPosition",
    "lastParentVelocity",
  ]),
  toyLocomotion: plain(true, ["phase", "lastPosition"]),
  feelPose: { visual: true, authored: false, persist: false, runtime: [] },
  animator: plain(true),
  animatorPose: { visual: true, authored: false, persist: false, runtime: [] },
  spawnPoint: plain(false),
  atSpawnPoint: plain(false),
  levelPortal: plain(false),
  persistence: plain(false),
  prefabInstance: { visual: false, authored: false, persist: true, runtime: [] },
  // M10 §5.1, §12.3 (the netSchema Plugin of @toyart/net).
  networked: plain(false),
  editPlaced: { visual: false, authored: false, persist: false, runtime: [] },
  // M11 §6.4, §9.5 (the procgen Plugin): Recipes and painted Kit Pieces, stored in the Level.
  recipe: plain(false),
  kitGrid: plain(false),
  // M12 §12.3: runtime only, rebuilt per Critical Data revision.
  criticalInput: { visual: false, authored: false, persist: false, runtime: [] },
  // M13 §10.1 (render): a stylized water surface; §8.2 (engine): runtime only, per streamed Chunk.
  water: plain(true),
  streamedChunk: { visual: false, authored: false, persist: false, runtime: [] },
  // M14 §7.1, §10, §11, §12 (the audio Plugin): authored and persisted; voices are derived state.
  audioSource: plain(false),
  audioListener: plain(false),
  reverbZone: plain(false),
  ambienceZone: plain(false),
  impactSound: plain(false),
  // M15 §10, §11.2 (the audio Plugin): authored, persisted, not visual.
  musicZone: plain(false),
  // M20 §8.1 (render): the Group Camera; authored, persisted, not visual (keep-in-frame reads it).
  groupCamera: plain(false),
  groupCameraTarget: plain(false),
  // M16 §16.1 (render): decals are visual and never saved.
  decal: { visual: true, authored: true, persist: false, runtime: [] },
  // M18 §12.6 (engine): authored and persisted; Target Assist reads it.
  assistTarget: plain(false),
  // M21 §6.3, §8.2, §12.1 (render), §15.2 (engine) and §15.4 (animation): visual, authored.
  grassField: plain(true),
  grassBender: plain(true),
  shaftCard: plain(true),
  contactShadow: plain(true),
  toyFigure: plain(true),
  toyFigureFace: plain(true, ["holdS"]),
};

/** Every field of a schema with its path ("a.b", "list[].x", "rec{}.y", variant cases by name). */
function* walkFields(fields: Fields, prefix = ""): Generator<[string, FieldDef]> {
  for (const [key, def] of Object.entries(fields)) yield* walkField(def, prefix + key);
}

function* walkField(def: FieldDef, path: string): Generator<[string, FieldDef]> {
  yield [path, def];
  switch (def.kind) {
    case "object":
      yield* walkFields(def.fields, `${path}.`);
      break;
    case "list":
      yield* walkField(def.item, `${path}[]`);
      break;
    case "record":
      yield* walkField(def.value, `${path}{}`);
      break;
    case "optional":
      // The inner definition carries the flags; callers skip the wrapper itself.
      yield* walkField(def.field, path);
      break;
    case "variant":
      for (const [name, caseFields] of Object.entries(def.cases)) {
        yield* walkFields(caseFields, `${path}.${name}.`);
      }
      break;
    default:
      break;
  }
}

/** True when a field is runtime state: `runtime: true`, or a `tick` field not marked `runtime: false`. */
function isRuntime(def: FieldDef): boolean {
  return def.runtime === true || (def.kind === "tick" && def.runtime !== false);
}

/** Runtime field paths that are not tick fields (the table lists those). */
function runtimePaths(component: RegisteredComponent): string[] {
  const paths: string[] = [];
  for (const [path, def] of walkFields(component.fields)) {
    if (def.kind === "optional") continue;
    if (isRuntime(def) && def.kind !== "tick") paths.push(path);
  }
  return paths.sort();
}

/** The registry of a headless Game with every engine Plugin. */
function engineComponents(): readonly RegisteredComponent[] {
  const game = createGame({ headless: true });
  try {
    return game.registry.components();
  } finally {
    game.stop();
  }
}

Deno.test("every engine Component has the §4.4 flags and runtime fields", () => {
  const components = engineComponents();
  const problems: string[] = [];
  for (const component of components) {
    const row = TABLE[component.name];
    if (row === undefined) {
      problems.push(`${component.name}: missing from the §4.4 table`);
      continue;
    }
    const actual = {
      visual: component.visual,
      authored: component.authored,
      persist: component.persist,
    };
    const expected = { visual: row.visual, authored: row.authored, persist: row.persist };
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      problems.push(`${component.name}: ${JSON.stringify(actual)} != ${JSON.stringify(expected)}`);
    }
    if (row.authored) {
      const runtime = runtimePaths(component);
      const want = [...row.runtime].sort();
      if (JSON.stringify(runtime) !== JSON.stringify(want)) {
        problems.push(`${component.name}: runtime ${runtime.join(", ")} != ${want.join(", ")}`);
      }
    }
  }
  assertEquals(problems, []);
  const registered = new Set<string>(components.map((component) => component.name));
  const unregistered = Object.keys(TABLE).filter((name) => !registered.has(name));
  assertEquals(unregistered, [], "every table row is an engine Component");
});

Deno.test('a field doc starts with "State:" or "Runtime:" exactly when the field is runtime', () => {
  const problems: string[] = [];
  for (const component of engineComponents()) {
    if (!component.authored) continue;
    for (const [path, def] of walkFields(component.fields)) {
      if (def.kind === "optional") continue;
      const stateDoc = /^(State|Runtime):/.test(def.doc ?? "");
      if (stateDoc !== isRuntime(def)) {
        problems.push(
          `${component.name}.${path}: runtime ${isRuntime(def)}, doc ${
            JSON.stringify(def.doc ?? "")
          }`,
        );
      }
    }
  }
  assertEquals(problems, []);
});

Deno.test("no built-in Component changes version in M04", () => {
  // criticalInput is version 2 since M13 (§8.3: detail), playerInput since M20 (§9.1: slot).
  const changed = engineComponents().filter((component) => component.version !== 1)
    .map((component) => component.name);
  assertEquals(changed.sort(), ["criticalInput", "playerInput"]);
  assert(TABLE.uid !== undefined);
});
