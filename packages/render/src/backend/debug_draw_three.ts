/**
 * Draws the core DebugDraw buffers as three.js lines and labels (REN-26).
 *
 * Core records shapes as flat line segments and labels (`debugDraw.buffers`); this file copies the
 * Tick and Frame buffers into one preallocated `LineSegments` geometry each Frame (relative to the
 * Floating Origin) and shows labels as pooled sprites. Colors are palette slot ids or Hex, resolved
 * once per distinct value. Nothing is drawn while debug drawing is off.
 *
 * @module
 */

import type { ColorRef, DebugDraw, Vec3 } from "@toyart/core";
import type { StylePreset } from "@toyart/style";
import type { ColorResolver } from "./color_resolver.ts";
import { placeObject } from "./render_sync.ts";
import type {
  BufferAttribute,
  Color,
  LineSegments,
  Object3D,
  Sprite,
  SpriteMaterial,
  Texture,
  ThreeModule,
} from "./three_types.ts";

type DebugDrawBuffer = DebugDraw["buffers"]["tick"];

/** Color of shapes drawn without one. */
const DEFAULT_DEBUG_COLOR = "#FFD400";
/** Segments both lifetime buffers can hold together (8192 each, §3.11). */
const SEGMENT_CAPACITY = 2 * 8192;
/** Labels both lifetime buffers can hold together (256 each). */
const LABEL_CAPACITY = 2 * 256;
/** World height of a label sprite, meters. */
const LABEL_HEIGHT = 0.35;
/** Label textures kept; past this the least recently used one is disposed. */
const MAX_LABEL_TEXTURES = 512;

interface LabelTexture {
  readonly texture: Texture;
  readonly aspect: number;
}

/** The debug draw layer of one backend. */
export class DebugDrawLayer {
  readonly #three: ThreeModule;
  readonly #colors: ColorResolver;
  readonly #group: Object3D;
  readonly #lines: LineSegments;
  readonly #positions: BufferAttribute;
  readonly #lineColors: BufferAttribute;
  readonly #sprites: Sprite[] = [];
  /** Per sprite: the text and color its texture shows, so unchanged labels skip the lookup. */
  readonly #spriteTexts: (string | undefined)[] = [];
  readonly #spriteColors: (ColorRef | undefined)[] = [];
  /** Label textures by `color|text`, least recently used first. */
  readonly #textures = new Map<string, LabelTexture>();
  readonly #colorCache = new Map<string, Color>();
  readonly #defaultColor: Color;
  readonly #labelPosition: Vec3 = { x: 0, y: 0, z: 0 };
  #styleVersion = -1;

  constructor(three: ThreeModule, scene: Object3D, colors: ColorResolver) {
    this.#three = three;
    this.#colors = colors;
    this.#group = new three.Group();
    this.#group.name = "toyart:debugDraw";
    this.#group.visible = false;

    const geometry = new three.BufferGeometry();
    this.#positions = new three.Float32BufferAttribute(new Float32Array(SEGMENT_CAPACITY * 6), 3)
      .setUsage(three.DynamicDrawUsage);
    this.#lineColors = new three.Float32BufferAttribute(new Float32Array(SEGMENT_CAPACITY * 6), 3)
      .setUsage(three.DynamicDrawUsage);
    geometry.setAttribute("position", this.#positions);
    geometry.setAttribute("color", this.#lineColors);
    geometry.setDrawRange(0, 0);
    const material = new three.LineBasicNodeMaterial();
    material.vertexColors = true;
    material.depthTest = false;
    material.depthWrite = false;
    material.toneMapped = false;
    material.transparent = true;
    this.#lines = new three.LineSegments(geometry, material);
    this.#lines.frustumCulled = false;
    this.#lines.renderOrder = 1000;
    this.#lines.name = "toyart:debugLines";
    this.#group.add(this.#lines);
    this.#defaultColor = new three.Color(DEFAULT_DEBUG_COLOR);
    scene.add(this.#group);
  }

  /** Copies this Frame's debug shapes into the scene (before `renderer.render`). */
  update(
    debugDraw: DebugDraw,
    style: Readonly<StylePreset>,
    styleVersion: number,
    origin: Readonly<Vec3>,
  ): void {
    this.#group.visible = debugDraw.enabled;
    if (!debugDraw.enabled) return;
    if (styleVersion !== this.#styleVersion) {
      this.#styleVersion = styleVersion;
      this.#colorCache.clear();
      this.#clearLabelTextures(); // palette slots may resolve to other colors now
    }
    let segment = 0;
    segment = this.#copySegments(debugDraw.buffers.tick, segment, style, origin);
    segment = this.#copySegments(debugDraw.buffers.frame, segment, style, origin);
    this.#lines.geometry.setDrawRange(0, segment * 2);
    this.#lines.visible = segment > 0;
    if (segment > 0) {
      // Upload only the segments written this Frame, not the whole 16384-segment buffers.
      for (const attribute of [this.#positions, this.#lineColors]) {
        attribute.clearUpdateRanges();
        attribute.addUpdateRange(0, segment * 6);
        attribute.needsUpdate = true;
      }
    }

    let label = 0;
    label = this.#placeLabels(debugDraw.buffers.tick, label, style, origin);
    label = this.#placeLabels(debugDraw.buffers.frame, label, style, origin);
    for (let index = label; index < this.#sprites.length; index++) {
      this.#sprites[index].visible = false;
    }
  }

  /** Disposes the geometry, materials and label textures. */
  dispose(): void {
    this.#group.removeFromParent();
    this.#lines.geometry.dispose();
    this.#lines.material.dispose();
    for (const sprite of this.#sprites) sprite.material.dispose();
    this.#clearLabelTextures();
  }

  /** Dispose every label texture and forget which sprite shows what. */
  #clearLabelTextures(): void {
    for (const entry of this.#textures.values()) entry.texture.dispose();
    this.#textures.clear();
    this.#spriteTexts.length = 0;
    this.#spriteColors.length = 0;
  }

  #color(style: Readonly<StylePreset>, color: ColorRef | undefined): Color {
    if (color === undefined) return this.#defaultColor;
    let resolved = this.#colorCache.get(color);
    if (resolved === undefined) {
      resolved = new this.#three.Color(this.#colors.resolve(style, color));
      this.#colorCache.set(color, resolved);
    }
    return resolved;
  }

  #copySegments(
    buffer: DebugDrawBuffer,
    start: number,
    style: Readonly<StylePreset>,
    origin: Readonly<Vec3>,
  ): number {
    const positions = this.#positions.array;
    const colors = this.#lineColors.array;
    const source = buffer.segmentPositions;
    let segment = start;
    for (let index = 0; index < buffer.segmentCount && segment < SEGMENT_CAPACITY; index++) {
      const from = index * 6;
      const to = segment * 6;
      positions[to] = source[from] - origin.x;
      positions[to + 1] = source[from + 1] - origin.y;
      positions[to + 2] = source[from + 2] - origin.z;
      positions[to + 3] = source[from + 3] - origin.x;
      positions[to + 4] = source[from + 4] - origin.y;
      positions[to + 5] = source[from + 5] - origin.z;
      const color = this.#color(style, buffer.segmentColors[index]);
      colors[to] = colors[to + 3] = color.r;
      colors[to + 1] = colors[to + 4] = color.g;
      colors[to + 2] = colors[to + 5] = color.b;
      segment++;
    }
    return segment;
  }

  #placeLabels(
    buffer: DebugDrawBuffer,
    start: number,
    style: Readonly<StylePreset>,
    origin: Readonly<Vec3>,
  ): number {
    let label = start;
    for (let index = 0; index < buffer.labelCount && label < LABEL_CAPACITY; index++) {
      const sprite = this.#sprite(label);
      const text = buffer.labelTexts[index];
      const color = buffer.labelColors[index];
      if (this.#spriteTexts[label] !== text || this.#spriteColors[label] !== color) {
        const texture = this.#labelTexture(style, text, color);
        // The node material reads `map` through a reference node: swapping one texture for another
        // needs no rebuild, only going from no map to a map does.
        if (sprite.material.map === null) sprite.material.needsUpdate = true;
        sprite.material.map = texture.texture;
        sprite.scale.set(LABEL_HEIGHT * texture.aspect, LABEL_HEIGHT, 1);
        this.#spriteTexts[label] = text;
        this.#spriteColors[label] = color;
      }
      const positions = buffer.labelPositions;
      this.#labelPosition.x = positions[index * 3];
      this.#labelPosition.y = positions[index * 3 + 1];
      this.#labelPosition.z = positions[index * 3 + 2];
      placeObject(sprite, this.#labelPosition, origin);
      sprite.visible = true;
      label++;
    }
    return label;
  }

  #sprite(index: number): Sprite {
    let sprite = this.#sprites[index];
    if (sprite === undefined) {
      const material: SpriteMaterial = new this.#three.SpriteNodeMaterial();
      material.depthTest = false;
      material.depthWrite = false;
      material.transparent = true;
      material.toneMapped = false;
      material.sizeAttenuation = true;
      sprite = new this.#three.Sprite(material);
      sprite.renderOrder = 1001;
      sprite.center.y = 0;
      this.#sprites[index] = sprite;
      this.#group.add(sprite);
    }
    return sprite;
  }

  #labelTexture(
    style: Readonly<StylePreset>,
    text: string,
    color: ColorRef | undefined,
  ): LabelTexture {
    const key = `${color ?? ""}|${text}`;
    let entry = this.#textures.get(key);
    if (entry !== undefined) {
      this.#textures.delete(key); // most recently used goes last
      this.#textures.set(key, entry);
      return entry;
    }
    if (this.#textures.size >= MAX_LABEL_TEXTURES) this.#evictOldestTexture();
    const hex = color === undefined ? DEFAULT_DEBUG_COLOR : this.#colors.resolve(style, color);
    entry = drawLabel(this.#three, text, hex);
    this.#textures.set(key, entry);
    return entry;
  }

  /**
   * Dispose the least recently used label texture. A sprite still showing it looks its label up
   * again next Frame instead of drawing a disposed texture.
   */
  #evictOldestTexture(): void {
    const oldest = this.#textures.entries().next();
    if (oldest.done === true) return;
    const [key, entry] = oldest.value;
    this.#textures.delete(key);
    entry.texture.dispose();
    for (let index = 0; index < this.#sprites.length; index++) {
      if (this.#sprites[index].material.map === entry.texture) this.#spriteTexts[index] = undefined;
    }
  }
}

/** Renders one label into a canvas texture (dark outline for contrast on any background). */
function drawLabel(three: ThreeModule, text: string, hex: string): LabelTexture {
  const fontPx = 48;
  const padding = 8;
  const canvas = document.createElement("canvas");
  const measure = canvas.getContext("2d");
  const font = `600 ${fontPx}px system-ui, sans-serif`;
  let width = fontPx * Math.max(text.length, 1) * 0.6;
  if (measure !== null) {
    measure.font = font;
    width = measure.measureText(text).width;
  }
  canvas.width = Math.max(1, Math.ceil(width + padding * 2));
  canvas.height = fontPx + padding * 2;
  const context = canvas.getContext("2d");
  if (context !== null) {
    context.font = font;
    context.textBaseline = "middle";
    context.lineWidth = 8;
    context.strokeStyle = "rgba(20, 16, 32, 0.85)";
    context.strokeText(text, padding, canvas.height / 2);
    context.fillStyle = hex;
    context.fillText(text, padding, canvas.height / 2);
  }
  const texture = new three.CanvasTexture(canvas);
  texture.colorSpace = three.SRGBColorSpace;
  return { texture, aspect: canvas.width / canvas.height };
}
