/**
 * The browser console globals (DEV-09, DEV-17, M04 §14.3): `window.__toyart` and its alias
 * `window.toyart` are the same automation object, installed together and removed together. The
 * gating is the caller's: dev builds, or builds with `VITE_TOYART_AUTOMATION=true` (owner decision,
 * M01 §8.5), so a plain production build exposes neither (D15, checked by `check:bundle`).
 *
 * Internal module.
 *
 * @module
 */

import type { ToyArtAutomation } from "./automation.ts";

/** The window properties the automation object lives in. */
export interface AutomationGlobals {
  __toyart?: ToyArtAutomation;
  toyart?: ToyArtAutomation;
}

/** Install `automation` as `view.__toyart` and `view.toyart`. */
export function installToyartGlobals(view: AutomationGlobals, automation: ToyArtAutomation): void {
  view.__toyart = automation;
  view.toyart = automation;
}

/** Remove both globals, but only where they still point at `automation` (another Game may own them). */
export function removeToyartGlobals(view: AutomationGlobals, automation: ToyArtAutomation): void {
  if (view.__toyart === automation) delete view.__toyart;
  if (view.toyart === automation) delete view.toyart;
}
