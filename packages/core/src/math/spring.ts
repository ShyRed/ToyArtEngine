/**
 * Damped springs (CORE-09). `SpringParams` is shared with `@toyart/style` (camera follow, animation
 * feel springs).
 *
 * @module
 */

/** A damped spring: force = -stiffness * offset - damping * velocity, acceleration = force / mass. */
export interface SpringParams {
  stiffness: number;
  damping: number;
  mass: number;
}

/** Semi-implicit Euler step of a 1D spring, in place. */
export function springStep(
  state: { value: number; velocity: number },
  target: number,
  params: Readonly<SpringParams>,
  dt: number,
): void {
  const force = -params.stiffness * (state.value - target) - params.damping * state.velocity;
  state.velocity += (force / params.mass) * dt;
  state.value += state.velocity * dt;
}
