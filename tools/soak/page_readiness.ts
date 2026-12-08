/**
 * When the soak browser's page is ready for its live heap reference (M18 contract §16.3): its Open
 * World has settled (`__toyart.openWorld.whenSettled`, every simulate and render Chunk built) and
 * then its generated content is applied (`__toyart.generation.whenIdle`, no job pending and no
 * result waiting). A settled Open World has its Chunk Entities, but render still applies their
 * generated meshes and batches over the next seconds: on a slow CI runner that added about 80 MB of
 * live heap within 10–25 s after `whenSettled` resolved (243 → 336 MB), which the growth check then
 * counted as growth. While the session walks, generation can stay busy until the deadline; the
 * reference is then taken there, by which time the settled world's content is applied.
 *
 * {@link pageReadiness} runs inside the page (`page.evaluate(pageReadiness, timeoutMs)`), so it
 * must not use anything from outside its own body.
 *
 * @module
 */

/** What the page reached within the timeout. */
export type PageReadiness = "ready" | "unsettled" | "generating";

/**
 * Waits up to `timeoutMs` in total for the page's Open World to settle and its generation to go
 * idle. A page without an Open World or without generation has nothing to wait for; a
 * `whenIdle` that rejects (no procgen Plugin) counts as idle.
 */
export async function pageReadiness(timeoutMs: number): Promise<PageReadiness> {
  interface Waitable {
    openWorld?: { whenSettled(options: { timeoutMs: number }): Promise<void> };
    generation?: { whenIdle(): Promise<void> };
  }
  const toyart = (globalThis as { __toyart?: Waitable }).__toyart;
  const deadline = performance.now() + timeoutMs;
  const openWorld = toyart?.openWorld;
  if (openWorld !== undefined) {
    const settled = await openWorld.whenSettled({ timeoutMs }).then(() => true, () => false);
    if (!settled) return "unsettled";
  }
  const generation = toyart?.generation;
  if (generation === undefined) return "ready";
  const leftMs = Math.max(0, deadline - performance.now());
  let timer: ReturnType<typeof setTimeout> | undefined;
  const idle = await Promise.race([
    Promise.resolve().then(() => generation.whenIdle()).then(() => true, () => true),
    new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), leftMs);
    }),
  ]);
  clearTimeout(timer);
  return idle ? "ready" : "generating";
}
