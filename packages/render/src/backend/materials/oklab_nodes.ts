/**
 * OKLab color math as TSL nodes (linear sRGB in and out), the GPU twin of `@toyart/style`'s
 * `vector/oklab.ts`. Every toy graph edits colors in OKLab: the vertical gradient, the hue shift,
 * detail lightness, the edge highlight, cutout edges and Parallax Layer tints.
 *
 * @module
 */

import type { Tsl, TslNode } from "../three_types.ts";

/** OKLab helpers bound to one TSL namespace. */
export interface OklabNodes {
  /** Linear sRGB → OKLab (L, a, b). */
  toOklab(rgb: TslNode): TslNode;
  /** OKLab → linear sRGB, clamped at 0. */
  toLinear(lab: TslNode): TslNode;
  /** OKLab with its hue rotated by `degrees` (chroma and lightness kept). */
  rotateHue(lab: TslNode, degrees: TslNode): TslNode;
  /** Signed hue angle of an OKLab color, degrees in (-180, 180]. */
  hueDeg(lab: TslNode): TslNode;
}

/** Creates the OKLab helpers for one TSL namespace. */
export function oklabNodes(tsl: Tsl): OklabNodes {
  const { atan, cbrt, cos, dot, max, sin, vec3 } = tsl;
  const toOklab = (rgb: TslNode): TslNode => {
    const lms = vec3(
      dot(vec3(0.4122214708, 0.5363325363, 0.0514459929), rgb),
      dot(vec3(0.2119034982, 0.6806995451, 0.1073969566), rgb),
      dot(vec3(0.0883024619, 0.2817188376, 0.6299787005), rgb),
    );
    const root = cbrt(max(lms, vec3(0)));
    return vec3(
      dot(vec3(0.2104542553, 0.793617785, -0.0040720468), root),
      dot(vec3(1.9779984951, -2.428592205, 0.4505937099), root),
      dot(vec3(0.0259040371, 0.7827717662, -0.808675766), root),
    );
  };
  const toLinear = (lab: TslNode): TslNode => {
    const root = vec3(
      dot(vec3(1, 0.3963377774, 0.2158037573), lab),
      dot(vec3(1, -0.1055613458, -0.0638541728), lab),
      dot(vec3(1, -0.0894841775, -1.291485548), lab),
    );
    const lms = root.mul(root).mul(root);
    return max(
      vec3(
        dot(vec3(4.0767416621, -3.3077115913, 0.2309699292), lms),
        dot(vec3(-1.2684380046, 2.6097574011, -0.3413193965), lms),
        dot(vec3(-0.0041960863, -0.7034186147, 1.707614701), lms),
      ),
      vec3(0),
    );
  };
  const rotateHue = (lab: TslNode, degrees: TslNode): TslNode => {
    const radians = degrees.mul(Math.PI / 180);
    const c = cos(radians);
    const s = sin(radians);
    return vec3(lab.x, lab.y.mul(c).sub(lab.z.mul(s)), lab.y.mul(s).add(lab.z.mul(c)));
  };
  const hueDeg = (lab: TslNode): TslNode => atan(lab.z, lab.y).mul(180 / Math.PI);
  return { toOklab, toLinear, rotateHue, hueDeg };
}
