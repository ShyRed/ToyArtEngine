/**
 * The analytic particle vertex stage (REN-15, M03 contract §9.3): evaluates each particle's
 * position, scale and spin in closed form from `toyart_tickTime` and its spawn record, so motion is
 * frame-rate independent, identical on WebGPU and the WebGL2 fallback (plain vertex math on
 * instanced attributes; no compute, no storage buffers) and deterministic for captures (U6).
 *
 * The formulas are those of `particles/particle_motion.ts` (the CPU reference, tested against a
 * numeric integration); the attribute layout is `particle_ring.ts`'s. Per vertex:
 *
 * ```text
 * age      = tickTime − birth;  alive = step(0, age) · step(age, life)
 * center   = start + (orbit ? orbitOffset(age) : displacement(velocity, accelY, drag, age))
 * scale    = size(age) · easeOutBack(saturate(age / 0.08)) · (1 − smoothstep(0.75 life, life, age)) · alive
 * position = center + rotate(positionGeometry · scale, spinAxis(seed), spin · age + 2π · seed)
 * normal   = rotate(normalGeometry, the same axis and angle)    (view space, per vertex → varying)
 * ```
 *
 * A dead slot (age outside `[0, life]`) has scale 0, so all its vertices collapse onto one point and
 * it draws nothing: the ring is drawn up to its high-water mark without compaction.
 *
 * The toy `particleSolid` / `particlePaper` / `particleEmissive` graphs (`backend/materials/`) call the stage through
 * the `ParticleVertexStage` seam and assign `positionNode`, and `normalNode` (the spun normal, so
 * lit and shadowed faces swap as a particle tumbles). The particle meshes are positioned at
 * the negated Floating Origin with identity instance matrices, so `positionNode` (object space)
 * holds World Positions. The per-particle color reaches the diffuse color through the mesh's
 * `instanceColor` (three multiplies it in); emissive graphs read {@link ParticleStageOutputs.color}
 * and {@link ParticleStageOutputs.twinkle}.
 *
 * @module
 */

import {
  PARTICLE_DRAG_EPSILON,
  PARTICLE_FADE_START,
  PARTICLE_POP_IN_S,
} from "../../particles/particle_motion.ts";
import type { ThreeModule } from "../three_types.ts";
import type { Node, ParticleVertexStage } from "../seams.ts";
import { PARTICLE_ATTRIBUTES } from "./particle_ring.ts";
import { withExtras } from "./three_extras.ts";

/** The overshoot constant of easeOutBack (the same as `particle_motion.ts`). */
const BACK_OVERSHOOT = 1.70158;
/** Orbit radii below this mean "not orbiting". */
const ORBIT_EPSILON = 1e-6;
/** Twinkle frequency of emissive dust motes, in Hz (§9.3 table). */
const TWINKLE_HZ = 1.5;

/** What the stage returns: the seam's two nodes plus the extras the particle graphs may use. */
export interface ParticleStageOutputs {
  /** Object-space (= world, origin-shifted) vertex position; assign to `material.positionNode`. */
  readonly positionNode: Node;
  /** View-space normal spun with the particle (back faces negated); assign to `material.normalNode`. */
  readonly normalNode: Node;
  /** 1 while the particle lives, else 0. */
  readonly alive: Node;
  /** Seconds since birth. */
  readonly age: Node;
  /** The particle's 0..1 seed. */
  readonly seed: Node;
  /** The particle's linear color (the same values as the mesh's `instanceColor`). */
  readonly color: Node;
  /** Emissive multiplier: `1 − a + a · sin(2π · 1.5 · age + 2π · seed)` (dustMotes a = 0.4, else 1). */
  readonly twinkle: Node;
}

/** The stage, typed with its extra outputs; assignable to the seam's `ParticleVertexStage`. */
export type ParticleVertexStageWithExtras = (
  params: { readonly tickTime: Node },
) => ParticleStageOutputs;

/** Creates the particle vertex stage for one three.js module. */
export function createParticleVertexStage(three: ThreeModule): ParticleVertexStageWithExtras {
  const T = withExtras(three).TSL;
  const stage = ({ tickTime }: { readonly tickTime: Node }): ParticleStageOutputs => {
    const start = T.attribute(PARTICLE_ATTRIBUTES.start.name, "vec4");
    const velocity = T.attribute(PARTICLE_ATTRIBUTES.velocity.name, "vec4");
    const motion = T.attribute(PARTICLE_ATTRIBUTES.motion.name, "vec4");
    const shape = T.attribute(PARTICLE_ATTRIBUTES.shape.name, "vec4");
    const color = T.attribute(PARTICLE_ATTRIBUTES.color.name, "vec3");
    const glow = T.attribute(PARTICLE_ATTRIBUTES.glow.name, "float");

    const age = tickTime.sub(start.w);
    const life = velocity.w;
    const seed = shape.w;
    const alive = T.step(0, age).mul(T.step(age, life));

    // Translation: drag (closed form) or ballistic below the drag epsilon.
    const accel = T.vec3(0, motion.x, 0);
    const drag = motion.y;
    const k = T.max(drag, PARTICLE_DRAG_EPSILON);
    const decay = T.float(1).sub(T.exp(k.mul(age).mul(-1))).div(k);
    const dragged = velocity.xyz.mul(decay).add(accel.mul(age.div(k).sub(decay.div(k))));
    const ballistic = velocity.xyz.mul(age).add(accel.mul(age.mul(age).mul(0.5)));
    const displacement = T.mix(ballistic, dragged, T.step(PARTICLE_DRAG_EPSILON, drag));

    // Orbit (hitStars): a horizontal circle around the spawn point.
    const orbitRadius = motion.z;
    const angle = motion.w.mul(age).add(seed.mul(2 * Math.PI));
    const orbit = T.vec3(T.cos(angle).mul(orbitRadius), 0, T.sin(angle).mul(orbitRadius));
    const center = start.xyz.add(T.mix(displacement, orbit, T.step(ORBIT_EPSILON, orbitRadius)));

    // Scale: size over life, pop-in with overshoot, shrink over the last quarter, 0 when dead.
    const size = T.mix(shape.x, shape.y, age.div(life).saturate());
    const popIn = easeOutBack(age.div(PARTICLE_POP_IN_S).saturate());
    const fadeOut = T.float(1).sub(T.smoothstep(life.mul(PARTICLE_FADE_START), life, age));
    const scale = size.mul(popIn).mul(fadeOut).mul(alive);

    // Spin about a per-particle axis (Rodrigues' rotation).
    const axis = T.vec3(T.sin(seed.mul(12.9898)).mul(0.5), 1, T.cos(seed.mul(78.233)).mul(0.5))
      .normalize();
    const spinAngle = shape.z.mul(age).add(seed.mul(2 * Math.PI));
    const cosine = T.cos(spinAngle);
    const sine = T.sin(spinAngle);
    const rotate = (vector: Node): Node =>
      vector.mul(cosine)
        .add(T.cross(axis, vector).mul(sine))
        .add(axis.mul(T.dot(axis, vector)).mul(T.float(1).sub(cosine)));
    const rotated = rotate(T.positionGeometry.mul(scale));
    // The particle meshes have no rotation (identity instances, a translated mesh), so the spun
    // object-space normal is the world normal; computed per vertex and interpolated.
    const spunNormal = T.varying(
      T.transformNormalToView(rotate(T.normalGeometry)),
      "v_toyartParticleNormal",
    );
    const normalNode = T.negateOnBackSide(spunNormal.normalize());

    const twinkle = T.float(1).sub(glow).add(
      glow.mul(T.sin(age.mul(2 * Math.PI * TWINKLE_HZ).add(seed.mul(2 * Math.PI)))),
    );
    return {
      positionNode: center.add(rotated),
      normalNode,
      alive,
      age,
      seed,
      color,
      twinkle,
    };
  };

  /** Penner's easeOutBack in TSL: 1 + (c + 1)·t³ + c·t² with t = x − 1. */
  const easeOutBack = (x: Node): Node => {
    const t = x.sub(1);
    return T.float(1).add(t.mul(t).mul(t).mul(BACK_OVERSHOOT + 1)).add(
      t.mul(t).mul(BACK_OVERSHOOT),
    );
  };

  return stage satisfies ParticleVertexStage;
}
