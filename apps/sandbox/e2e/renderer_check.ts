/**
 * The renderer guard of an e2e run (ADR 0130): when `TOYART_E2E_RENDERER` names a software
 * renderer (CI sets it on every Chromium shard), `serve_and_test.ts` first opens a blank page with
 * the shard's flags and checks that WebGL2's unmasked renderer string names it. Chromium silently
 * falls back to SwiftShader when the llvmpipe path is missing, and a trial that measured the wrong
 * renderer would mislead; a SwiftShader shard that got another renderer would render other pixels.
 *
 * @module
 */

import { chromium } from "playwright";
import { type E2eRenderer, e2eRenderer, SWIFTSHADER_FLAGS } from "./browser_flags.ts";

/** The text the unmasked renderer string contains for each renderer (case-insensitive). */
export const RENDERER_MARKERS: Readonly<Record<E2eRenderer, string>> = {
  swiftshader: "swiftshader",
  llvmpipe: "llvmpipe",
};

/** Null when `renderer` (the unmasked WebGL renderer string) is the expected one, else the problem. */
export function rendererProblem(expected: E2eRenderer, renderer: string | null): string | null {
  if (renderer === null) return `no WebGL2 context: expected the ${expected} renderer`;
  return renderer.toLowerCase().includes(RENDERER_MARKERS[expected])
    ? null
    : `WebGL2 renders with "${renderer}", not ${expected} (TOYART_E2E_RENDERER)`;
}

/**
 * Check the renderer when `TOYART_E2E_RENDERER` is set and the run uses Chromium; logs the
 * renderer string. Returns null when it matches (or nothing is to be checked), else the problem.
 */
export async function checkE2eRenderer(): Promise<string | null> {
  const value = Deno.env.get("TOYART_E2E_RENDERER");
  const browser = (Deno.env.get("TOYART_E2E_BROWSER") ?? "").trim() || "chromium";
  if (!value || browser !== "chromium") return null;
  const expected = e2eRenderer(value);
  const instance = await chromium.launch({ args: [...SWIFTSHADER_FLAGS] });
  try {
    const page = await instance.newPage();
    const renderer = await page.evaluate(() => {
      const gl = document.createElement("canvas").getContext("webgl2");
      if (gl === null) return null;
      const info = gl.getExtension("WEBGL_debug_renderer_info");
      return String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    });
    console.log(`e2e: WebGL2 renderer: ${renderer ?? "none"}`);
    return rendererProblem(expected, renderer);
  } finally {
    await instance.close();
  }
}
