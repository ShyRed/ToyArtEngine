/**
 * Trigger and contact events (PHY-06, PHY-07; M02 contract §4.8). Emitted at the end of
 * `physics.step`, sorted per type by their pair key, capped at `maxContactEventsPerTick` per capped
 * type; every emitted enter gets exactly one exit (synthesized on despawn or collider removal).
 *
 * @module
 */

import { defineEvent, type EventData, field } from "@toyart/core";

/** A collider started overlapping a sensor. */
export const TriggerEntered = defineEvent("triggerEntered", {
  doc: "A collider started overlapping a sensor.",
  fields: { trigger: field.entity({ doc: "The sensor's Entity." }), other: field.entity() },
});

/** The overlap ended; every emitted triggerEntered gets exactly one triggerExited. */
export const TriggerExited = defineEvent("triggerExited", {
  doc: "The overlap ended. Every emitted triggerEntered gets exactly one triggerExited.",
  fields: {
    trigger: field.entity(),
    other: field.entity({ doc: "May be dead (reason despawned)." }),
    reason: field.enum(["left", "despawned", "disabled"], {
      doc:
        "left: moved apart. despawned: either Entity was despawned (also by a Level load). disabled: a collider was removed, rebuilt, turned into a non-sensor or moved to an ignored layer.",
    }),
  },
});

/** Two solid colliders started touching (one of them has contactEvents). */
export const ContactStarted = defineEvent("contactStarted", {
  doc:
    "Two solid colliders started touching (one of them has contactEvents). a has the lower EntityId.",
  fields: { a: field.entity(), b: field.entity() },
});

/** They stopped touching; every emitted contactStarted gets exactly one contactEnded. */
export const ContactEnded = defineEvent("contactEnded", {
  doc: "They stopped touching. Every emitted contactStarted gets exactly one contactEnded.",
  fields: {
    a: field.entity(),
    b: field.entity(),
    reason: field.enum(["left", "despawned", "disabled"]),
  },
});

/** A contact force above impactThreshold: SFX, VFX and squash. */
export const ContactImpact = defineEvent("contactImpact", {
  doc: "A contact force above impactThreshold: SFX, VFX and squash.",
  fields: {
    a: field.entity(),
    b: field.entity(),
    force: field.number({
      unit: "N",
      doc:
        "Total contact force magnitude of the pair this step (the value compared with impactThreshold).",
    }),
    direction: field.vec3({ doc: "Unit direction of that force, from a toward b." }),
  },
});

declare module "@toyart/core" {
  interface EventTypes {
    triggerEntered: EventData<typeof TriggerEntered>;
    triggerExited: EventData<typeof TriggerExited>;
    contactStarted: EventData<typeof ContactStarted>;
    contactEnded: EventData<typeof ContactEnded>;
    contactImpact: EventData<typeof ContactImpact>;
  }
}
