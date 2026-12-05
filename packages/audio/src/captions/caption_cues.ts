/**
 * Caption cue helpers (AUD-13, M14 contract §14.1): the cues a captioned voice emits when it
 * starts and, for loops, when it stops. The voice player calls these with the voice's resolved
 * play request and its listener-relative yaw (`listenerYaw` of `spatial/listener_space.ts`).
 *
 * @module
 */

import type { CaptionCue, SoundId } from "../audio_types.ts";
import type { AudioRuntimeCore, ResolvedPlay } from "../runtime/runtime_types.ts";

/**
 * The start cue of a voice, or null when it has no caption. `yaw` is the source's
 * listener-relative yaw (radians: 0 ahead, +π/2 right, ±π behind), used for spatial voices only;
 * loops report `durationS` Infinity.
 */
export function captionStartCue(
  id: SoundId,
  play: ResolvedPlay,
  durationS: number,
  yaw: number | null,
): CaptionCue | null {
  const caption = play.caption;
  if (caption === null || id === 0) return null;
  return {
    id,
    kind: caption.kind,
    text: caption.text,
    speaker: caption.speaker,
    durationS: play.loop ? Infinity : durationS,
    yaw: play.spatial !== null ? yaw : null,
    indicate: play.indicate,
  };
}

/** The cue that ends a looping captioned voice (`durationS` 0, same id), or null. */
export function captionEndCue(id: SoundId, play: ResolvedPlay): CaptionCue | null {
  const caption = play.caption;
  if (caption === null || !play.loop || id === 0) return null;
  return {
    id,
    kind: caption.kind,
    text: caption.text,
    speaker: caption.speaker,
    durationS: 0,
    yaw: null,
    indicate: play.indicate,
  };
}

/** Emits the start cue of a voice through `core.emitCaption` (nothing without a caption). */
export function emitCaptionStart(
  core: AudioRuntimeCore,
  id: SoundId,
  play: ResolvedPlay,
  durationS: number,
  yaw: number | null,
): void {
  const cue = captionStartCue(id, play, durationS, yaw);
  if (cue !== null) core.emitCaption(cue);
}

/** Emits the end cue of a looping captioned voice through `core.emitCaption`. */
export function emitCaptionEnd(core: AudioRuntimeCore, id: SoundId, play: ResolvedPlay): void {
  const cue = captionEndCue(id, play);
  if (cue !== null) core.emitCaption(cue);
}
