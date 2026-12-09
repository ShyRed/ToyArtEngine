/**
 * Test helper (not exported by `mod.ts`): a recording stand-in for the TSL functions, the addon
 * effect factories and the three.js members the post, sky and fog graphs use. Every call returns a
 * node that remembers its operation and inputs, so tests can walk a built graph (stage order, which
 * stages exist, what feeds bloom) without a GPU.
 *
 * @module
 */

import type { ThreeModule } from "../three_types.ts";
import type { PostAddons, PostTsl } from "../three_types_post.ts";

/** A recorded node: its operation and inputs, plus any extra members a factory gave it. */
export interface RecordedNode {
  readonly op: string;
  readonly args: readonly unknown[];
  readonly extras: Record<string, unknown>;
}

const SWIZZLE = /^[xyzwrgba]{1,4}$/;
const RECORD = Symbol("record");

/** Creates a recorded node (a Proxy: swizzles and method calls record further nodes). */
export function recordedNode(
  op: string,
  args: readonly unknown[],
  extras: Record<string, unknown> = {},
): unknown {
  const record: RecordedNode = { op, args, extras };
  const proxy: unknown = new Proxy(record, {
    get(target, key) {
      if (key === RECORD) return target;
      if (key === "isNode") return true;
      if (key === "then") return undefined;
      if (typeof key === "string" && key in target.extras) return target.extras[key];
      if (typeof key === "string" && SWIZZLE.test(key)) return recordedNode(`.${key}`, [proxy]);
      if (typeof key === "symbol") return undefined;
      return (...callArgs: unknown[]) => recordedNode(key, [proxy, ...callArgs]);
    },
    set(target, key, value) {
      target.extras[String(key)] = value;
      return true;
    },
  });
  return proxy;
}

/** The record behind a recorded node, or undefined for anything else. */
export function recordOf(value: unknown): RecordedNode | undefined {
  if ((typeof value !== "object" && typeof value !== "function") || value === null) {
    return undefined;
  }
  return (value as Record<symbol, RecordedNode | undefined>)[RECORD];
}

/** Breadth-first depth (0 = root) of the first node whose op matches, or -1. */
export function depthOf(root: unknown, op: string | RegExp): number {
  const matches = (name: string) => typeof op === "string" ? name === op : op.test(name);
  let frontier: unknown[] = [root];
  const seen = new Set<RecordedNode>();
  for (let depth = 0; frontier.length > 0 && depth < 2000; depth++) {
    const next: unknown[] = [];
    for (const value of frontier) {
      const record = recordOf(value);
      if (record === undefined || seen.has(record)) continue;
      seen.add(record);
      if (matches(record.op)) return depth;
      next.push(...record.args, ...Object.values(record.extras));
    }
    frontier = next;
  }
  return -1;
}

/** Every recorded op name reachable from `root`. */
export function opsOf(root: unknown): Set<string> {
  const ops = new Set<string>();
  const stack: unknown[] = [root];
  const seen = new Set<RecordedNode>();
  while (stack.length > 0) {
    const record = recordOf(stack.pop());
    if (record === undefined || seen.has(record)) continue;
    seen.add(record);
    ops.add(record.op);
    stack.push(...record.args, ...Object.values(record.extras));
  }
  return ops;
}

/** A recording three module, TSL namespace and addons, plus what the graph builders did. */
export interface RecordingThree {
  readonly three: ThreeModule;
  readonly tsl: PostTsl;
  readonly addons: PostAddons;
  /** Names read from the TSL namespace (to prove `time`, `deltaTime`, `frameId` are never used). */
  readonly tslReads: Set<string>;
  /** Every `pass()` node created, with its options. */
  readonly passes: { readonly node: unknown; readonly options: unknown }[];
  /** Every `RenderPipeline` constructed. */
  readonly pipelines: {
    readonly outputNode: unknown;
    outputColorTransform: boolean;
    renders: number;
  }[];
}

/** Creates a recording three module (see the module doc). */
export function recordingThree(): RecordingThree {
  const tslReads = new Set<string>();
  const passes: RecordingThree["passes"][number][] = [];
  const pipelines: RecordingThree["pipelines"][number][] = [];
  const passNode = (scene: unknown, camera: unknown, options: unknown) => {
    const extras: Record<string, unknown> = { compiles: 0, mrt: null };
    const node = recordedNode("pass", [scene, camera], extras);
    extras.setMRT = (mrt: unknown) => {
      extras.mrt = mrt;
      return node;
    };
    extras.getTextureNode = (name = "output") => recordedNode(`texture:${name}`, [node]);
    extras.getViewZNode = () => recordedNode("viewZ", [node]);
    extras.setResolutionScale = () => node;
    extras.compileAsync = () => {
      extras.compiles = (extras.compiles as number) + 1;
      return Promise.resolve();
    };
    extras.dispose = () => {};
    passes.push({ node, options });
    return node;
  };
  const tsl = new Proxy({} as Record<string, unknown>, {
    get(_target, key) {
      if (typeof key !== "string") return undefined;
      tslReads.add(key);
      if (key === "pass") return passNode;
      if (key === "mrt") {
        return (outputs: Record<string, unknown>) => {
          const extras: Record<string, unknown> = { outputs, blendModes: {} };
          const node = recordedNode("mrt", Object.values(outputs), extras);
          extras.setBlendMode = (name: string, blend: unknown) => {
            (extras.blendModes as Record<string, unknown>)[name] = blend;
            return node;
          };
          return node;
        };
      }
      if (key === "uniform") {
        return (value: unknown) => {
          const extras: Record<string, unknown> = { value };
          const node = recordedNode("uniform", [], extras);
          extras.setName = (name: string) => {
            extras.name = name;
            return node;
          };
          extras.setGroup = () => node;
          return node;
        };
      }
      if (
        /^(output|emissive|normalView|positionWorld|positionView|positionWorldDirection|screenUV|screenCoordinate|screenSize)$/
          .test(key)
      ) {
        return recordedNode(key, []);
      }
      return (...args: unknown[]) => recordedNode(key, args);
    },
  }) as unknown as PostTsl;
  const addons: PostAddons = {
    ao: (depth, normal, camera) => {
      const extras: Record<string, unknown> = {
        resolutionScale: 1,
        useTemporalFiltering: true,
        radius: { value: 0.25 },
        samples: { value: 16 },
        dispose: () => {},
      };
      const node = recordedNode("ao", [depth, normal, camera], extras);
      extras.getTextureNode = () => recordedNode("texture:ao", [node]);
      return node as ReturnType<PostAddons["ao"]>;
    },
    bloom: (input, strength, radius, threshold) => {
      const extras: Record<string, unknown> = { resolutionScale: 0.5, dispose: () => {} };
      const node = recordedNode("bloom", [input, strength, radius, threshold], extras);
      extras.setResolutionScale = (scale: number) => {
        extras.resolutionScale = scale;
        return node;
      };
      return node as ReturnType<PostAddons["bloom"]>;
    },
    gaussianBlur: (input, direction, sigma, options) =>
      recordedNode("gaussianBlur", [input, direction], {
        sigma,
        resolutionScale: options?.resolutionScale ?? 1,
        dispose: () => {},
      }) as ReturnType<PostAddons["gaussianBlur"]>,
    fxaa: (input) => recordedNode("fxaa", [input]) as ReturnType<PostAddons["fxaa"]>,
    smaa: (input) =>
      recordedNode("smaa", [input], { dispose: () => {} }) as ReturnType<PostAddons["smaa"]>,
  };
  class Color {
    r = 1;
    g = 1;
    b = 1;
  }
  class Vector3 {
    constructor(public x = 0, public y = 0, public z = 0) {}
  }
  class RenderPipeline {
    outputColorTransform = true;
    needsUpdate = true;
    renders = 0;
    constructor(_renderer: unknown, public outputNode: unknown) {
      pipelines.push(this);
    }
    render() {
      this.renders++;
    }
    dispose() {}
  }
  const three = {
    TSL: tsl,
    Color,
    Vector3,
    RenderPipeline,
    BlendMode: class {
      constructor(public blending: number) {}
    },
    MaterialBlending: 6,
    NoToneMapping: 0,
    SRGBColorSpace: "srgb",
    LinearSRGBColorSpace: "srgb-linear",
  } as unknown as ThreeModule;
  return { three, tsl, addons, tslReads, passes, pipelines };
}
