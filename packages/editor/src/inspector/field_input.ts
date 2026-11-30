/**
 * Inspector input handling (M08 §10.1): Euler degrees for `quat` fields, parsing of typed text,
 * and validation of a new value against the Component schema before a command runs (invalid input
 * stays in the field, marked, with the TAE code as a tooltip).
 *
 * @module
 */

import {
  type Quat,
  quat,
  type RegisteredComponent,
  validateData,
  type ValidationProblem,
} from "@toyart/core";
import { copy } from "../commands/entity_values.ts";
import { parseFieldPath, writeAtPath } from "../commands/field_path.ts";

const DEG = 180 / Math.PI;

/** XYZ Euler angles in degrees of a unit quaternion (the inverse of `quat.fromEulerDeg`). */
export function quatToEulerDeg(q: Readonly<Quat>): { x: number; y: number; z: number } {
  const m11 = 1 - 2 * (q.y * q.y + q.z * q.z);
  const m12 = 2 * (q.x * q.y - q.w * q.z);
  const m13 = 2 * (q.x * q.z + q.w * q.y);
  const m22 = 1 - 2 * (q.x * q.x + q.z * q.z);
  const m23 = 2 * (q.y * q.z - q.w * q.x);
  const m32 = 2 * (q.y * q.z + q.w * q.x);
  const m33 = 1 - 2 * (q.x * q.x + q.y * q.y);
  const y = Math.asin(Math.max(-1, Math.min(1, m13)));
  const round = (radians: number) => Number((radians * DEG).toFixed(6)) + 0;
  if (Math.abs(m13) < 0.9999999) {
    return { x: round(Math.atan2(-m23, m33)), y: round(y), z: round(Math.atan2(-m12, m11)) };
  }
  return { x: round(Math.atan2(m32, m22)), y: round(y), z: 0 };
}

/** The unit quaternion of XYZ Euler angles in degrees. */
export function eulerDegToQuat(euler: { x: number; y: number; z: number }): Quat {
  return quat.fromEulerDeg({ x: 0, y: 0, z: 0, w: 1 }, euler.x, euler.y, euler.z);
}

/** A number typed into a field ("1.5", " -2 "); null for anything else. */
export function parseNumberInput(text: string): number | null {
  const trimmed = text.trim();
  if (trimmed === "" || !/^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
}

/**
 * Problems of writing `value` at `path` of `data` (Component data), from the schema's validation.
 * Empty when valid. Messages carry the TAE code (TAE1003 for data problems).
 */
export function validateFieldInput(
  component: RegisteredComponent,
  data: unknown,
  path: string,
  value: unknown,
): readonly ValidationProblem[] {
  const steps = parseFieldPath(path);
  if (steps === null || steps.length === 0) {
    return [{ path, message: `TAE1003: "${path}" is not a field path of ${component.name}` }];
  }
  const candidate = copy(data) as Record<string, unknown>;
  if (!writeAtPath(candidate, steps, copy(value))) {
    return [{ path, message: `TAE1003: "${path}" has no parent value` }];
  }
  return validateData(component.fields, candidate, component.name).map((problem) => ({
    path: problem.path,
    message: problem.message.startsWith("TAE") ? problem.message : `TAE1003: ${problem.message}`,
  }));
}
