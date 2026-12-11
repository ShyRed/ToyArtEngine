/**
 * Impostors on a real GPU (REN-39, §13): the baker fills every atlas cell; a card covers about the
 * pixels its meshes cover from two different directions (so the card is upright and shows the
 * right view), also from an atlas read back into the Generation Cache and uploaded again; at fade
 * 0.5 the card's dither covers about half of it and the mesh's fade mask the other half; a batched
 * owner (M23 §4.4) dithers through its instance's `ownerState` and draws nothing when hidden. Runs
 * the WebGPU backend in Deno through wgpu; ignored without an adapter.
 *
 * @module
 */

import { assert } from "@std/assert";
import { IMPOSTOR_GRID } from "../../impostors/impostor_views.ts";
import type { Any } from "../grass/grass_material.ts";
import { IMPOSTOR_FADE_USER_DATA, impostorFadeMask } from "../materials/impostor_fade_term.ts";
import type { MaterialTermContext } from "../materials/material_terms.ts";
import { collapseHidden, OWNER_STATE_ATTRIBUTE } from "../materials/owner_state_term.ts";
import { atlasCellRect, atlasSize, createImpostorAtlas } from "./impostor_atlas.ts";
import { bakeImpostor } from "./impostor_baker.ts";
import {
  createAtlasDataTexture,
  decodeImpostorEntry,
  encodeImpostorEntry,
} from "./impostor_cache.ts";
import {
  adapter,
  cameraAt,
  cardCoverage,
  coverage,
  createRig,
  overlapFrom,
  type Rig,
  sources,
  VIEW,
} from "./impostor_gpu_test_kit.ts";
import { readBackAtlas } from "./impostor_readback.ts";

const SIDE_LIGHT = { direction: { x: -0.3, y: -1, z: -0.2 }, color: 0xffffff, intensity: 2 };
const TOP_LIGHT = { direction: { x: 0, y: -1, z: 0 }, color: 0xffffff, intensity: 2 };

/** Runs `body` on a fresh rig and disposes its renderer. */
async function withRig(body: (rig: Rig) => Promise<void>): Promise<void> {
  const rig = await createRig();
  try {
    await body(rig);
  } finally {
    rig.renderer.dispose();
  }
}

Deno.test({
  name: "GPU: a baked Impostor fills every view; its card matches the meshes from two sides",
  ignore: adapter === null,
  fn: () =>
    withRig(async (rig) => {
      const { three, renderer } = rig;
      const meshes = sources(three);
      const atlas = createImpostorAtlas(three, VIEW);
      const bounds = bakeImpostor(
        three,
        renderer,
        meshes,
        { ...SIDE_LIGHT, ambient: 1 },
        atlas,
        VIEW,
      );
      assert(bounds !== null, "no bounds");
      const edge = atlasSize(VIEW);
      const atlasPixels: Uint8Array = await renderer.readRenderTargetPixelsAsync(
        atlas,
        0,
        0,
        edge,
        edge,
      );
      for (let cell = 0; cell < IMPOSTOR_GRID * IMPOSTOR_GRID; cell++) {
        const rect = atlasCellRect(cell, VIEW);
        let opaque = 0;
        for (let y = 0; y < VIEW; y++) {
          for (let x = 0; x < VIEW; x++) {
            if (atlasPixels[((rect.y + y) * edge + rect.x + x) * 4 + 3] > 128) opaque++;
          }
        }
        assert(opaque > VIEW * VIEW * 0.05, `cell ${cell}: ${opaque} opaque pixels`);
      }
      const fromFront = await overlapFrom(rig, meshes, bounds, atlas.texture, [0, 1.6, 9]);
      assert(fromFront > 0.6, `from +z the card and meshes overlap ${fromFront}`);
      const fromSide = await overlapFrom(rig, meshes, bounds, atlas.texture, [9, 2.4, 1]);
      assert(fromSide > 0.6, `from +x the card and meshes overlap ${fromSide}`);
      atlas.dispose();
    }),
});

Deno.test({
  name: "GPU: an atlas read back into the cache draws like the baked one",
  ignore: adapter === null,
  fn: () =>
    withRig(async (rig) => {
      const { three, renderer } = rig;
      const meshes = sources(three);
      const atlas = createImpostorAtlas(three, VIEW);
      const bounds = bakeImpostor(
        three,
        renderer,
        meshes,
        { ...SIDE_LIGHT, ambient: 1 },
        atlas,
        VIEW,
      )!;
      const pixels = await readBackAtlas(renderer, atlas, VIEW);
      const stored = encodeImpostorEntry({
        viewSize: VIEW,
        offset: { x: 0, y: 0, z: 0 },
        radius: bounds.radius,
        pixels,
      });
      const uploaded = createAtlasDataTexture(
        three,
        decodeImpostorEntry(stored, VIEW)!.pixels,
        VIEW,
      );
      // Pixel for pixel, the uploaded card covers what the baked card covers.
      const camera = cameraAt(three, [3, 2, 8], bounds.centre);
      const baked = await cardCoverage(rig, atlas.texture, bounds, camera, 1);
      const cached = await cardCoverage(rig, uploaded, bounds, camera, 1);
      let same = 0, either = 0;
      for (let i = 0; i < baked.length; i++) {
        if (baked[i] && cached[i]) same++;
        if (baked[i] || cached[i]) either++;
      }
      assert(either > 100 && same / either > 0.97, `${same} of ${either} pixels match`);
      atlas.dispose();
      const fromFront = await overlapFrom(rig, meshes, bounds, uploaded, [0, 1.6, 9]);
      assert(fromFront > 0.6, `from +z the cached card and meshes overlap ${fromFront}`);
      const fromSide = await overlapFrom(rig, meshes, bounds, uploaded, [9, 2.4, 1]);
      assert(fromSide > 0.6, `from +x the cached card and meshes overlap ${fromSide}`);
      uploaded.dispose();
    }),
});

Deno.test({
  name: "GPU: at fade 0.5 the card and the mesh each dither about half, never the same pixel",
  ignore: adapter === null,
  fn: () =>
    withRig(async (rig) => {
      const { three, renderer } = rig;
      const atlas = createImpostorAtlas(three, VIEW);
      const bounds = bakeImpostor(
        three,
        renderer,
        sources(three),
        { ...TOP_LIGHT, ambient: 1 },
        atlas,
        VIEW,
      )!;
      const camera = cameraAt(three, [0, 1.6, 9], { x: 0, y: 1, z: 0 });
      const count = (pixels: readonly boolean[]) => pixels.filter(Boolean).length;
      const fullCard = count(await cardCoverage(rig, atlas.texture, bounds, camera, 1));
      const card = await cardCoverage(rig, atlas.texture, bounds, camera, 0.5);
      assert(fullCard > 100, `full card covers ${fullCard}`);
      const halfCard = count(card);
      assert(halfCard > fullCard * 0.3 && halfCard < fullCard * 0.7, `${halfCard} of ${fullCard}`);

      // The mesh side: the generated graphs' fade mask, fed per object from userData.
      const context = {
        tsl: three.TSL,
        key: { kind: "generated" },
      } as unknown as MaterialTermContext;
      const scene = new three.Scene();
      for (const source of sources(three)) {
        source.material.maskNode = impostorFadeMask(context);
        scene.add(source);
      }
      const meshAt = async (fade: number) => {
        scene.traverse((object: Any) => object.userData[IMPOSTOR_FADE_USER_DATA] = fade);
        return await coverage(rig, scene, camera);
      };
      const wholeMesh = count(await meshAt(0));
      const mesh = await meshAt(0.5);
      const halfMesh = count(mesh);
      assert(
        halfMesh > wholeMesh * 0.3 && halfMesh < wholeMesh * 0.7,
        `${halfMesh} of ${wholeMesh}`,
      );
      let both = 0;
      for (let i = 0; i < mesh.length; i++) if (mesh[i] && card[i]) both++;
      assert(both < halfMesh * 0.05, `${both} of ${halfMesh} mesh pixels also drawn by the card`);
      atlas.dispose();
    }),
});

Deno.test({
  name: "GPU: a batched owner at fade 0.5 dithers about half; hidden it draws nothing (M23 §4.4)",
  ignore: adapter === null,
  fn: () =>
    withRig(async (rig) => {
      const { three, renderer } = rig;
      const T = three.TSL;
      const geometry = new three.ConeGeometry(0.5, 2, 16);
      const state = new three.InstancedBufferAttribute(new Float32Array(2), 2);
      geometry.setAttribute(OWNER_STATE_ATTRIBUTE, state);
      const material = new three.MeshBasicNodeMaterial();
      material.colorNode = T.vec3(1, 0.2, 0.1);
      const context = { tsl: T, key: { kind: "generatedInstanced" } };
      material.maskNode = impostorFadeMask(context as unknown as MaterialTermContext);
      material.positionNode = collapseHidden(T, T.positionLocal, T.vec3(0, 0, 0));
      const mesh = new three.InstancedMesh(geometry, material, 1);
      mesh.position.set(0, 1, 0);
      const scene = new three.Scene();
      scene.add(mesh);
      const camera = cameraAt(three, [0, 1.6, 9], { x: 0, y: 1, z: 0 });
      const count = (pixels: readonly boolean[]) => pixels.filter(Boolean).length;
      const drawn = async (fade: number, hidden: number) => {
        state.array[0] = fade;
        state.array[1] = hidden;
        state.needsUpdate = true;
        return count(await coverage(rig, scene, camera));
      };
      const whole = await drawn(0, 0);
      assert(whole > 100, `the whole owner covers ${whole}`);
      const programs = renderer.info.memory.programs;
      const half = await drawn(0.5, 0);
      assert(half > whole * 0.3 && half < whole * 0.7, `${half} of ${whole}`);
      assert((await drawn(0, 1)) === 0, "a hidden owner draws no pixel");
      assert((await drawn(0, 0)) === whole, "shown again");
      assert(renderer.info.memory.programs === programs, "fade and hide build no pipeline");
      geometry.dispose();
    }),
});
