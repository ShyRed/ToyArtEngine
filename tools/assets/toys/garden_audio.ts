/**
 * The generated audio sources of the sandbox sound garden (M14 §17.1): `garden-bed.wav` (the
 * Ambience Bed) and `garden-music.wav` (the music box tune), each with its sidecar holding the
 * Asset ID and the `import.audio` playback settings. `generate_toys.ts` writes them with the toy
 * meshes, and `--check` covers them.
 *
 * @module
 */

import { type AssetSidecarDocument, formatDocument } from "@toyart/assets";
import { GARDEN_BED_SAMPLE_RATE, renderGardenBed } from "./garden_bed.ts";
import {
  GARDEN_MUSIC_BEATS_PER_BAR,
  GARDEN_MUSIC_BPM,
  GARDEN_MUSIC_SAMPLE_RATE,
  renderGardenMusic,
} from "./garden_music.ts";
import { encodeWavMono16 } from "./wav_encode.ts";

/** Folder of the generated audio, relative to the repository root. */
export const GARDEN_AUDIO_FOLDER = "apps/sandbox/content/source/audio";

/** Largest size one generated audio file may have, bytes (§17.1). */
export const GARDEN_AUDIO_MAX_BYTES = 400 * 1024;

/** One generated audio file and its sidecar. */
export interface GardenAudioFile {
  /** Path of the WAV relative to the repository root. */
  readonly path: string;
  readonly bytes: Uint8Array;
  /** Path of the sidecar (`<path>.asset.json`). */
  readonly sidecarPath: string;
  /** Canonical sidecar text. */
  readonly sidecarText: string;
}

/** The sidecar text of an audio source: Asset ID plus `import.audio`. */
function sidecar(
  path: string,
  asset: string,
  audio: Record<string, unknown>,
  schemaPath: (sidecarPath: string) => string,
): string {
  const document = {
    $schema: schemaPath(path),
    type: "assetSidecar",
    formatVersion: 1,
    asset,
    import: { audio },
  };
  return formatDocument(document as unknown as AssetSidecarDocument);
}

/**
 * The two WAVs and their sidecars. `schemaPath` gives a sidecar's `$schema` value from its
 * repository-relative path.
 */
export function generateGardenAudio(
  schemaPath: (sidecarPath: string) => string,
): GardenAudioFile[] {
  const bedPath = `${GARDEN_AUDIO_FOLDER}/garden-bed.wav`;
  const musicPath = `${GARDEN_AUDIO_FOLDER}/garden-music.wav`;
  return [
    {
      path: bedPath,
      bytes: encodeWavMono16(renderGardenBed(), GARDEN_BED_SAMPLE_RATE),
      sidecarPath: `${bedPath}.asset.json`,
      sidecarText: sidecar(`${bedPath}.asset.json`, "audio.garden-bed", {
        bus: "ambience",
        loop: true,
      }, schemaPath),
    },
    {
      path: musicPath,
      bytes: encodeWavMono16(renderGardenMusic(), GARDEN_MUSIC_SAMPLE_RATE),
      sidecarPath: `${musicPath}.asset.json`,
      sidecarText: sidecar(`${musicPath}.asset.json`, "audio.garden-music", {
        bus: "music",
        loop: true,
        bpm: GARDEN_MUSIC_BPM,
        beatsPerBar: GARDEN_MUSIC_BEATS_PER_BAR,
      }, schemaPath),
    },
  ];
}
