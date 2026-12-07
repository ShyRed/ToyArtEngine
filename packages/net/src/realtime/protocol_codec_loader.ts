/**
 * The message codec on demand (M18 §2.3): `protocol_codec.g.ts` (the MessagePack and JSON codecs
 * and validators of every message, about 28 kB gzip) is only needed once a socket opens, so the
 * realtime transport loads it with `import()` instead of shipping it in the eager bundle. The
 * first connection attempt starts the load; the transport holds back `onOpen` (and so `Hello`)
 * until it is there and decodes frames that arrived before it afterwards.
 *
 * Internal module.
 *
 * @module
 */

/** The functions of the generated message codec the transport uses. */
export type ProtocolCodec = Pick<
  typeof import("../generated/protocol_codec.g.ts"),
  "decodeMessage" | "decodeMessageJson" | "encodeMessage" | "encodeMessageJson"
>;

/** Imports the generated codec module (tests replace it to delay or fail the load). */
type CodecImporter = () => Promise<ProtocolCodec>;

const importGeneratedCodec: CodecImporter = () => import("../generated/protocol_codec.g.ts");

let importer: CodecImporter = importGeneratedCodec;
let loaded: ProtocolCodec | null = null;
let loading: Promise<ProtocolCodec> | null = null;

/** The codec once {@link loadProtocolCodec} resolved, or null before. */
export function loadedProtocolCodec(): ProtocolCodec | null {
  return loaded;
}

/**
 * Loads the codec once (later calls share the promise). A failed load is forgotten, so the next
 * connection attempt tries again.
 */
export function loadProtocolCodec(): Promise<ProtocolCodec> {
  if (loaded !== null) return Promise.resolve(loaded);
  loading ??= importer().then(
    (codec) => (loaded = codec),
    (error: unknown) => {
      loading = null;
      throw error;
    },
  );
  return loading;
}

/**
 * Tests only: forgets the loaded codec, so the next transport waits for a load again, and makes
 * that load use `replacement` (null: the real `import()`).
 */
export function resetProtocolCodecForTests(replacement: CodecImporter | null = null): void {
  importer = replacement ?? importGeneratedCodec;
  loaded = null;
  loading = null;
}
