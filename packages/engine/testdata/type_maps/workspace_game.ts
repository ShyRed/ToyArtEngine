/**
 * Declaration-merging fixture for `type_maps_test.ts` (§3.1, §14.2 of the M01 contract; §10.7 of
 * the M02 contract: a Collision Layer, a `characterIntent` write and a typed `triggerEntered` read).
 *
 * A tiny Game that augments `@toyart/engine` exactly like Game code does and touches every typed
 * string API. `deno task check` type-checks it in place (workspace resolution); `type_maps_test.ts`
 * copies it outside the repo and checks it again through a Client Sync style import map, and checks
 * that a copy without the augmentation fails with TS2353 at the marked `spawn` line.
 *
 * Names carry a `fixture` prefix: every file of a `deno check` run shares one program, so this
 * augmentation is visible to the sandbox and the packages too, and must not collide with theirs.
 *
 * This file is only type-checked, never run.
 *
 * @module
 */

import {
  type ComponentData,
  createGame,
  defineBehavior,
  defineComponent,
  defineEvent,
  defineLevel,
  definePlugin,
  defineResource,
  defineSystem,
  type Entity,
  type EntityId,
  type EntityWith,
  type EventData,
  field,
  type ResourceData,
  type SpawnData,
  tween,
  type World,
} from "@toyart/engine";

/** A Game Component with one field of most kinds. */
export const FixtureMover = defineComponent("fixtureMover", {
  doc: "Moves the Entity (type-map fixture).",
  fields: {
    speed: field.number({ default: 4, min: 0, unit: "m/s" }),
    gait: field.enum(["walk", "run"]),
    target: field.entity(),
    cooldownEnd: field.tick(),
    tags: field.list(field.string({ maxLength: 8 }), { maxLength: 4 }),
    offset: field.object({ height: field.number() }),
    boost: field.optional(field.number()),
  },
});

/** A tag Component, attachable by name as a Behavior. */
export const FixtureTag = defineComponent("fixtureTag", {
  doc: "Marks an Entity (type-map fixture).",
  fields: {},
});

/** A Game event. */
export const FixtureBumped = defineEvent("fixtureBumped", {
  doc: "Something was bumped (type-map fixture).",
  fields: { other: field.entity(), speed: field.number() },
});

/** A Game Resource. */
export const FixtureBoard = defineResource("fixtureBoard", {
  doc: "Counts things (type-map fixture).",
  create: () => ({ count: 0 }),
});

// BEGIN augmentation (type_maps_test.ts removes this block for the broken copy)
declare module "@toyart/engine" {
  interface ComponentTypes {
    fixtureMover: ComponentData<typeof FixtureMover>;
    fixtureTag: ComponentData<typeof FixtureTag>;
  }
  interface ResourceTypes {
    fixtureBoard: ResourceData<typeof FixtureBoard>;
  }
  interface EventTypes {
    fixtureBumped: EventData<typeof FixtureBumped>;
  }
  interface InputActions {
    fixtureDash: true;
  }
  interface InputAxes {
    fixtureThrottle: "1d";
  }
  interface CollisionLayers {
    fixtureHazard: true;
  }
}
// END augmentation

/** A Tick System with a declared query, Resources and input reads. */
const fixtureMove = defineSystem({
  queries: { movers: { with: ["transform", "fixtureMover"], without: ["hidden"] } },
  run(world, { queries, dt, time }) {
    const input = world.resource("input");
    const direction = input.axis("move");
    const throttle: number = input.axis("fixtureThrottle");
    for (const mover of queries.movers) {
      mover.transform.position.x += direction.x * mover.fixtureMover.speed * dt * throttle;
      const gait: "walk" | "run" = mover.fixtureMover.gait;
      const target: EntityId | null = mover.fixtureMover.target;
      const boost: number | undefined = mover.fixtureMover.boost;
      void [gait, target, boost];
    }
    const tick: number = time.tick;
    // @ts-expect-error Tick-phase time has no alpha
    void time.alpha;
    if (input.pressed("fixtureDash")) world.resource("fixtureBoard").count += tick;
  },
});

/** A System reading a declared event and starting tweens. */
const fixtureBumpReader = defineSystem({
  phase: "postTick",
  reads: ["fixtureBumped"],
  before: ["animation.tweens"],
  run(world, { events }) {
    for (const bumped of events.read("fixtureBumped")) {
      const other = bumped.other === null ? undefined : world.get(bumped.other);
      if (other) tween(world, other, "transform.position.y", { to: 1, duration: 0.2 });
    }
    // @ts-expect-error undeclared event read
    events.read("tweenFinished");
  },
});

/** A System reading a physics event and writing Character Intent (M02). */
const fixtureTriggerReader = defineSystem({
  phase: "postTick",
  reads: ["triggerEntered"],
  run(world, { events, time }) {
    for (const entered of events.read("triggerEntered")) {
      const trigger: EntityId | null = entered.trigger;
      const other = entered.other === null ? undefined : world.get(entered.other);
      if (trigger === null || other?.characterIntent === undefined) continue;
      other.characterIntent.jumpPressedTick = time.tick;
      other.characterIntent.move.x = 1;
    }
    const hit = world.resource("physics").raycast({ x: 0, y: 5, z: 0 }, { x: 0, y: -1, z: 0 }, 10, {
      layers: ["world", "fixtureHazard"],
    });
    void hit?.entity;
  },
});

/** A frame-phase System: time has alpha here. */
const fixtureFrame = defineSystem({
  phase: "preRender",
  run(_world, { time, debug }) {
    const alpha: number = time.alpha;
    debug.text({ x: 0, y: alpha, z: 0 }, "fixture");
  },
});

/** The fixture Plugin: every registration kind. */
export const fixturePlugin = definePlugin({
  name: "fixture",
  doc: "Type-map fixture.",
  components: [FixtureMover],
  resources: [FixtureBoard],
  events: [FixtureBumped],
  behaviors: [defineBehavior({ component: FixtureTag })],
  systems: {
    move: fixtureMove,
    bumpReader: fixtureBumpReader,
    triggerReader: fixtureTriggerReader,
    frame: fixtureFrame,
    bare: (world) => {
      world.resource("fixtureBoard").count += 1;
    },
  },
  setup(world, { log }) {
    const movers = world.query({ with: ["fixtureMover"] });
    return movers.onEntityAdded((entity) =>
      log.debug("added", { speed: entity.fixtureMover.speed })
    );
  },
});

/** Level data is SpawnData: partial at any depth. */
const fixtureEntities: readonly SpawnData[] = [
  { transform: { position: { y: 1 } }, fixtureMover: { speed: 2 }, mesh: { shape: "sphere" } },
  { name: { value: "camera" }, camera: { zoom: 1.5 } },
  {
    transform: {},
    collider: { shape: { kind: "sphere", radius: 1 }, sensor: true, layer: "fixtureHazard" },
  },
  { transform: {}, characterController: { movement: { mode: "topDown" } }, playerInput: {} },
];

/** The fixture Level. */
export const fixtureLevel = defineLevel({
  name: "fixture",
  entities: fixtureEntities,
  setup(world, { random }) {
    const tagged = world.spawn({
      fixtureTag: {},
      transform: { position: { x: random.range(-1, 1) } },
    });
    tween(world, tagged, "transform.scale.y", { by: 0.1, duration: 1, repeat: -1, yoyo: true });
  },
});

/** The line the broken copy must reject with TS2353 (it depends on nothing but the World type). */
export function spawnMover(world: World): EntityWith<"fixtureMover"> {
  return world.spawn({ fixtureMover: { speed: 3 } }); // type-maps-test: spawn line
}

/** Exercises the Game handle and the typed World API. */
export async function exerciseFixture(): Promise<void> {
  const game = createGame({
    headless: true,
    plugins: [fixturePlugin],
    level: fixtureLevel,
    physics: { layers: ["fixtureHazard"], cameraBlockingLayers: ["world", "fixtureHazard"] },
    input: {
      actions: { fixtureDash: ["ShiftLeft", "Gamepad.East"] },
      axes: {
        fixtureThrottle: {
          dimension: "1d",
          bindings: [{ composite: "1d", negative: "KeyQ", positive: "KeyE" }],
        },
      },
    },
  });
  await game.start();
  await game.loadAutomation();

  const mover = spawnMover(game.world);
  const speed: number = mover.fixtureMover.speed;
  const placed = game.world.spawn({ transform: { position: { x: 1 } }, mesh: { color: "coral" } });
  const x: number = placed.transform.position.x;
  game.world.add(mover, "fixtureTag");
  if (game.world.has(mover, "transform")) mover.transform.position.y = x;
  const tags: string[] = game.world.ensure(mover, "fixtureMover").tags;
  const id: EntityId = mover.id;
  const found: Entity | undefined = game.world.get(id);
  game.events.emit("fixtureBumped", { other: id, speed });
  game.input.press("fixtureDash", { ticks: 1 });
  game.input.setAxis("fixtureThrottle", 0.5, { ticks: 60 });
  game.input.setAxis("move", { x: 1, y: 0 });
  game.step(60);
  const count: number = game.world.resource("fixtureBoard").count;
  const ids: number[] = game.automation!.find({ with: ["fixtureMover"] });
  void [tags, found, count, ids];

  // @ts-expect-error headless Games have no renderer
  void game.renderer;
  // @ts-expect-error unknown Component name
  game.world.spawn({ fixtureMovr: { speed: 1 } });
  // @ts-expect-error Component keys are readonly on Entities
  mover.fixtureMover = { ...mover.fixtureMover };
  // @ts-expect-error a raw number is not an EntityId
  game.world.get(5);
  // @ts-expect-error unknown Resource
  game.world.resource("fixtureBord");
  // @ts-expect-error quaternions are never tweened component-wise
  tween(game.world, mover, "transform.rotation.x", { to: 1, duration: 1 });
  // @ts-expect-error wrong Axis value shape
  game.input.setAxis("move", 1);
  const down = { x: 0, y: -1, z: 0 };
  // @ts-expect-error unknown Collision Layer
  game.physics.raycast(down, down, 1, { layers: ["fixtureHazrd"] });

  globalThis.window?.__toyart?.step(1);
}
