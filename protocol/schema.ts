/**
 * Wire protocol schema: the single source of truth for every network message.
 *
 * Edit this file, then run `deno task codegen` to regenerate:
 * - `packages/net/src/generated/protocol.g.ts` (TypeScript types + MessagePack helpers)
 * - `server/src/ToyArtEngine.Protocol/Generated/Protocol.g.cs` (MessagePack-CSharp classes)
 *
 * Rules:
 * - Message ids are stable: never reuse or renumber an id once shipped.
 * - Fields are encoded as a MessagePack array in declaration order (`[Key(0)]`, `[Key(1)]`, ...).
 *   Only append new fields at the end; never reorder or remove fields of a shipped message.
 * - Field names are camelCase here; C# properties get PascalCase automatically.
 *
 * @module
 */

/** Scalar field types supported by the DSL, with their TS and C# mappings. */
export type FieldType =
  /** TS `boolean`, C# `bool`. */
  | "bool"
  /** TS `number`, C# `int`. */
  | "int32"
  /** TS `number` (safe integer range, +-2^53), C# `long`. */
  | "int64"
  /** TS `number`, C# `float`. */
  | "float32"
  /** TS `number`, C# `double`. */
  | "float64"
  /** TS `string`, C# `string`. */
  | "string"
  /** TS `Uint8Array`, C# `byte[]`. */
  | "bytes";

/** Ordered map of camelCase field name to field type. Order defines the wire layout. */
export type FieldMap = Record<string, FieldType>;

/** One message definition. Create with {@link message}. */
export interface MessageDef {
  /** Stable numeric id written in the message envelope (1..65535). */
  readonly id: number;
  /** PascalCase message name, used as the type/class name on both sides. */
  readonly name: string;
  /** One-line description; becomes a doc comment in generated code. */
  readonly doc: string;
  /** Fields in wire order. */
  readonly fields: FieldMap;
}

/** Define a message. Example: `message(1, "Ping", "Latency probe.", { clientTimeMs: "int64" })`. */
export function message(id: number, name: string, doc: string, fields: FieldMap): MessageDef {
  return { id, name, doc, fields };
}

/** All protocol messages. Codegen validates ids and names are unique. */
export const messages: readonly MessageDef[] = [
  message(1, "Ping", "Client to server: latency probe.", {
    clientTimeMs: "int64",
  }),
  message(2, "Pong", "Server to client: reply to a Ping, echoing the client time.", {
    clientTimeMs: "int64",
    serverTimeMs: "int64",
  }),
];
