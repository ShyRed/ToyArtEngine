/**
 * The `engineCatalog` format (v2, DEV-14, M04 §9.3, M11 §14.3): what `deno task catalog` writes to
 * `schemas/engine-catalog.json`. Machine-written, never loaded by a running Game.
 *
 * `fields` holds the lists core Fields can express; `events` and `generators` (field schemas as
 * records of unknown values), `documentFormats` and `recipes` (nullable values) are checked by
 * `validate`. Version 2 (M11) added `recipes` and `generators[].output`.
 *
 * @module
 */

import { defineDocumentFormat, type DocumentFormat } from "@toyart/assets";
import { field } from "@toyart/core";
import type { EngineCatalogDocument } from "./engine_catalog.ts";

/** A sorted list of names. */
const names = (doc: string) =>
  field.list(field.string({ maxLength: 128 }), { maxLength: 1000, doc });
/** Longest list of the catalog. */
const MAX_ITEMS = 10_000;

/** The `engineCatalog` format (v2). */
export const engineCatalogFormat: DocumentFormat<EngineCatalogDocument> = defineDocumentFormat<
  EngineCatalogDocument
>({
  type: "engineCatalog",
  formatVersion: 2,
  doc:
    "The engine catalog: Plugins, Components, Systems, Resources, events, Behaviors, Generators, Recipes, Actions, document formats, asset types and error codes.",
  fileSuffix: "engine-catalog.json",
  fields: {
    plugins: field.list(
      field.object({
        name: field.string({ maxLength: 64 }),
        doc: field.string({ maxLength: 2000 }),
        dependsOn: names("Plugins registered before this one."),
      }),
      { maxLength: MAX_ITEMS },
    ),
    components: field.list(
      field.object({
        name: field.string({ maxLength: 64 }),
        formerNames: names("Names before a rename."),
        plugin: field.string({ maxLength: 64 }),
        doc: field.string({ maxLength: 2000 }),
        visual: field.boolean(),
        authored: field.boolean({ default: true }),
        persist: field.boolean({ default: true }),
        version: field.integer({ default: 1, min: 1 }),
        behavior: field.boolean(),
        schema: field.string({ maxLength: 256, doc: '"components/<name>.schema.json".' }),
      }),
      { maxLength: MAX_ITEMS },
    ),
    systems: field.list(
      field.object({
        name: field.string({ maxLength: 128 }),
        plugin: field.string({ maxLength: 64 }),
        phase: field.string({ maxLength: 32 }),
        order: field.integer({ default: 1, min: 1 }),
        after: names("Declared after references."),
        before: names("Declared before references."),
        doc: field.string({ maxLength: 2000 }),
      }),
      { maxLength: MAX_ITEMS },
    ),
    resources: field.list(
      field.object({
        name: field.string({ maxLength: 64 }),
        plugin: field.string({ maxLength: 64 }),
        doc: field.string({ maxLength: 2000 }),
      }),
      { maxLength: MAX_ITEMS },
    ),
    behaviors: field.list(
      field.object({
        name: field.string({ maxLength: 64 }),
        plugin: field.string({ maxLength: 64 }),
        doc: field.string({ maxLength: 2000 }),
      }),
      { maxLength: MAX_ITEMS },
    ),
    actions: field.list(
      field.object({
        name: field.string({ maxLength: 64 }),
        kind: field.enum(["button", "axis", "axis2"]),
        bindings: names("Bindings as text."),
      }),
      { maxLength: MAX_ITEMS },
    ),
    assetTypes: field.list(
      field.object({
        type: field.string({ maxLength: 32 }),
        idPrefix: field.string({ maxLength: 16 }),
        extensions: names("Source extensions the importer accepts."),
      }),
      { maxLength: 64 },
    ),
    errors: field.list(
      field.object({
        code: field.string({ maxLength: 7 }),
        title: field.string({ maxLength: 128 }),
        level: field.string({ maxLength: 8 }),
        package: field.string({ maxLength: 32 }),
      }),
      { maxLength: MAX_ITEMS },
    ),
  },
  migrations: [{
    from: 1,
    doc: 'M11: adds recipes (empty) and generators[].output ("data").',
    migrate: (body) => ({
      ...body,
      generators: ((body.generators ?? []) as Record<string, unknown>[]).map((generator) => ({
        ...generator,
        output: "data",
      })),
      recipes: [],
    }),
  }],
  validate() {
    // Skeleton: events, generators and documentFormats checks land with the catalog tool.
  },
});
