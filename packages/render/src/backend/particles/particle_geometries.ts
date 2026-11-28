/**
 * The particle shapes (REN-15, M03 contract §9.3): a low-poly star, a three-sphere puff, a thin
 * torus ring lying flat, a quad (thin 2:1 card) and an icosphere-like low sphere. Each fits a 1 m
 * box (size 1 = 1 m across), centered on the origin, so the vertex stage scales it by the particle
 * size. Built once per backend; shared by every particle mesh of that shape.
 *
 * @module
 */

import type { BufferGeometry, ThreeModule } from "../three_types.ts";
import type { ParticlePreset } from "../../particles/particle_presets.ts";
import { withExtras } from "./three_extras.ts";

/** A particle shape name. */
export type ParticleShape = ParticlePreset["shape"];

/** Star: five tips, inner radius 0.45 of the outer, 0.25 m thick (TUNED). */
const STAR_INNER = 0.45;
const STAR_DEPTH = 0.25;

/** Creates the geometry of one particle shape. */
export function createParticleGeometry(three: ThreeModule, shape: ParticleShape): BufferGeometry {
  switch (shape) {
    case "star":
      return starGeometry(three);
    case "puff":
      return puffGeometry(three);
    case "ring": {
      const ring = new three.TorusGeometry(0.47, 0.03, 6, 24);
      ring.rotateX(Math.PI / 2);
      return ring;
    }
    case "quad":
      return new three.BoxGeometry(1, 0.5, 0.02);
    case "sphere":
      return new three.SphereGeometry(0.5, 10, 8);
  }
}

/** A flat five-point star prism with flat-shaded faces. */
function starGeometry(three: ThreeModule): BufferGeometry {
  const outline: [number, number][] = [];
  for (let index = 0; index < 10; index++) {
    const angle = Math.PI / 2 + (index * Math.PI) / 5;
    const radius = index % 2 === 0 ? 0.5 : 0.5 * STAR_INNER;
    outline.push([Math.cos(angle) * radius, Math.sin(angle) * radius]);
  }
  const positions: number[] = [];
  const normals: number[] = [];
  const half = STAR_DEPTH / 2;
  const push = (x: number, y: number, z: number, nx: number, ny: number, nz: number) => {
    positions.push(x, y, z);
    normals.push(nx, ny, nz);
  };
  for (let index = 0; index < 10; index++) {
    const [ax, ay] = outline[index];
    const [bx, by] = outline[(index + 1) % 10];
    // Front and back fans around the center.
    push(0, 0, half, 0, 0, 1);
    push(ax, ay, half, 0, 0, 1);
    push(bx, by, half, 0, 0, 1);
    push(0, 0, -half, 0, 0, -1);
    push(bx, by, -half, 0, 0, -1);
    push(ax, ay, -half, 0, 0, -1);
    // Side wall of this edge.
    const length = Math.hypot(bx - ax, by - ay);
    const nx = (by - ay) / length;
    const ny = -(bx - ax) / length;
    push(ax, ay, half, nx, ny, 0);
    push(ax, ay, -half, nx, ny, 0);
    push(bx, by, -half, nx, ny, 0);
    push(ax, ay, half, nx, ny, 0);
    push(bx, by, -half, nx, ny, 0);
    push(bx, by, half, nx, ny, 0);
  }
  return fromArrays(three, positions, normals);
}

/** Three overlapping low-poly spheres (a soft cloud of dust). */
function puffGeometry(three: ThreeModule): BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const balls: readonly [number, number, number, number][] = [
    [-0.18, -0.05, 0, 0.3],
    [0.18, -0.08, 0.04, 0.26],
    [0.02, 0.14, -0.04, 0.3],
  ];
  const rings = 5;
  const segments = 8;
  for (const [cx, cy, cz, radius] of balls) {
    const point = (ring: number, segment: number): [number, number, number] => {
      const theta = (ring / rings) * Math.PI;
      const phi = (segment / segments) * 2 * Math.PI;
      return [Math.sin(theta) * Math.cos(phi), Math.cos(theta), Math.sin(theta) * Math.sin(phi)];
    };
    for (let ring = 0; ring < rings; ring++) {
      for (let segment = 0; segment < segments; segment++) {
        const a = point(ring, segment);
        const b = point(ring + 1, segment);
        const c = point(ring + 1, segment + 1);
        const d = point(ring, segment + 1);
        for (const n of [a, c, b, a, d, c]) {
          positions.push(cx + n[0] * radius, cy + n[1] * radius, cz + n[2] * radius);
          normals.push(n[0], n[1], n[2]);
        }
      }
    }
  }
  return fromArrays(three, positions, normals);
}

function fromArrays(three: ThreeModule, positions: number[], normals: number[]): BufferGeometry {
  const geometry = new (withExtras(three).BufferGeometry)();
  geometry.setAttribute("position", new three.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new three.Float32BufferAttribute(normals, 3));
  return geometry;
}
