/**
 * A fake renderer for the pass counter's tests: an `Info` that counts exactly as three 0.187's
 * `Info.update` does, a `render(scene)` that runs the scene's `draw` callback (which may render
 * nested scenes, as `ShadowNode.renderShadow` does inside the main render), and a backend `draw`
 * that calls `info.update` once, as both three backends do. Not a test file.
 *
 * @module
 */

import type { CountedObject, PassCountedRenderer } from "./render_pass_counter.ts";

/** A fake scene: `draw` runs inside its render call. */
export interface FakeScene extends CountedObject {
  name: string;
  readonly userData: Record<string, unknown>;
  draw(renderer: FakeRenderer): void;
}

/** three 0.187 `Info` (the render counts). */
export class FakeInfo {
  readonly render = { drawCalls: 0, triangles: 0, points: 0, lines: 0 };

  update(object: CountedObject, count: number, instanceCount: number): void {
    this.render.drawCalls++;
    if (object.isMesh === true || object.isSprite === true) {
      this.render.triangles += instanceCount * (count / 3);
    } else {
      this.render.lines += instanceCount * (count / 2);
    }
  }

  reset(): void {
    this.render.drawCalls = 0;
    this.render.triangles = 0;
    this.render.points = 0;
    this.render.lines = 0;
  }
}

/** The fake renderer. */
export class FakeRenderer implements PassCountedRenderer {
  readonly info = new FakeInfo();
  readonly backend = {
    draw(renderObject: FakeRenderObject, info: FakeInfo): void {
      info.update(renderObject.object, renderObject.count, renderObject.instances);
    },
  };

  render(scene: CountedObject, _camera: unknown): void {
    (scene as FakeScene).draw(this);
  }

  /** One draw of `object` with `count` vertices (indices) and `instances` instances. */
  drawObject(object: CountedObject, count: number, instances = 1, material?: unknown): void {
    const renderObject: FakeRenderObject = {
      object,
      material: material ?? object.material,
      count,
      instances,
    };
    this.backend.draw(renderObject, this.info);
  }
}

/** What the fake backend draws. */
export interface FakeRenderObject {
  readonly object: CountedObject;
  readonly material?: unknown;
  readonly count: number;
  readonly instances: number;
}

/** A fake scene named `name` whose render runs `draw`. */
export function fakeScene(name: string, draw: (renderer: FakeRenderer) => void): FakeScene {
  return { name, userData: {}, draw };
}

/** A mesh with its own material. */
export function fakeMesh(material: object = {}, userData: Record<string, unknown> = {}) {
  return { isMesh: true, material, userData } satisfies CountedObject;
}
