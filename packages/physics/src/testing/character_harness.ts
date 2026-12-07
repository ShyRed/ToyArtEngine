/**
 * Test harness for the Character Controller state machine (M02 contract §5.5, §15): one character
 * stepped with {@link stepCharacter} directly against a {@link FakeScene} through
 * `fake_character.ts`, without a Simulation, so the feel rules are tested in isolation (timing
 * windows, jump numbers, dash, stun, carry momentum). Not exported from mod.ts; tests only.
 *
 * Moving boxes follow the Rapier timing: during a Tick's move a driven box still sits at its
 * previous target (pose 0) and reaches this Tick's target (pose 1) after the move.
 *
 * @module
 */

import {
  createData,
  type DeepPartial,
  type EntityId,
  type EventData,
  type Quat,
  type TickTime,
  type Vec3,
} from "@toyart/core";
import { DEFAULT_PHYSICS_ASSISTS, type PhysicsAssists } from "../assists.ts";
import type { CharacterJumped, CharacterLanded } from "../character_events.ts";
import { CharacterController } from "../components/character_controller.ts";
import { CharacterIntent } from "../components/character_intent.ts";
import { CharacterState } from "../components/character_state.ts";
import { stepCharacter } from "../controllers/feel_step.ts";
import {
  type CharacterControllerData,
  type CharacterIntentData,
  CharacterRuntime,
  type CharacterStateData,
  type CharacterStepEnv,
} from "../controllers/step_context.ts";
import type { FakeBox, FakeScene } from "./fake_backend.ts";
import {
  moveFakeCharacter,
  setFakeCharacterPosition,
  syncFakeCharacter,
} from "./fake_character.ts";

/** One recorded character event. */
export type PhysicsTestCharacterEvent =
  | { readonly name: "characterLanded"; readonly payload: EventData<typeof CharacterLanded> }
  | { readonly name: "characterJumped"; readonly payload: EventData<typeof CharacterJumped> };

/** Options of {@link PhysicsTestCharacter}. */
export interface PhysicsTestCharacterOptions {
  readonly controller?: DeepPartial<CharacterControllerData>;
  /** Origin-relative capsule center. Default: standing on the ground plane at x = z = 0. */
  readonly position?: Readonly<Vec3>;
  readonly tickRate?: number;
  readonly sideScroller?: boolean;
  /** Height of the fake's ground plane. Default 0; -Infinity for none. */
  readonly groundY?: number;
  /** Window scales (Jump Assist, M18 §13.6). Default: none. */
  readonly assists?: Readonly<PhysicsAssists>;
}

/** A box spec for {@link PhysicsTestCharacter.addBox}. */
export interface PhysicsTestBoxOptions {
  readonly oneWay?: boolean;
  readonly sensor?: boolean;
  /** A driven body (moving platform): carries riders when moved with movePlatform. */
  readonly driven?: boolean;
}

/** A moving box's pose this Tick (translation only; the fake has no rotated boxes). */
interface PlatformMotion {
  readonly box: FakeBox;
  readonly delta: Vec3;
}

/** One character stepped directly against a fake scene. */
export class PhysicsTestCharacter {
  readonly entity = 1 as unknown as EntityId;
  readonly scene: FakeScene;
  readonly controller: CharacterControllerData;
  readonly intent: CharacterIntentData;
  readonly state: CharacterStateData;
  readonly position: Vec3;
  readonly events: PhysicsTestCharacterEvent[] = [];
  readonly runtime: CharacterRuntime;
  readonly fixedDelta: number;
  /** The next Tick to run (stamp presses with it before step()). */
  tick = 0;
  private readonly env: CharacterStepEnv;
  private readonly time: { delta: number; fixedDelta: number; tick: number; elapsed: number };
  private readonly motions = new Map<EntityId, PlatformMotion>();
  private nextBoxEntity = 100;
  private readonly next: Vec3 = { x: 0, y: 0, z: 0 };

  constructor(options: PhysicsTestCharacterOptions = {}) {
    this.controller = createData(CharacterController.fields, options.controller);
    this.intent = createData(CharacterIntent.fields);
    this.state = createData(CharacterState.fields);
    this.scene = { groundY: options.groundY ?? 0, boxes: [], boxCount: 0 };
    const start = options.position ?? { x: 0, y: this.controller.height / 2, z: 0 };
    this.position = { x: start.x, y: start.y, z: start.z };
    syncFakeCharacter(this.scene, this.entity, this.controller, this.position);
    this.runtime = new CharacterRuntime(this.entity);
    this.fixedDelta = 1 / (options.tickRate ?? 60);
    this.time = { delta: this.fixedDelta, fixedDelta: this.fixedDelta, tick: 0, elapsed: 0 };
    const scene = this.scene;
    const motions = this.motions;
    const events = this.events;
    this.env = {
      time: this.time as TickTime,
      dt: this.fixedDelta,
      sideScroller: options.sideScroller ?? false,
      assists: options.assists ?? DEFAULT_PHYSICS_ASSISTS,
      events: {
        emit(name: "characterLanded" | "characterJumped", payload: unknown) {
          events.push({ name, payload } as PhysicsTestCharacterEvent);
        },
      },
      isOneWay: (entity) => scene.boxes.some((box) => box.entity === entity && box.oneWay),
      mover: {
        moveCharacter: (request, out) => moveFakeCharacter(scene, request, out),
        readDrivenPoses(entity, c0: Vec3, q0: Quat, c1: Vec3, q1: Quat) {
          const box = scene.boxes.find((candidate) => candidate.entity === entity);
          if (box === undefined || !box.driven) return false;
          const delta = motions.get(entity)?.delta ?? { x: 0, y: 0, z: 0 };
          c0.x = (box.min.x + box.max.x) / 2;
          c0.y = (box.min.y + box.max.y) / 2;
          c0.z = (box.min.z + box.max.z) / 2;
          c1.x = c0.x + delta.x;
          c1.y = c0.y + delta.y;
          c1.z = c0.z + delta.z;
          q0.x = q1.x = 0;
          q0.y = q1.y = 0;
          q0.z = q1.z = 0;
          q0.w = q1.w = 1;
          return true;
        },
      },
    };
  }

  /** Adds an axis-aligned box (origin-relative min/max corners) and returns its Entity id. */
  addBox(min: Readonly<Vec3>, max: Readonly<Vec3>, options: PhysicsTestBoxOptions = {}): EntityId {
    const entity = this.nextBoxEntity++ as unknown as EntityId;
    this.scene.boxes.push({
      entity,
      min: { x: min.x, y: min.y, z: min.z },
      max: { x: max.x, y: max.y, z: max.z },
      oneWay: options.oneWay ?? false,
      sensor: options.sensor ?? false,
      driven: options.driven ?? false,
    });
    this.scene.boxCount = this.scene.boxes.length;
    return entity;
  }

  /** Moves a driven box by `delta` per Tick from now on (zero stops it). */
  movePlatform(entity: EntityId, delta: Readonly<Vec3>): void {
    const box = this.scene.boxes.find((candidate) => candidate.entity === entity);
    if (box === undefined) throw new Error(`no box ${entity}`);
    this.motions.set(entity, { box, delta: { x: delta.x, y: delta.y, z: delta.z } });
  }

  /** Feet height (capsule bottom). */
  get feetY(): number {
    return this.position.y - this.controller.height / 2;
  }

  /** Stamps a jump press in the next Tick and holds jump (release with intent.jump = false). */
  pressJump(hold = true): void {
    this.intent.jumpPressedTick = this.tick;
    this.intent.jump = hold;
  }

  /** Stamps a dash press in the next Tick. */
  pressDash(): void {
    this.intent.dashPressedTick = this.tick;
  }

  /** Runs `count` Ticks. */
  step(count = 1): void {
    for (let i = 0; i < count; i++) this.stepOnce();
  }

  /** Runs Ticks until `done()` is true after one (at most `limit`); returns the Ticks run. */
  stepUntil(done: () => boolean, limit = 600): number {
    for (let i = 1; i <= limit; i++) {
      this.stepOnce();
      if (done()) return i;
    }
    throw new Error(`condition not reached within ${limit} Ticks`);
  }

  /** Kinds of every characterJumped so far. */
  jumpKinds(): string[] {
    return this.events.flatMap((event) =>
      event.name === "characterJumped" ? [event.payload.kind] : []
    );
  }

  private stepOnce(): void {
    this.time.tick = this.tick;
    this.time.elapsed = this.tick * this.fixedDelta;
    stepCharacter(
      {
        entity: this.entity,
        controller: this.controller,
        intent: this.intent,
        state: this.state,
        position: this.position,
        worldY: this.position.y,
        nextPosition: this.next,
      },
      this.runtime,
      this.env,
    );
    this.position.x = this.next.x;
    this.position.y = this.next.y;
    this.position.z = this.next.z;
    setFakeCharacterPosition(this.scene, this.entity, this.position);
    for (const motion of this.motions.values()) {
      const { box, delta } = motion;
      box.min.x += delta.x;
      box.min.y += delta.y;
      box.min.z += delta.z;
      box.max.x += delta.x;
      box.max.y += delta.y;
      box.max.z += delta.z;
    }
    this.tick += 1;
  }
}
