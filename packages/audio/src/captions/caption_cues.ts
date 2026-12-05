/**
 * Caption cue helpers (AUD-13, M14 contract §14.1): the listener-relative yaw of a sound and the
 * cues a captioned voice emits when it starts and, for loops, when it stops. The voice code calls
 * these with the voice's resolved play request.
 *
 * @module
 */

import type { Vec3 } from "@toyart/core";
import type { CaptionCue, ListenerPose, SoundId } from "../audio_types.ts";
import type { AudioRuntimeCore, ResolvedPlay } from "../runtime/runtime_types.ts";

/**
 * Yaw of `position` relative to the listener, radians: 0 = ahead (along `listener.forward`),
 * +π/2 = right, ±π = behind. A source at the listener is ahead (0).
 */
export function listenerYaw(listener: ListenerPose, position: Readonly<Vec3>): number {
  const dx = position.x - listener.position.x;
  const dz = position.z - listener.position.z;
  const fx = listener.forward.x;
  const fz = listener.forward.z;
  // Right of a horizontal forward (fx, 0, fz) is (−fz, 0, fx): forward −z has right +x.
  const ahead = dx * fx + dz * fz;
  const right = dx * -fz + dz * fx;
  if (ahead === 0 && right === 0) return 0;
  return Math.atan2(right, ahead);
}

/**
 * The start cue of a voice, or null when it has no caption. `position` is the source's World
 * Position for spatial voices (null otherwise); loops report `durationS` Infinity.
 */
export function captionStartCue(
  id: SoundId,
  play: ResolvedPlay,
  durationS: number,
  listener: ListenerPose,
  position: Readonly<Vec3> | null,
): CaptionCue | null {
  const caption = play.caption;
  if (caption === null || id === 0) return null;
  return {
    id,
    kind: caption.kind,
    text: caption.text,
    speaker: caption.speaker,
    durationS: play.loop ? Infinity : durationS,
    yaw: play.spatial !== null && position !== null ? listenerYaw(listener, position) : null,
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
  position: Readonly<Vec3> | null,
): void {
  const cue = captionStartCue(id, play, durationS, core.listener, position);
  if (cue !== null) core.emitCaption(cue);
}

/** Emits the end cue of a looping captioned voice through `core.emitCaption`. */
export function emitCaptionEnd(core: AudioRuntimeCore, id: SoundId, play: ResolvedPlay): void {
  const cue = captionEndCue(id, play);
  if (cue !== null) core.emitCaption(cue);
}
