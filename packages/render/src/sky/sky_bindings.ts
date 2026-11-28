/**
 * STYLE_BINDINGS part (M03 contract §6.6): sky.* and fog.* channels (stream C), bound by the sky node and fog node.
 * Stream 0 fixed the channel list; the owning stream edits only this part.
 *
 * @module
 */

import type { StyleBinding } from "../materials/style_binding_type.ts";

/** The channels of this part and what each drives. */
export const SKY_BINDINGS: readonly StyleBinding[] = [
  { channel: "sky.zenith", target: "sky:zenith" },
  { channel: "sky.horizon", target: "sky:horizon" },
  { channel: "sky.ground", target: "sky:ground" },
  { channel: "sky.screenSpace", target: "sky:screenSpace" },
  { channel: "sky.sun.enabled", target: "sky:sunEnabled" },
  { channel: "sky.sun.color", target: "sky:sunColor" },
  { channel: "sky.sun.sizeDeg", target: "sky:sunSizeDeg" },
  { channel: "sky.sun.intensity", target: "sky:sunIntensity" },
  { channel: "sky.sun.azimuthDeg", target: "sky:sunAzimuthDeg" },
  { channel: "sky.sun.elevationDeg", target: "sky:sunElevationDeg" },
  { channel: "sky.clouds.coverage", target: "sky:cloudsCoverage" },
  { channel: "sky.clouds.scale", target: "sky:cloudsScale" },
  { channel: "sky.clouds.speed", target: "sky:cloudsSpeed" },
  { channel: "sky.clouds.color", target: "sky:cloudsColor" },
  { channel: "fog.color", target: "fog:color" },
  { channel: "fog.near", target: "fog:near" },
  { channel: "fog.far", target: "fog:far" },
  { channel: "fog.maxOpacity", target: "fog:maxOpacity" },
  { channel: "fog.heightDensity", target: "fog:heightDensity" },
  { channel: "fog.heightFalloff", target: "fog:heightFalloff" },
  { channel: "fog.baseHeight", target: "fog:baseHeight" },
];
