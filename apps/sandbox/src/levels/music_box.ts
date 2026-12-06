/**
 * Plugin "sandboxMusicBox" (M15 §12.1): the music box Level (`content/levels/music-box.level.json`,
 * `?level=musicBox`).
 *
 * - Setup defines `score.toy-band-stems` (`toy_band_stems.ts`) from the four generated stem
 *   Assets, so the panel's stems mode and the e2e test can play it by name.
 * - KeyM (Action `musicBoxPanel`) toggles the music box panel (`music_box_panel.ts`, loaded on
 *   demand, so it costs the eager bundle nothing). Resource `musicBox` reports whether it is open
 *   and lets tests toggle it (`requestToggle()`).
 *
 * The Music Zones of the Level (meadow, village, shop) need no code: the audio Plugin evaluates
 * them. Headless Games have no document, so the panel never mounts there.
 *
 * @module
 */

import { definePlugin, defineResource, defineSystem, type ResourceData } from "@toyart/engine";
import type {} from "../sandbox_input.ts"; // the musicBoxPanel Action
import { TOY_BAND_STEMS_SCORE } from "./toy_band_stems.ts";

/** What the Resource holds. */
export interface MusicBoxState {
  /** True while the panel is meant to be shown. */
  panelOpen: boolean;
  /** A toggle asked for by `requestToggle()`, carried out at the next Tick. */
  pendingToggle: boolean;
  /** Asks for the panel to open or close (like KeyM). */
  requestToggle(): void;
}

/** Resource "musicBox": the music box panel's open state. */
export const MusicBox = defineResource("musicBox", {
  doc: "Music box panel: panelOpen, and requestToggle() to open or close it like KeyM.",
  create: (): MusicBoxState => {
    const state: MusicBoxState = {
      panelOpen: false,
      pendingToggle: false,
      requestToggle() {
        state.pendingToggle = true;
      },
    };
    return state;
  },
});

declare module "@toyart/engine" {
  interface ResourceTypes {
    musicBox: ResourceData<typeof MusicBox>;
  }
}

/** KeyM and requests open or close the panel (its module loads on the first open). */
const musicBoxPanel = defineSystem({
  doc: "KeyM (musicBoxPanel) or musicBox.requestToggle() toggles the music box panel.",
  run(world) {
    const box = world.resource("musicBox");
    const toggle = box.pendingToggle || world.resource("input").pressed("musicBoxPanel");
    box.pendingToggle = false;
    if (!toggle) return;
    box.panelOpen = !box.panelOpen;
    if (world.resource("ui").document === null) return;
    import("./music_box_panel.ts").then((panel) => panel.showMusicBoxPanel(world)).catch(
      (error: unknown) => console.error(`The music box panel failed to load: ${String(error)}`),
    );
  },
});

/** Plugin "sandboxMusicBox": the stems score, KeyM and the music box panel. */
export const sandboxMusicBox = definePlugin({
  name: "sandboxMusicBox",
  doc: "The music box: defines score.toy-band-stems; KeyM toggles the music panel.",
  resources: [MusicBox],
  systems: { musicBoxPanel },
  setup(world) {
    world.resource("audio").music.defineScore(TOY_BAND_STEMS_SCORE);
  },
});
