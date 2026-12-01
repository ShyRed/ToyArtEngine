/**
 * The protocol codegen's error catalog: TAE8201 (M09 contract §13, listed under net/protocol in
 * docs/errors.md).
 *
 * @module
 */

import { defineErrors, errorTemplate } from "@toyart/core";

/** The catalog templates. */
export const codegenErrorTemplates = {
  breakingProtocolChange: errorTemplate<{ version: number; changes: readonly string[] }>()({
    code: "TAE8201",
    title: "Breaking protocol change without a version bump",
    level: "error",
    what: (p) =>
      `protocol/schema.ts breaks protocol version ${p.version}: ${p.changes.join("; ")}.`,
    why: () =>
      "Clients and servers of the same protocolVersion must understand each other; only appending fields, messages, structs and enum values keeps that true.",
    fix: () =>
      "Undo the change, or bump protocolVersion in protocol/schema.ts and run `deno task codegen`.",
  }),
} as const;

/** Typed factories for every codegen error. */
export const codegenErrors = defineErrors(codegenErrorTemplates);
