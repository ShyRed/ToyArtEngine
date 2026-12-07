/**
 * Static package description kept from the M00 scaffold.
 *
 * @module
 */

import type { PackageInfo } from "@toyart/core";
import { coreInfo } from "@toyart/core";
import { renderInfo } from "@toyart/render";
import { styleInfo } from "@toyart/style";
import { physicsInfo } from "@toyart/physics";
import { inputInfo } from "@toyart/input";
import { audioInfo } from "@toyart/audio";
import { animationInfo } from "@toyart/animation";
import { assetsInfo } from "@toyart/assets";
import { procgenInfo } from "@toyart/procgen";
import { worldInfo } from "@toyart/world";
import { netInfo } from "@toyart/net";
import { uiInfo } from "@toyart/ui";
import { ENGINE_VERSION } from "./engine_version.g.ts";

/** Describes `@toyart/engine`; `version` is the engine version ({@link ENGINE_VERSION}). */
export const engineInfo: PackageInfo = {
  name: "@toyart/engine",
  version: ENGINE_VERSION,
  dependsOn: [
    coreInfo.name,
    renderInfo.name,
    styleInfo.name,
    physicsInfo.name,
    inputInfo.name,
    audioInfo.name,
    animationInfo.name,
    assetsInfo.name,
    procgenInfo.name,
    worldInfo.name,
    netInfo.name,
    uiInfo.name,
  ],
};
