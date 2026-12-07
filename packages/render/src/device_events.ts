/**
 * Device loss events (REN-29; M18 contract §9.1, ADR 0118): `renderDeviceLost` when the GPU device
 * (WebGPU) or context (WebGL2) is lost, `renderDeviceRestored` when the first Frame of the new
 * renderer is drawn. Registered in headless Games too (nothing emits them there).
 *
 * @module
 */

import { defineEvent, type EventData, field } from "@toyart/core";

/** Event `renderDeviceLost`: drawing stopped; Ticks, input, UI and audio continue. */
export const RenderDeviceLost = defineEvent("renderDeviceLost", {
  doc:
    "The GPU device or context was lost (or a loss was simulated): drawing stops until the new renderer draws its first Frame.",
  fields: {
    reason: field.string({ maxLength: 256, doc: "The browser's loss reason or message." }),
    simulated: field.boolean({ doc: "True for __toyart.loseDevice()." }),
  },
});

/** Event `renderDeviceRestored`: the new renderer drew its first Frame. */
export const RenderDeviceRestored = defineEvent("renderDeviceRestored", {
  doc: "Device Loss Recovery finished: the new renderer drew its first Frame.",
  fields: {
    ms: field.number({ min: 0, doc: "Milliseconds from the loss to that Frame." }),
  },
});

declare module "@toyart/core" {
  interface EventTypes {
    renderDeviceLost: EventData<typeof RenderDeviceLost>;
    renderDeviceRestored: EventData<typeof RenderDeviceRestored>;
  }
}
