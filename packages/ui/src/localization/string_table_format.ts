/**
 * String Tables (UI-08, M05 contract §10.1): `stringTable` v1 Data Documents (`*.strings.json`,
 * `data.strings-<locale>`), one locale each. Validation compiles every message (§10.2); a parse
 * error is a problem at `strings.<key>`.
 *
 * @module
 */

import { defineDocumentFormat, type DocumentFormat } from "@toyart/assets";
import { field, isToyArtError } from "@toyart/core";
import { compileMessage } from "./message_format.ts";

/** A String Table document. */
export interface StringTableDocument {
  readonly type: "stringTable";
  readonly formatVersion: 1;
  readonly id: string;
  readonly doc?: string;
  /** BCP 47 subset: ^[a-z]{2,3}(-[A-Z][a-z]{3})?(-([A-Z]{2}|[0-9]{3}))?$ */
  readonly locale: string;
  /** Message per key; keys ^[a-z][A-Za-z0-9-]*(\.[A-Za-z0-9-]+)*$, at most 128 characters. */
  readonly strings: Readonly<Record<string, string>>;
}

/** The locale pattern (a BCP 47 subset). */
export const STRING_TABLE_LOCALE: RegExp = /^[a-z]{2,3}(-[A-Z][a-z]{3})?(-([A-Z]{2}|[0-9]{3}))?$/;
/** The key pattern. */
export const STRING_TABLE_KEY: RegExp = /^[a-z][A-Za-z0-9-]*(\.[A-Za-z0-9-]+)*$/;
/** Longest key (characters). */
const MAX_KEY_LENGTH = 128;
/** Longest message (characters, TUNED). */
const MAX_MESSAGE_LENGTH = 2000;
/** Most strings per table (M04 maxKeysPerObject). */
const MAX_STRINGS = 10_000;

/** type "stringTable", formatVersion 1, assetType "data", fileSuffix ".strings.json". Registered by the ui Plugin. */
export const stringTableFormat: DocumentFormat<StringTableDocument> = defineDocumentFormat<
  StringTableDocument
>({
  type: "stringTable",
  formatVersion: 1,
  doc: "A String Table: the messages of one locale, keyed by String Table key (UI-08).",
  assetType: "data",
  fileSuffix: ".strings.json",
  fields: {
    doc: field.optional(field.string({ maxLength: 2000, doc: "What the table is for." })),
    locale: field.string({ maxLength: 35, doc: "BCP 47 subset: en, de, de-AT, zh-Hant-TW." }),
    strings: field.record(
      field.string({ maxLength: MAX_MESSAGE_LENGTH, doc: "An ICU-subset message (§10.2)." }),
      { doc: "Message per key." },
    ),
  },
  migrations: [],
  validate(body, _ctx, problems) {
    if (!STRING_TABLE_LOCALE.test(body.locale)) {
      problems.push({ path: "locale", message: 'expected a BCP 47 subset locale ("de", "de-AT")' });
    }
    const keys = Object.keys(body.strings);
    if (keys.length > MAX_STRINGS) {
      problems.push({ path: "strings", message: `at most ${MAX_STRINGS} strings per table` });
    }
    for (const key of keys) {
      const path = `strings.${key}`;
      if (key.length > MAX_KEY_LENGTH || !STRING_TABLE_KEY.test(key)) {
        problems.push({
          path,
          message: "keys are dotted camelCase segments, at most 128 characters",
        });
        continue;
      }
      try {
        compileMessage(body.strings[key]);
      } catch (error) {
        if (!isToyArtError(error)) throw error;
        problems.push({ path, message: error.what });
      }
    }
  },
});
