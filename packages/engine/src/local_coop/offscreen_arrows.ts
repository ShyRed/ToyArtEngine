/**
 * Off-screen arrows (M20 contract §10.3; lazy): per Frame, for each joined Local Player whose
 * Character projects outside the viewport (through the `UiProjector` seam of the browser Game), an
 * arrow (`.toy-offscreen-arrow`) sits at the viewport edge, filled with that Player's colour and
 * carrying the Player number, pointing at the Character; it is hidden while the Character is in
 * view. On while two or more Players are joined (`localPlayers.arrows: false` turns it off).
 *
 * The arrow is placed through the custom properties `--toy-arrow-x`, `--toy-arrow-y` (Overlay px)
 * and `--toy-arrow-angle` (degrees, 0 = pointing right), rounded to whole units and written only
 * when they change. It keeps {@link ARROW_INSET_PX} from the viewport edge.
 *
 * @module
 */

import type { Vec3, World } from "@toyart/core";
import type { LocalPlayerSlot } from "@toyart/input";
import { localPlayerColorVariable, type OverlayPoint, type UiElement } from "@toyart/ui";
import type { LocalCoopView } from "./local_coop_types.ts";
import { localPlayerCharacter } from "./local_player_characters.ts";

/** Distance (CSS px) kept between an arrow's centre and the viewport edge. TUNED. */
export const ARROW_INSET_PX = 28;
/** The projected point: half a metre above the Character's origin. */
const CHARACTER_OFFSET: Readonly<Vec3> = /* @__PURE__ */ Object.freeze({ x: 0, y: 0.5, z: 0 });

/** One slot's arrow and the values last written to it. */
interface Arrow {
  readonly element: UiElement;
  hidden: boolean;
  x: number;
  y: number;
  angle: number;
}

/** The off-screen arrows of one World. */
export class OffscreenArrows {
  readonly #world: World;
  readonly #view: () => LocalCoopView;
  readonly #arrows: (Arrow | null)[] = [null, null, null, null];
  readonly #point: OverlayPoint = { x: 0, y: 0, depth: 0 };

  constructor(world: World, view: () => LocalCoopView) {
    this.#world = world;
    this.#view = view;
  }

  /** The arrow of a slot, or null when none was created yet (tests and automation). */
  arrowOf(slot: LocalPlayerSlot): UiElement | null {
    return this.#arrows[slot]?.element ?? null;
  }

  /** Places, shows or hides every arrow for this Frame (`enabled` false hides all). */
  frame(enabled: boolean): void {
    const world = this.#world;
    const view = this.#view();
    const projector = view.projector;
    const width = view.viewportWidth();
    const height = view.viewportHeight();
    const players = world.resource("localPlayers").players;
    const on = enabled && projector !== null && width > 0 && height > 0 && players.length >= 2;
    let shown = 0;
    if (on) {
      for (let index = 0; index < players.length; index++) {
        const slot = players[index].slot;
        const id = localPlayerCharacter(world, slot);
        const entity = id === null ? undefined : world.get(id);
        const point = this.#point;
        if (entity === undefined || !projector.projectEntity(entity, CHARACTER_OFFSET, point)) {
          continue;
        }
        if (point.x >= 0 && point.x <= width && point.y >= 0 && point.y <= height) continue;
        const arrow = this.#arrow(slot);
        if (arrow === null) continue;
        this.#place(arrow, width, height);
        shown |= 1 << slot;
      }
    }
    for (let slot = 0; slot < 4; slot++) {
      const arrow = this.#arrows[slot];
      if (arrow !== null && (shown & (1 << slot)) === 0 && !arrow.hidden) {
        arrow.hidden = true;
        arrow.element.toggleAttribute("hidden", true);
      }
    }
  }

  /** Removes every arrow (dispose). */
  dispose(): void {
    for (let slot = 0; slot < 4; slot++) {
      this.#arrows[slot]?.element.remove();
      this.#arrows[slot] = null;
    }
  }

  /** Moves the arrow to the viewport edge toward the projected point and shows it. */
  #place(arrow: Arrow, width: number, height: number): void {
    const centreX = width / 2;
    const centreY = height / 2;
    const dx = this.#point.x - centreX;
    const dy = this.#point.y - centreY;
    const reachX = Math.max(1, centreX - ARROW_INSET_PX);
    const reachY = Math.max(1, centreY - ARROW_INSET_PX);
    const scale = Math.min(
      dx === 0 ? Infinity : reachX / Math.abs(dx),
      dy === 0 ? Infinity : reachY / Math.abs(dy),
    );
    const x = Math.round(centreX + dx * scale);
    const y = Math.round(centreY + dy * scale);
    const angle = Math.round(Math.atan2(dy, dx) * 180 / Math.PI);
    const element = arrow.element;
    if (arrow.x !== x) {
      arrow.x = x;
      element.style.setProperty("--toy-arrow-x", String(x));
    }
    if (arrow.y !== y) {
      arrow.y = y;
      element.style.setProperty("--toy-arrow-y", String(y));
    }
    if (arrow.angle !== angle) {
      arrow.angle = angle;
      element.style.setProperty("--toy-arrow-angle", String(angle));
    }
    if (arrow.hidden) {
      arrow.hidden = false;
      element.toggleAttribute("hidden", false);
    }
  }

  /** The arrow of `slot`, created in the Overlay's world layer on first use (null without one). */
  #arrow(slot: LocalPlayerSlot): Arrow | null {
    const existing = this.#arrows[slot];
    if (existing !== null) return existing;
    const ui = this.#world.resource("ui");
    const layer = ui.layer("world");
    if (ui.document === null || layer === null) return null;
    const element = ui.document.createElement("div");
    element.classList.add("toy-offscreen-arrow");
    element.setAttribute("data-player", String(slot + 1));
    element.setAttribute("aria-hidden", "true");
    element.toggleAttribute("hidden", true);
    const style = element.style;
    style.setProperty("position", "absolute");
    style.setProperty("left", "0");
    style.setProperty("top", "0");
    style.setProperty("background", `var(${localPlayerColorVariable(slot)})`);
    style.setProperty(
      "transform",
      "translate(calc(var(--toy-arrow-x, 0) * 1px - 50%), calc(var(--toy-arrow-y, 0) * 1px - 50%)) rotate(calc(var(--toy-arrow-angle, 0) * 1deg))",
    );
    element.textContent = String(slot + 1);
    layer.append(element);
    const arrow: Arrow = { element, hidden: true, x: NaN, y: NaN, angle: NaN };
    this.#arrows[slot] = arrow;
    return arrow;
  }
}
