/**
 * The protocol lock `protocol/protocol.lock.json` (M09 contract §3.3, NET-21): the shipped layout
 * of every message, struct and enum at `protocolVersion`. At the same version only appending is
 * allowed; anything else fails with TAE8201. A higher version rewrites the lock; a lower one fails.
 *
 * @module
 */

import { canonicalType, type ProtocolModel, type ResolvedField } from "./model.ts";
import { codegenErrors } from "./codegen_errors.ts";

/** One field: name and canonical type (limits are not part of the type). */
export interface LockField {
  readonly name: string;
  readonly type: string;
}

/** The lock file. */
export interface ProtocolLock {
  readonly protocolVersion: number;
  readonly schemaHash: string;
  readonly messages: readonly {
    readonly id: number;
    readonly name: string;
    readonly direction: string;
    readonly fields: readonly LockField[];
  }[];
  readonly structs: readonly { readonly name: string; readonly fields: readonly LockField[] }[];
  readonly enums: readonly { readonly name: string; readonly values: readonly string[] }[];
}

/** The lock describing `model`. */
export function lockOf(model: ProtocolModel, hash: string): ProtocolLock {
  const fields = (list: readonly ResolvedField[]): LockField[] =>
    list.map((f) => ({ name: f.name, type: canonicalType(f.type) }));
  return {
    protocolVersion: model.version,
    schemaHash: hash,
    messages: model.messages.map((m) => ({
      id: m.id,
      name: m.name,
      direction: m.direction,
      fields: fields(m.fields),
    })),
    structs: model.structs.map((s) => ({ name: s.name, fields: fields(s.fields) })),
    enums: model.enums.map((e) => ({ name: e.name, values: [...e.values] })),
  };
}

/**
 * Lists the breaking changes from `previous` to `next` (empty when `next` only appends). Each
 * entry names the item and the change.
 */
export function breakingChanges(previous: ProtocolLock, next: ProtocolLock): string[] {
  const changes: string[] = [];
  for (const old of previous.messages) {
    const current = next.messages.find((m) => m.name === old.name);
    if (current === undefined) {
      changes.push(`message ${old.name} was removed or renamed`);
      continue;
    }
    if (current.id !== old.id) {
      changes.push(`message ${old.name} changed its id from ${old.id} to ${current.id}`);
    }
    if (current.direction !== old.direction) {
      changes.push(`message ${old.name} changed its direction to ${current.direction}`);
    }
    changes.push(...fieldChanges(`message ${old.name}`, old.fields, current.fields));
  }
  for (const old of previous.structs) {
    const current = next.structs.find((s) => s.name === old.name);
    if (current === undefined) {
      changes.push(`struct ${old.name} was removed or renamed`);
      continue;
    }
    changes.push(...fieldChanges(`struct ${old.name}`, old.fields, current.fields));
  }
  for (const old of previous.enums) {
    const current = next.enums.find((e) => e.name === old.name);
    if (current === undefined) {
      changes.push(`enum ${old.name} was removed or renamed`);
      continue;
    }
    old.values.forEach((value, index) => {
      if (current.values[index] !== value) {
        changes.push(
          `enum ${old.name}: value ${index} "${value}" was removed, renamed or reordered`,
        );
      }
    });
  }
  return changes;
}

function fieldChanges(
  owner: string,
  previous: readonly LockField[],
  next: readonly LockField[],
): string[] {
  const changes: string[] = [];
  previous.forEach((field, index) => {
    const current = next[index];
    if (current === undefined) {
      changes.push(`${owner}: field ${index} "${field.name}" was removed`);
    } else if (current.name !== field.name) {
      changes.push(
        `${owner}: field ${index} "${field.name}" was renamed or reordered (now "${current.name}")`,
      );
    } else if (current.type !== field.type) {
      changes.push(
        `${owner}: field "${field.name}" changed its type from ${field.type} to ${current.type}`,
      );
    }
  });
  return changes;
}

/**
 * Decides the lock to write: the next lock when `next` is compatible with `previous` (or the
 * version went up, or there is no previous lock). Throws TAE8201 on a breaking change at the same
 * version and on a lower version.
 */
export function resolveLock(previous: ProtocolLock | undefined, next: ProtocolLock): ProtocolLock {
  if (previous === undefined || next.protocolVersion > previous.protocolVersion) return next;
  if (next.protocolVersion < previous.protocolVersion) {
    throw codegenErrors.breakingProtocolChange({
      version: next.protocolVersion,
      changes: [
        `protocolVersion went down from ${previous.protocolVersion} to ${next.protocolVersion}`,
      ],
    });
  }
  const changes = breakingChanges(previous, next);
  if (changes.length > 0) {
    throw codegenErrors.breakingProtocolChange({ version: next.protocolVersion, changes });
  }
  return next;
}
