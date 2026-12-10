/**
 * The particle system of one backend (REN-15, M03 contract §9.3; `ParticleSystemApi`, §17.2): the
 * body of `render.particles`, plus the felt tufts the same seam resizes on Quality switches.
 *
 * Each Frame (`update`):
 *
 * 1. Bursts: every `particleBurst` since the last Frame, in emission order. A burst is born at its
 *    own Tick (`tick · fixedDelta`), so with several Ticks per Frame (or `step(30)` before one Frame)
 *    each burst keeps its age; a burst whose life has already passed spawns nothing. Randomness:
 *    `deriveSeed(seed || tickSeed, preset)` with `tickSeed = deriveSeed(tick, "particleBurst", n)`
 *    for the n-th burst of that Tick.
 * 2. Emitters: for every Tick elapsed since the last Frame, each active `particleEmitter` adds
 *    `rate · fixedDelta` (× `vfx.countScale` × the Quality multiplier) to its accumulator and spawns
 *    the whole particles with that Tick's birth time; seeds come from the emitter seed (or the Entity
 *    id) and the Tick, so a capture after N Ticks is deterministic.
 * 3. Upload: new records go to the instanced attributes; meshes follow the Floating Origin.
 *
 * Writing over a particle that is still alive means the Quality capacity is exceeded: TAE2011, at
 * most once per 5 s of Tick time. Allocation-free per Frame once warm (U11).
 *
 * @module
 */

import {
  type EntityId,
  type EntityWith,
  type EventData,
  type EventReader,
  getLogger,
  type Unsubscribe,
  type Vec3,
  vec3,
  type World,
} from "@toyart/core";
import type { ParticleBurst } from "../../particles/particle_burst.ts";
import { PARTICLE_PRESETS, type ParticlePresetName } from "../../particles/particle_presets.ts";
import { ParticlePalette } from "../../particles/particle_palette.ts";
import { ParticleRandom } from "../../particles/particle_random.ts";
import { ParticleSeeds } from "../../particles/particle_seeds.ts";
import {
  burstCount,
  createSpawnOrigin,
  createSpawnRecord,
  type ParticleSpawnRecord,
  SPAWN_DRAWS,
  type SpawnOrigin,
  writeSpawnRecord,
} from "../../particles/particle_spawn.ts";
import { readVfxParams, type VfxParams } from "../../particles/vfx_params.ts";
import { QUALITY_LEVELS, qualitySettings } from "../../quality.ts";
import { renderErrors } from "../../render_errors.ts";
import type { ParticleSystemApi, ToyMaterialsApi } from "../seams.ts";
import type { SyncFrame } from "../render_sync_types.ts";
import type { Scene, ThreeModule } from "../three_types.ts";
import { TuftMeshes, type TuftMeshesOptions } from "../scatter/tuft_meshes.ts";
import { ParticleMeshes } from "./particle_meshes.ts";

/** Seconds of Tick time between two TAE2011 warnings. */
const CAPACITY_WARNING_INTERVAL_S = 5;
/** The longest preset life; older Ticks cannot spawn anything visible. */
const MAX_LIFE_S = Math.max(...Object.values(PARTICLE_PRESETS).map((preset) => preset.lifeS));

/** Quality settings the particle system follows. */
export interface ParticleQuality {
  /** Ring capacity per particle mesh. */
  readonly particleCapacity: number;
  /** Multiplies every burst and emitter count. */
  readonly particleMultiplier: number;
  /** Multiplies felt tuft density. */
  readonly scatterDensity: number;
}

/** One particle spawned by render code (`ParticleSystem.spawnOne`; M21 shaft motes). Reused. */
export interface ParticleSpawnRequest {
  preset: ParticlePresetName;
  /** World position, m. */
  x: number;
  y: number;
  z: number;
  /** Birth time, seconds of Tick time. */
  birthS: number;
  /** Seed of the particle's randomness. */
  seed: number;
  /** Multiplies the launch velocity (0 = still). */
  velocityScale: number;
}

/** One particleBurst event. */
type ParticleBurstData = EventData<typeof ParticleBurst>;

/** An Entity with a particle emitter. */
type EmitterEntity = EntityWith<"transform" | "particleEmitter">;

const log = getLogger("render");

/** Where the meshes stand: their records are already relative to the Floating Origin. */
const ZERO: Readonly<Vec3> = /* @__PURE__ */ Object.freeze({ x: 0, y: 0, z: 0 });

/** Particles and felt tufts of one backend (see the module doc). */
export class ParticleSystem implements ParticleSystemApi {
  readonly meshes: ParticleMeshes;
  readonly tufts: TuftMeshes;
  readonly #bursts: EventReader<"particleBurst">;
  readonly #emitters: readonly EmitterEntity[];
  /** Fractional particles carried per emitter (a mutable box: a double stored in a Map allocates). */
  readonly #accumulators = new Map<EntityId, { carried: number }>();
  readonly #unsubscribe: Unsubscribe;
  readonly #random = new ParticleRandom();
  readonly #seeds = new ParticleSeeds();
  readonly #record: ParticleSpawnRecord = createSpawnRecord();
  readonly #draws = new Float64Array(SPAWN_DRAWS);
  readonly #vfx: VfxParams = { gravityScale: 1, sizeScale: 1, countScale: 1 };
  readonly #palette = new ParticlePalette();
  readonly #color = new Float32Array(3);
  readonly #offset: Vec3 = vec3.create();
  /**
   * The Floating Origin the ring records are relative to (M13 §6.3): records hold render-space
   * positions, shifted by (old − new) on a Recenter, so float32 keeps millimetres far from the
   * World origin.
   */
  readonly #recordOrigin: Vec3 = vec3.create();
  /** Start point, birth and heading of the particles #spawn writes next (reused). */
  readonly #origin: SpawnOrigin = createSpawnOrigin();
  #multiplier: number;
  #lastTick = -1;
  #lastWarningAt = -Infinity;
  // Frame numbers live in fields rather than parameters: V8 boxes a double passed to a call it
  // does not inline, which would allocate on this hot path (U11).
  /** Tick time of this Frame: (tick + alpha) · fixedDelta. */
  #now = 0;
  /** Seconds per Tick (1 / tickRate, fixed for the Game's life). */
  readonly #fixedDelta: number;
  /**
   * Since M21 (§16): render time minus Tick time, set by the Frame work before `update`. 0 unless
   * the render clock is frozen; then births shift by it, so particles spawned from their seeds
   * show the same age at the frozen render time as they would at Tick time.
   */
  renderTimeOffsetS = 0;
  /**
   * Since M21 (§6.3): render code that spawns particles of its own (the shaft motes), run inside
   * `update` after the emitters and before the upload. Null: none.
   */
  extraEmitter: ((world: World, frame: SyncFrame) => void) | null = null;
  /** Multiplies spawned velocities (`spawnOne`; 1 otherwise). */
  #velocityScale = 1;

  constructor(
    three: ThreeModule,
    world: World,
    scene: Scene,
    materials: ToyMaterialsApi,
    quality: ParticleQuality,
    /** Felt tuft options (the swaying tuft material of the toy graphs). */
    tuftOptions?: TuftMeshesOptions,
  ) {
    this.meshes = new ParticleMeshes(three, scene, materials, quality.particleCapacity);
    this.tufts = new TuftMeshes(
      three,
      world,
      scene,
      materials,
      quality.scatterDensity,
      tuftOptions,
    );
    this.#multiplier = quality.particleMultiplier;
    this.#fixedDelta = world.resource("time").fixedDelta;
    this.#bursts = world.events.reader("particleBurst");
    const emitters = world.query({ with: ["transform", "particleEmitter"] });
    this.#emitters = emitters.entities;
    this.#unsubscribe = emitters.onEntityRemoved((entity) => this.#accumulators.delete(entity.id));
  }

  /** Quality switch only: resize the ring buffers (live records are dropped). */
  setCapacity(capacity: number, multiplier: number): void {
    this.meshes.setCapacity(capacity);
    this.#multiplier = multiplier;
  }

  /** Quality switch only: set every feltTufts instance count for this density multiplier. */
  setScatterDensity(scatterDensity: number): void {
    this.tufts.setScatterDensity(scatterDensity);
  }

  /** render.particles: read particleBurst events, step emitters per elapsed Tick, write records. */
  update(world: World, frame: SyncFrame): void {
    this.#now = (frame.tick + frame.alpha) * this.#fixedDelta + this.renderTimeOffsetS;
    readVfxParams(world.resource("style").vector, this.#vfx);
    this.#followOrigin(frame.origin);
    this.#spawnBursts(world);
    this.#stepEmitters(world, frame.tick);
    this.extraEmitter?.(world, frame);
    this.meshes.upload(ZERO);
    this.tufts.sync(frame);
  }

  /** Removes every particle mesh and tuft patch and stops reading events. */
  dispose(): void {
    this.#bursts.dispose();
    this.#unsubscribe();
    this.meshes.dispose();
    this.tufts.dispose();
  }

  /** A Recenter shifts every live record by (old origin − new origin) (M13 §6.3, REN-07). */
  #followOrigin(origin: Readonly<Vec3>): void {
    const from = this.#recordOrigin;
    if (from.x === origin.x && from.y === origin.y && from.z === origin.z) return;
    this.meshes.shiftOrigin(from.x - origin.x, from.y - origin.y, from.z - origin.z);
    from.x = origin.x;
    from.y = origin.y;
    from.z = origin.z;
  }

  #spawnBursts(world: World): void {
    const bursts = this.#bursts.read();
    let tick = Number.NaN;
    let indexInTick = 0;
    for (let index = 0; index < bursts.length; index++) {
      const burst: ParticleBurstData = bursts[index];
      indexInTick = burst.tick === tick ? indexInTick + 1 : 0;
      tick = burst.tick;
      const preset = PARTICLE_PRESETS[burst.preset];
      const origin = this.#origin;
      origin.birth = burst.tick * this.#fixedDelta + this.renderTimeOffsetS;
      if (this.#now - origin.birth > preset.lifeS) continue; // read after its life: nothing to show
      origin.x = burst.position.x - this.#recordOrigin.x;
      origin.y = burst.position.y - this.#recordOrigin.y;
      origin.z = burst.position.z - this.#recordOrigin.z;
      origin.headingRad = 0;
      // deriveSeed(seed || deriveSeed(tick, "particleBurst", n), preset), without allocating.
      const seeds = this.#seeds;
      if (burst.seed !== 0) seeds.set(burst.seed);
      else seeds.burstTick(burst.tick, indexInTick);
      this.#random.reseedFrom(seeds.deriveString(burst.preset).value);
      const count = burstCount(
        preset,
        burst.count,
        this.#vfx.countScale,
        this.#multiplier,
        this.#random,
      );
      this.#spawn(world, burst.preset, count);
    }
  }

  #stepEmitters(world: World, tick: number): void {
    const fixedDelta = this.#fixedDelta;
    const first = this.#lastTick < 0
      ? tick
      : Math.max(this.#lastTick, tick - Math.ceil(MAX_LIFE_S / fixedDelta) - 1);
    this.#lastTick = tick;
    if (first >= tick) return;
    const emitters = this.#emitters;
    const scale = this.#vfx.countScale * this.#multiplier;
    for (let index = 0; index < emitters.length; index++) {
      const entity = emitters[index];
      const emitter = entity.particleEmitter;
      if (!emitter.active || emitter.rate <= 0) continue;
      const { position, rotation } = entity.transform;
      const origin = this.#origin;
      vec3.applyQuat(this.#offset, emitter.offset, rotation);
      origin.x = position.x + this.#offset.x - this.#recordOrigin.x;
      origin.y = position.y + this.#offset.y - this.#recordOrigin.y;
      origin.z = position.z + this.#offset.z - this.#recordOrigin.z;
      // quat.yawOf, inlined: a double returned from a call that is not inlined is boxed.
      origin.headingRad = Math.atan2(
        2 * (rotation.x * rotation.z + rotation.w * rotation.y),
        1 - 2 * (rotation.x * rotation.x + rotation.y * rotation.y),
      );
      let accumulator = this.#accumulators.get(entity.id);
      if (accumulator === undefined) {
        accumulator = { carried: 0 };
      }
      for (let t = first; t < tick; t++) {
        accumulator.carried += emitter.rate * fixedDelta * scale;
        const whole = Math.floor(accumulator.carried);
        if (whole === 0) continue;
        accumulator.carried -= whole;
        // deriveSeed(deriveSeed(emitter seed || Entity id, tick), preset), without allocating.
        const seeds = this.#seeds.set(emitter.seed !== 0 ? emitter.seed : entity.id);
        this.#random.reseedFrom(seeds.deriveInteger(t).deriveString(emitter.preset).value);
        origin.birth = t * fixedDelta + this.renderTimeOffsetS;
        this.#spawn(world, emitter.preset, whole);
      }
      this.#accumulators.set(entity.id, accumulator);
    }
  }

  /**
   * Since M21 (§6.3): spawns one particle of `request.preset` at a world point (shaft motes),
   * born at `request.birthS` of Tick time, its randomness from `request.seed`, its velocity times
   * `request.velocityScale` (0 under reduced motion: the mote stays where it is born, visible).
   * Call from {@link extraEmitter} (inside `update`, before the upload). Allocation-free.
   */
  spawnOne(world: World, request: Readonly<ParticleSpawnRequest>): void {
    const preset = PARTICLE_PRESETS[request.preset];
    const origin = this.#origin;
    origin.birth = request.birthS + this.renderTimeOffsetS;
    if (this.#now - origin.birth > preset.lifeS) return;
    origin.x = request.x - this.#recordOrigin.x;
    origin.y = request.y - this.#recordOrigin.y;
    origin.z = request.z - this.#recordOrigin.z;
    origin.headingRad = 0;
    this.#random.reseedFrom(this.#seeds.set(request.seed).deriveString(request.preset).value);
    this.#velocityScale = request.velocityScale;
    this.#spawn(world, request.preset, 1);
    this.#velocityScale = 1;
  }

  #spawn(world: World, preset: ParticlePresetName, count: number): void {
    const now = this.#now;
    const ring = this.meshes.meshForPreset(preset).ring;
    const style = world.resource("style");
    const record = this.#record;
    const color = this.#color;
    let overwrote = false;
    ring.now = now;
    for (let index = 0; index < count; index++) {
      this.#random.fill(this.#draws, SPAWN_DRAWS);
      writeSpawnRecord(record, preset, this.#draws, index, count, this.#origin, this.#vfx);
      if (this.#velocityScale !== 1) {
        record.vx *= this.#velocityScale;
        record.vy *= this.#velocityScale;
        record.vz *= this.#velocityScale;
      }
      this.#palette.colorOf(style, preset, index, color);
      overwrote = ring.write(record, color) || overwrote;
    }
    if (overwrote && now - this.#lastWarningAt >= CAPACITY_WARNING_INTERVAL_S) {
      this.#lastWarningAt = now;
      log.warn(
        renderErrors.particleCapacityExceeded({
          capacity: ring.capacity,
          quality: qualityOfCapacity(ring.capacity),
        }),
      );
    }
  }
}

/** The Quality Preset whose particle capacity this is (for TAE2011), else "custom". */
function qualityOfCapacity(capacity: number): string {
  return QUALITY_LEVELS.find((level) => qualitySettings(level).particleCapacity === capacity) ??
    "custom";
}
