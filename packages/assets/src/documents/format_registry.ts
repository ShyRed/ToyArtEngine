/**
 * The registered Data Document formats of one Game (Resource "assets" `.formats`, M04 §3.2).
 *
 * @module
 */

import { didYouMean } from "@toyart/core";
import { assetsErrors } from "../assets_errors.ts";
import type { DocumentFormat } from "./document_format.ts";

/** Registered formats (Resource "assets" `.formats`). */
export interface DocumentFormatRegistry {
  /** TAE7203 for a duplicate type. Engine Plugins register theirs in setup; Games register in a Plugin's setup. */
  register(format: DocumentFormat): void;
  /** TAE7012 for an unknown type (did-you-mean). */
  get(type: string): DocumentFormat;
  has(type: string): boolean;
  /** Sorted by type. */
  list(): readonly DocumentFormat[];
}

/** Internal: an empty format registry. Registering the same format object twice is a no-op. */
export function createDocumentFormatRegistry(): DocumentFormatRegistry {
  const formats = new Map<string, DocumentFormat>();
  return {
    register(format: DocumentFormat): void {
      const existing = formats.get(format.type);
      if (existing === format) return;
      if (existing !== undefined) {
        throw assetsErrors.invalidDocumentFormat({
          type: format.type,
          reason: "a format with this type is already registered",
        });
      }
      formats.set(format.type, format);
    },
    get(type: string): DocumentFormat {
      const format = formats.get(type);
      if (format === undefined) {
        throw assetsErrors.unknownDocumentType({
          type,
          candidates: didYouMean(type, [...formats.keys()]),
        });
      }
      return format;
    },
    has(type: string): boolean {
      return formats.has(type);
    },
    list(): readonly DocumentFormat[] {
      return [...formats.values()].sort((a, b) => (a.type < b.type ? -1 : a.type > b.type ? 1 : 0));
    },
  };
}
