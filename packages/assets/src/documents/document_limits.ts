/**
 * Hard limits for documents read from bytes, text or another process (M04 §3.3, D16).
 *
 * @module
 */

/** Hard limits for every document read from bytes, text or another process (D16). */
export interface DocumentLimits {
  /** Text or MessagePack bytes, checked before JSON.parse / decode. Default 8 MiB (manifests 16 MiB). */
  readonly maxBytes: number;
  /** Nesting depth of objects and arrays. Default 64. */
  readonly maxDepth: number;
  /** Entries in one document's `entities`. Default 20 000. */
  readonly maxEntitiesPerDocument: number;
  /** Entities one Level or Prefab expands to, counted during resolvePrefab before allocating (TAE7409). Default 20 000. */
  readonly maxExpandedEntities: number;
  /** UTF-16 length of any string or key. Default 65 536. */
  readonly maxStringLength: number;
  /** Keys of one object and items of one array. Default 10 000. */
  readonly maxKeysPerObject: number;
}

/** The default limits. */
export const DEFAULT_DOCUMENT_LIMITS: DocumentLimits = Object.freeze({
  maxBytes: 8 * 1024 * 1024,
  maxDepth: 64,
  maxEntitiesPerDocument: 20_000,
  maxExpandedEntities: 20_000,
  maxStringLength: 65_536,
  maxKeysPerObject: 10_000,
});

/**
 * Internal: limits for documents built in memory by the engine itself (`formatDocument`,
 * `encodeDocumentBinary`): no size or count bound, only a nesting depth that keeps the recursive
 * key ordering far from the stack limit.
 */
export const IN_MEMORY_DOCUMENT_LIMITS: DocumentLimits = Object.freeze({
  maxBytes: Number.POSITIVE_INFINITY,
  maxDepth: 1_000,
  maxEntitiesPerDocument: Number.POSITIVE_INFINITY,
  maxExpandedEntities: Number.POSITIVE_INFINITY,
  maxStringLength: Number.POSITIVE_INFINITY,
  maxKeysPerObject: Number.POSITIVE_INFINITY,
});
