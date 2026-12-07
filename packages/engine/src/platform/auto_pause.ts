/**
 * Auto-pause while the page is hidden (CORE-17; M18 contract §6): on `visibilitychange` to hidden,
 * an offline Game (`game.room.status === "offline"`) with `platform.autoPause` on takes the Tick
 * hold {@link AUTO_PAUSE_HOLD} and releases it when the page is visible again. Online Games hold
 * nothing (the Room keeps the authority). Event `pageVisibilityChanged { visible }` is emitted
 * either way.
 *
 * Internal module.
 *
 * @module
 */

/** The Tick hold reason of auto-pause. */
export const AUTO_PAUSE_HOLD = "platform.hidden";

/** What auto-pause reads and drives (a test seam). */
export interface AutoPauseHost {
  readonly document: {
    readonly visibilityState: string;
    addEventListener(type: "visibilitychange", listener: () => void): void;
    removeEventListener(type: "visibilitychange", listener: () => void): void;
  };
  /** `game.platform.autoPause`. */
  enabled(): boolean;
  /** True while the Game has no Room (`game.room.status === "offline"`). */
  offline(): boolean;
  /** `time.hold(reason)`. */
  hold(reason: string): () => void;
  /** Emits `pageVisibilityChanged`. */
  emitVisibility(visible: boolean): void;
}

/** Starts watching the page; returns the function that stops it (and releases a held hold). */
export function installAutoPause(host: AutoPauseHost): () => void {
  let release: (() => void) | null = null;
  const onChange = () => {
    const visible = host.document.visibilityState !== "hidden";
    if (!visible && release === null && host.enabled() && host.offline()) {
      release = host.hold(AUTO_PAUSE_HOLD);
    } else if (visible && release !== null) {
      release();
      release = null;
    }
    host.emitVisibility(visible);
  };
  host.document.addEventListener("visibilitychange", onChange);
  return () => {
    host.document.removeEventListener("visibilitychange", onChange);
    release?.();
    release = null;
  };
}
