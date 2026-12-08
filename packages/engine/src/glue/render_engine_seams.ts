/**
 * The engine's side of the renderer's internal seams (M18 contract §5.3, §9.2; render's
 * `renderer.engineSeams`): GPU frame times go to the Simulation profiler, and when device loss
 * recovery gives up (TAE2018 or TAE2019, already logged by render) the Player sees a dialog with a
 * Reload button, since drawing stays stopped. `?luminanceGuard=0` (§13.7, dev and automation
 * builds) stops the Luminance Guard's readback. The target fps is sent by the Frame loop itself
 * (`BrowserGameHandle`), and `__toyart.loseDevice()` calls `simulateDeviceLoss` directly.
 *
 * Internal module.
 *
 * @module
 */

import type { RendererEngineSeams } from "@toyart/render";
import type { UiRuntime } from "@toyart/ui";

/** What {@link attachRenderEngineSeams} needs from the Game. */
export interface RenderEngineSeamsHost {
  /** The renderer's seams; absent on renderers without them (test doubles). */
  readonly seams: RendererEngineSeams | undefined;
  /** The Simulation profiler (`simulation.profiler`). */
  readonly profiler: { readonly enabled: boolean; recordGpuMs(ms: number): void };
  readonly ui: Pick<UiRuntime, "dialog">;
  /** Reloads the page (the dialog's only action). */
  reload(): void;
  /** False with `?luminanceGuard=0` (`ResolvedBrowser.luminanceGuard`): no guard readback. */
  readonly luminanceGuard: boolean;
}

/** String Table keys of the recovery-failed dialog. */
export const RENDER_RECOVERY_FAILED_KEYS = {
  title: "engine.errors.renderRecoveryFailed.title",
  body: "engine.errors.renderRecoveryFailed",
  reload: "engine.errors.renderRecoveryFailed.reload",
} as const;

/**
 * Connects the profiler, the recovery-failed dialog and the guard's readback switch; returns the
 * function that detaches them.
 */
export function attachRenderEngineSeams(host: RenderEngineSeamsHost): () => void {
  const seams = host.seams;
  if (seams === undefined) return () => {};
  seams.setProfiler(host.profiler);
  seams.setLuminanceReadback(host.luminanceGuard);
  const stopWatching = seams.onRecoveryFailed(() => {
    void host.ui.dialog({
      titleKey: RENDER_RECOVERY_FAILED_KEYS.title,
      bodyKey: RENDER_RECOVERY_FAILED_KEYS.body,
      actions: [{ id: "reload", labelKey: RENDER_RECOVERY_FAILED_KEYS.reload, kind: "primary" }],
      cancelId: "reload",
    }).then(() => host.reload());
  });
  return () => {
    stopWatching();
    seams.setProfiler(null);
    seams.setLuminanceReadback(true);
  };
}
