/**
 * The generated content of the sandbox music box (M15 §12.1): the two MIDI tunes
 * (`content/source/midi/shop-tune.mid`, `music-box-waltz.mid`) and the four stems
 * (`content/source/audio/toy-band-*.wav`), each with its sidecar. `generate_toys.ts` writes them
 * with the rest of the generated sources, and `--check` covers them.
 *
 * @module
 */

import { type AssetSidecarDocument, formatDocument } from "@toyart/assets";
import {
  TOY_BAND_STEM_IDS,
  TOY_BAND_STEMS_BEATS_PER_BAR,
  TOY_BAND_STEMS_BPM,
} from "../../../apps/sandbox/src/levels/toy_band_stems.ts";
import { renderStem, STEM_SAMPLE_RATE, STEM_SPECS } from "./music_box_stems.ts";
import { musicBoxWaltzMidi, shopTuneMidi } from "./music_box_tunes.ts";
import { encodeWavMono16 } from "./wav_encode.ts";

/** Folder of the generated MIDI tunes, relative to the repository root. */
export const MUSIC_BOX_MIDI_FOLDER = "apps/sandbox/content/source/midi";
/** Folder of the generated stems, relative to the repository root. */
export const MUSIC_BOX_STEM_FOLDER = "apps/sandbox/content/source/audio";
/** Largest size one stem may have, bytes (§12.1). */
export const STEM_MAX_BYTES = 160 * 1024;

/** One generated file and its sidecar. */
export interface MusicBoxFile {
  /** Path relative to the repository root. */
  readonly path: string;
  readonly bytes: Uint8Array;
  /** Asset ID written in the sidecar. */
  readonly asset: string;
  /** Path of the sidecar (`<path>.asset.json`). */
  readonly sidecarPath: string;
  /** Canonical sidecar text. */
  readonly sidecarText: string;
}

/** Canonical sidecar text: the Asset ID and, when given, the `import` block. */
function sidecarText(
  sidecarPath: string,
  asset: string,
  importSettings: Record<string, unknown> | undefined,
  schemaPath: (sidecarPath: string) => string,
): string {
  const document = {
    $schema: schemaPath(sidecarPath),
    type: "assetSidecar",
    formatVersion: 1,
    asset,
    ...(importSettings === undefined ? {} : { import: importSettings }),
  };
  return formatDocument(document as unknown as AssetSidecarDocument);
}

/** A file with its sidecar. */
function withSidecar(
  path: string,
  bytes: Uint8Array,
  asset: string,
  importSettings: Record<string, unknown> | undefined,
  schemaPath: (sidecarPath: string) => string,
): MusicBoxFile {
  const sidecarPath = `${path}.asset.json`;
  return {
    path,
    bytes,
    asset,
    sidecarPath,
    sidecarText: sidecarText(sidecarPath, asset, importSettings, schemaPath),
  };
}

/**
 * The two tunes (MIDI sidecars hold only the Asset ID) and the four stems (`import.audio`: the
 * `music` Bus, looping, 120 BPM in 4/4). `schemaPath` gives a sidecar's `$schema` value from its
 * repository-relative path.
 */
export function generateMusicBoxContent(
  schemaPath: (sidecarPath: string) => string,
): MusicBoxFile[] {
  const tunes = [
    withSidecar(
      `${MUSIC_BOX_MIDI_FOLDER}/shop-tune.mid`,
      shopTuneMidi(),
      "midi.shop-tune",
      undefined,
      schemaPath,
    ),
    withSidecar(
      `${MUSIC_BOX_MIDI_FOLDER}/music-box-waltz.mid`,
      musicBoxWaltzMidi(),
      "midi.music-box-waltz",
      undefined,
      schemaPath,
    ),
  ];
  const stems = STEM_SPECS.map((spec) => {
    const asset = TOY_BAND_STEM_IDS[spec.layer];
    const name = asset.slice("audio.".length);
    return withSidecar(
      `${MUSIC_BOX_STEM_FOLDER}/${name}.wav`,
      encodeWavMono16(renderStem(spec), STEM_SAMPLE_RATE),
      asset,
      {
        audio: {
          bus: "music",
          loop: true,
          bpm: TOY_BAND_STEMS_BPM,
          beatsPerBar: TOY_BAND_STEMS_BEATS_PER_BAR,
        },
      },
      schemaPath,
    );
  });
  return [...tunes, ...stems];
}
