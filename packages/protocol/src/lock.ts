/**
 * The protocol lock (M09 contract §3.3, NET-21; M10 §4.2; M12 §3): the shipped layout of every
 * message, struct, enum, Game Action, event, Entity message and Critical Data payload type at
 * `protocolVersion`. The engine's lives in `protocol/protocol.lock.json`, a Game's in its
 * `protocol/protocol.lock.json`. At the same version
 * only appending is allowed; anything else fails with TAE8201. A higher version rewrites the lock; a
 * lower one fails. Data tables and server-visible Components are not wire items and are not locked.
 *
 * @module
 */

import { canonicalType, type ProtocolModel, type ResolvedField } from "./model.ts";
import { codegenErrors } from "./protocol_errors.ts";

/** One field: name and canonical type (limits are not part of the type). */
export interface LockField {
  readonly name: string;
  readonly type: string;
}

/** One locked Game event or Entity message. */
export interface LockPayloadItem {
  readonly tag: number;
  readonly name: string;
  readonly fields: readonly LockField[];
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
  /** Absent in locks written before M10 (read as empty). */
  readonly gameActions?: readonly {
    readonly tag: number;
    readonly name: string;
    readonly request: readonly LockField[];
    readonly result: readonly LockField[];
  }[];
  readonly gameEvents?: readonly LockPayloadItem[];
  readonly entityMessages?: readonly LockPayloadItem[];
  /** Critical Data payload types (M12); absent in locks written before M12 (read as empty). */
  readonly criticalData?: readonly LockPayloadItem[];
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
    gameActions: model.actions.map((a) => ({
      tag: a.tag,
      name: a.name,
      request: fields(a.request.fields),
      result: fields(a.result.fields),
    })),
    gameEvents: model.events.map((e) => ({
      tag: e.tag,
      name: e.name,
      fields: fields(e.payload.fields),
    })),
    entityMessages: model.entityMessages.map((m) => ({
      tag: m.tag,
      name: m.name,
      fields: fields(m.payload.fields),
    })),
    ...(model.criticalData.length > 0
      ? {
        criticalData: model.criticalData.map((c) => ({
          tag: c.tag,
          name: c.name,
          fields: fields(c.payload.fields),
        })),
      }
      : {}),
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
  for (const old of previous.gameActions ?? []) {
    const current = (next.gameActions ?? []).find((a) => a.name === old.name);
    if (current === undefined) {
      changes.push(`Game Action ${old.name} was removed or renamed`);
      continue;
    }
    if (current.tag !== old.tag) {
      changes.push(`Game Action ${old.name} changed its tag from ${old.tag} to ${current.tag}`);
    }
    changes.push(...fieldChanges(`Game Action ${old.name} request`, old.request, current.request));
    changes.push(...fieldChanges(`Game Action ${old.name} result`, old.result, current.result));
  }
  changes.push(...payloadChanges("Game event", previous.gameEvents, next.gameEvents));
  changes.push(...payloadChanges("Entity message", previous.entityMessages, next.entityMessages));
  changes.push(...payloadChanges("Critical Data", previous.criticalData, next.criticalData));
  return changes;
}

function payloadChanges(
  what: string,
  previous: readonly LockPayloadItem[] | undefined,
  next: readonly LockPayloadItem[] | undefined,
): string[] {
  const changes: string[] = [];
  for (const old of previous ?? []) {
    const current = (next ?? []).find((item) => item.name === old.name);
    if (current === undefined) {
      changes.push(`${what} ${old.name} was removed or renamed`);
      continue;
    }
    if (current.tag !== old.tag) {
      changes.push(`${what} ${old.name} changed its tag from ${old.tag} to ${current.tag}`);
    }
    changes.push(...fieldChanges(`${what} ${old.name}`, old.fields, current.fields));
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
