/**
 * Snapshot of the `joint` values a joint was built from (M02 contract §4.7, §6.3): its structure
 * (kind, other, anchors, axis: a change rebuilds the joint) and its limits, motor and contacts
 * (applied in place). Compared every Tick in `physics.sync` without allocation.
 *
 * @module
 */

import type { ComponentTypes } from "@toyart/core";

type JointData = ComponentTypes["joint"];

/** A joint's structure (kind, other, anchors, axis) and its in-place limits and motor. */
export class JointSnapshot {
  present = false;
  kind = "";
  other: number | null = null;
  /** anchor xyz, otherAnchor xyz, axis xyz. */
  readonly geometry = new Float64Array(9);
  limitsEnabled = false;
  limitsMin = 0;
  limitsMax = 0;
  motorMode = "";
  motorTarget = 0;
  motorVelocity = 0;
  motorStiffness = 0;
  motorDamping = 0;
  motorMaxForce = 0;
  contactsEnabled = false;

  capture(joint: Readonly<JointData>): void {
    this.present = true;
    this.kind = joint.kind;
    this.other = joint.other;
    const g = this.geometry;
    g[0] = joint.anchor.x;
    g[1] = joint.anchor.y;
    g[2] = joint.anchor.z;
    g[3] = joint.otherAnchor.x;
    g[4] = joint.otherAnchor.y;
    g[5] = joint.otherAnchor.z;
    g[6] = joint.axis.x;
    g[7] = joint.axis.y;
    g[8] = joint.axis.z;
    this.captureSettings(joint);
  }

  captureSettings(joint: Readonly<JointData>): void {
    this.limitsEnabled = joint.limits.enabled;
    this.limitsMin = joint.limits.min;
    this.limitsMax = joint.limits.max;
    this.motorMode = joint.motor.mode;
    this.motorTarget = joint.motor.target;
    this.motorVelocity = joint.motor.velocity;
    this.motorStiffness = joint.motor.stiffness;
    this.motorDamping = joint.motor.damping;
    this.motorMaxForce = joint.motor.maxForce;
    this.contactsEnabled = joint.contactsEnabled;
  }

  structureDiffers(joint: Readonly<JointData>): boolean {
    if (!this.present) return true;
    const g = this.geometry;
    return joint.kind !== this.kind || joint.other !== this.other ||
      joint.anchor.x !== g[0] || joint.anchor.y !== g[1] || joint.anchor.z !== g[2] ||
      joint.otherAnchor.x !== g[3] || joint.otherAnchor.y !== g[4] ||
      joint.otherAnchor.z !== g[5] || joint.axis.x !== g[6] || joint.axis.y !== g[7] ||
      joint.axis.z !== g[8];
  }

  settingsDiffer(joint: Readonly<JointData>): boolean {
    const m = joint.motor;
    return joint.limits.enabled !== this.limitsEnabled || joint.limits.min !== this.limitsMin ||
      joint.limits.max !== this.limitsMax || m.mode !== this.motorMode ||
      m.target !== this.motorTarget || m.velocity !== this.motorVelocity ||
      m.stiffness !== this.motorStiffness || m.damping !== this.motorDamping ||
      m.maxForce !== this.motorMaxForce || joint.contactsEnabled !== this.contactsEnabled;
  }
}
