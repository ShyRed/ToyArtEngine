/**
 * Snapshot of the `characterController` values a character slot was built from (M02 contract §4.7,
 * §5.3): the capsule (structural: a change rebuilds it) and the KCC knobs (applied in place).
 * Compared every Tick in `physics.sync` without allocation.
 *
 * @module
 */

import type { ComponentTypes } from "@toyart/core";

type ControllerData = ComponentTypes["characterController"];

/** The characterController fields physics builds from: capsule (structural) and KCC knobs. */
export class ControllerSnapshot {
  height = 0;
  radius = 0;
  layer = "";
  slopeLimitDeg = 0;
  stepHeight = 0;
  snapDistance = 0;
  pushMass = 0;

  capture(controller: Readonly<ControllerData>): void {
    this.height = controller.height;
    this.radius = controller.radius;
    this.layer = controller.layer;
    this.captureKnobs(controller);
  }

  captureKnobs(controller: Readonly<ControllerData>): void {
    this.slopeLimitDeg = controller.slopeLimitDeg;
    this.stepHeight = controller.stepHeight;
    this.snapDistance = controller.snapDistance;
    this.pushMass = controller.pushMass;
  }

  /** Height, radius or layer changed: rebuild the capsule. */
  structureDiffers(controller: Readonly<ControllerData>): boolean {
    return controller.height !== this.height || controller.radius !== this.radius ||
      controller.layer !== this.layer;
  }

  /** A KCC knob changed: reconfigure the controllers in place. */
  knobsDiffer(controller: Readonly<ControllerData>): boolean {
    return controller.slopeLimitDeg !== this.slopeLimitDeg ||
      controller.stepHeight !== this.stepHeight || controller.snapDistance !== this.snapDistance ||
      controller.pushMass !== this.pushMass;
  }
}
