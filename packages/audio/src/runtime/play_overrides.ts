/**
 * Conversions between the sound sources' partial {@link ResolvedPlay} requests and play options
 * (`AudioRuntimeCore.playRef`, M14 §20.2), and spatial distance overrides (`audioSource`). Pure.
 *
 * @module
 */

import type { SfxVariation } from "@toyart/procgen";
import type { PlayOptions } from "../audio_types.ts";
import type { BuiltRequest } from "./build_request.ts";
import type { ResolvedPlay } from "./runtime_types.ts";

/** The play options equivalent to a partial resolved request (absent fields keep defaults). */
export function requestToOptions(
  request: Partial<ResolvedPlay> & { readonly variation?: SfxVariation },
): PlayOptions {
  const options: Record<string, unknown> = {};
  if (request.bus !== undefined) options.bus = request.bus;
  if (request.volumeDb !== undefined) options.volumeDb = request.volumeDb;
  if (request.playbackRate !== undefined) options.pitch = request.playbackRate;
  if (request.loop !== undefined) options.loop = request.loop;
  if (request.priority !== undefined) options.priority = request.priority;
  if (request.maxPerKey !== undefined) options.maxVoices = request.maxPerKey;
  if (request.reverbSendDb !== undefined) options.reverbSendDb = request.reverbSendDb;
  if (request.duckMusicDb !== undefined) options.duckMusicDb = request.duckMusicDb;
  if (request.delayS !== undefined) options.delayS = request.delayS;
  if (request.fadeInS !== undefined) options.fadeInS = request.fadeInS;
  if (request.indicate !== undefined) options.indicate = request.indicate;
  if (request.variation !== undefined) options.variation = request.variation;
  if (request.caption) {
    options.caption = request.caption.text;
    if (request.caption.speaker !== null) options.speaker = request.caption.speaker;
  }
  const spatial = request.spatial;
  if (spatial === null) options.spatial = false;
  else if (spatial !== undefined) {
    if (spatial.entity !== null) options.entity = spatial.entity;
    else if (spatial.position !== null) options.position = spatial.position;
  }
  return options as PlayOptions;
}

/** The built request with its spatial distances replaced (no-op when not spatial or none given). */
export function withDistances(
  built: BuiltRequest,
  spatial: ResolvedPlay["spatial"] | null,
): BuiltRequest {
  const current = built.request.spatial;
  if (current === null || spatial === null) return built;
  return {
    ...built,
    request: {
      ...built.request,
      spatial: {
        ...current,
        refDistance: spatial.refDistance,
        maxDistance: spatial.maxDistance,
        rolloff: spatial.rolloff,
      },
    },
  };
}
