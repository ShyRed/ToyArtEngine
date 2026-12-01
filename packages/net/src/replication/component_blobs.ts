/**
 * Opaque Component blobs (M09 contract §10.4, ADR 0071): replicated Components besides `transform`
 * travel as MessagePack bytes the server never decodes.
 *
 * Send: `encodeComponentData(def, data, { purpose: "save", refOf })` → `encodeValue` → bytes, with
 * Entity references written as Stable IDs (or null). Receive: `decodeValue` →
 * `decodeComponentData` → references resolved through `stableIds` (unknown ones become null) →
 * written with `world.ensure` + `copyData`.
 *
 * @module
 */

import {
  type ComponentName,
  copyData,
  decodeComponentData,
  encodeComponentData,
  type EntityId,
  type Fields,
  type FieldsData,
  type RegisteredComponent,
  setFieldAtPath,
  type ValidationProblem,
  type World,
} from "@toyart/core";
import type { MessagePackWriter } from "../wire/msgpack_writer.ts";
import { decodeValue, encodeValue } from "../wire/value_codec.ts";
import { CLIENT_DECODE_LIMITS } from "../wire/wire_limits.ts";

/** Why a blob could not be encoded or decoded (a short reason for TAE8109 / logs). */
export type BlobProblem = string;

/**
 * Encodes one Component's data into `writer` (reset first) and returns the writer's view of the
 * bytes (valid until the next write), or the reason it cannot be replicated. `maxBytes` is
 * `Welcome.maxComponentBytes`.
 */
export function encodeComponentBlob(
  world: World,
  component: RegisteredComponent,
  data: unknown,
  writer: MessagePackWriter,
  maxBytes: number,
): Uint8Array | BlobProblem {
  const problems: ValidationProblem[] = [];
  const document = encodeComponentData(component, data, {
    purpose: "save",
    refOf: (entity: EntityId) => world.resource("stableIds").uidOf(entity) ?? null,
  }, problems);
  if (problems.length > 0) return describeProblems(problems);
  writer.reset();
  try {
    encodeValue(document, writer);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  const bytes = writer.view();
  if (bytes.byteLength > maxBytes) {
    return `${bytes.byteLength} bytes is more than maxComponentBytes (${maxBytes})`;
  }
  return bytes;
}

/**
 * Decodes a received blob into full Component data with Entity references resolved through
 * `stableIds` (unknown Stable IDs become null), or the reason it is unusable.
 */
export function decodeComponentBlob(
  world: World,
  component: RegisteredComponent,
  bytes: Uint8Array,
): Record<string, unknown> | BlobProblem {
  let value: unknown;
  try {
    value = decodeValue(bytes, CLIENT_DECODE_LIMITS);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  const refs: { readonly path: readonly (string | number)[]; readonly ref: string }[] = [];
  const problems: ValidationProblem[] = [];
  const data = decodeComponentData(component, value, {
    purpose: "save",
    onRef: (path, ref) => refs.push({ path: [...path], ref }),
  }, problems);
  if (problems.length > 0) return describeProblems(problems);
  if (refs.length > 0) {
    const stableIds = world.resource("stableIds");
    for (const { path, ref } of refs) setFieldAtPath(data, path, stableIds.get(ref) ?? null);
  }
  return data;
}

/** Writes decoded data onto `entity` (adding the Component when missing). */
export function writeComponentData(
  world: World,
  entity: EntityId,
  component: RegisteredComponent,
  data: Record<string, unknown>,
): void {
  const target = world.get(entity);
  if (target === undefined) return;
  const current = world.ensure(target, component.name as ComponentName);
  copyData(
    component.fields as Fields,
    data as FieldsData<Fields>,
    current as unknown as FieldsData<Fields>,
  );
}

/** True when the two byte arrays hold the same bytes. */
export function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) return false;
  for (let i = 0; i < a.byteLength; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function describeProblems(problems: readonly ValidationProblem[]): string {
  return problems.map((problem) =>
    problem.path === "" ? problem.message : `${problem.path}: ${problem.message}`
  ).join("; ");
}
