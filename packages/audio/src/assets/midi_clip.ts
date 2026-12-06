/**
 * The value of a `midi` Asset (AST-06, M15 contract §8.2): the Standard MIDI File's bytes. The
 * lazy runtime parses them on first play (`parseMidi`), once per Asset.
 *
 * @module
 */

/** The value of a `midi` Asset: the file's bytes; parsed by the runtime on first play. */
export interface MidiClip {
  /** The Asset ID (`midi.<name>`). */
  readonly id: string;
  /** The file's bytes, unparsed. */
  readonly bytes: Uint8Array;
}
