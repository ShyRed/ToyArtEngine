/**
 * Grass cards (REN-38; M21 contract §12.2): beyond the blade range (and on blade tiles left
 * without budget), up to twice the range, a field draws upright quads, one per
 * `GRASS_CARD_M2` m² of covered ground, each cut into a few tapering blades by its fragment mask.
 * Cards fade out over the last 20 % of their range with a screen-door dither (no transparency,
 * no sort), so grass thins with distance and never pops (I1). One draw per field, built like the
 * blades from the instance index and the field's card tile records (texture rows 2 and 3).
 *
 * @module
 */

import { WIND_DEFAULTS } from "../generated/generated_wind.ts";
import { NO_CONTACT_SHADOWS } from "../materials/toy_lighting_model.ts";
import {
  type Any,
  type GrassFieldUniforms,
  grassInstance,
  type GrassSharedUniforms,
} from "./grass_material.ts";

/** Card width, m (TUNED). */
export const GRASS_CARD_WIDTH_M = 0.9;

/** Blades cut into one card (TUNED). */
export const GRASS_CARD_BLADES = 6;

/**
 * Interleaved-gradient dither of a screen pixel in [0, 1) (CPU twin of the card mask): a card
 * pixel is drawn while the dither is at or above the card's fade.
 */
export function grassCardDither(x: number, y: number): number {
  const inner = 0.06711056 * x + 0.00583715 * y;
  const value = 52.9829189 * (inner - Math.floor(inner));
  return value - Math.floor(value);
}

/** The card stage: position, normal, colour and the fragment mask of one field's card material. */
export function grassCardNodes(
  three: Any,
  shared: GrassSharedUniforms,
  field: GrassFieldUniforms,
): { positionNode: Any; normalNode: Any; colorNode: Any; maskNode: Any } {
  const T = three.TSL;
  const card = grassInstance(three, field, 2);
  const side = T.positionGeometry.x;
  const t = T.positionGeometry.y;
  const height = field.bladeHeight.mul(T.float(0.9).add(card.random(3).mul(0.3))).mul(card.keep);
  const yaw = card.random(4).mul(Math.PI * 2);
  const across = T.vec2(T.cos(yaw), T.sin(yaw)).mul(side.mul(GRASS_CARD_WIDTH_M / 2)).mul(
    card.keep,
  );
  const phase = card.root.x.mul(0.35).add(card.root.y.mul(0.27));
  const sway = T.sin(shared.time.mul((2 * Math.PI) / WIND_DEFAULTS.periodS).add(phase))
    .mul(field.wind).mul(0.15).mul(t).mul(height);
  const positionNode = field.offset.add(T.vec3(
    card.root.x.add(across.x).add(sway.mul(WIND_DEFAULTS.direction.x)),
    card.ground.add(t.mul(height)),
    card.root.y.add(across.y).add(sway.mul(WIND_DEFAULTS.direction.y)),
  ));
  // Fragment: a row of tapering blades across the card, dithered out by the tile's fade.
  const u = T.varying(side.mul(0.5).add(0.5), "grassCardU");
  const v = T.varying(t, "grassCardV");
  const offset = T.varying(card.random(5), "grassCardOffset");
  const fade = T.varying(card.fade, "grassCardFade");
  const stripe = T.fract(u.mul(GRASS_CARD_BLADES).add(offset));
  const inBlade = T.abs(stripe.sub(0.5)).mul(2).lessThan(T.float(1).sub(v).mul(0.9));
  const pixel = T.screenCoordinate.xy;
  const inner = T.fract(pixel.x.mul(0.06711056).add(pixel.y.mul(0.00583715)));
  const dither = T.fract(inner.mul(52.9829189));
  const maskNode = inBlade.and(dither.greaterThanEqual(fade));
  const lightness = T.varying(T.float(0.9).add(card.random(6).mul(0.2)), "grassCardLightness");
  return {
    positionNode,
    normalNode: T.transformNormalToView(T.vec3(0, 1, 0)),
    colorNode: field.color.mul(T.mix(T.float(0.66), T.float(1.12), v)).mul(lightness),
    maskNode,
  };
}

/** The card geometry: one upright quad (x −1…1, y 0…1), drawn `instanceCount` times. */
export function createCardGeometry(three: Any): Any {
  const geometry = new three.InstancedBufferGeometry();
  const positions = new Float32Array([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0]);
  geometry.setAttribute("position", new three.BufferAttribute(positions, 3));
  geometry.setIndex([0, 1, 2, 2, 1, 3]);
  geometry.instanceCount = 0;
  return geometry;
}

/** The card material every field draws through (its inputs are per object). */
export function createGrassCardMaterial(
  three: Any,
  shared: GrassSharedUniforms,
  field: GrassFieldUniforms,
): Any {
  const material = new three.MeshStandardNodeMaterial();
  const nodes = grassCardNodes(three, shared, field);
  material.positionNode = nodes.positionNode;
  material.normalNode = nodes.normalNode;
  material.colorNode = nodes.colorNode;
  material.maskNode = nodes.maskNode;
  material.roughness = 1;
  material.metalness = 0;
  material.side = three.DoubleSide;
  material.name = "toyart:grassCards";
  material.userData[NO_CONTACT_SHADOWS] = true; // M21 §8.2: blades would shadow each other
  return material;
}
