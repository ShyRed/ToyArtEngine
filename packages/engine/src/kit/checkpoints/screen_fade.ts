/**
 * The `screenFade` Resource's type (M16 contract §6): Tick state written by respawns (only for slot
 * 0's Character); the engine's Level fade glue shows max(`level.fade`, `screenFade.value`).
 *
 * @module
 */

/** Resource "screenFade": the respawn fade of the full screen. */
export interface ScreenFade {
  /** 0 = clear, 1 = fully faded. */
  readonly value: number;
}
