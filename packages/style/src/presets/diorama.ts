/**
 * The Diorama Style Preset: the top-down toy-world look (docs/art-style/diorama.md).
 *
 * Values come from diorama.md first, then from principles.md (shared defaults). Where neither gives
 * a value, a neutral value carries a `TODO(STY-02)` comment; STY-02 (M03) tunes those sections.
 *
 * @module
 */

import { deepFreeze } from "../deep_freeze.ts";
import type { StylePreset } from "../style_preset.ts";

/**
 * Complete Diorama preset. Sections render reads (palette, lighting, shading, materials, rim, camera)
 * use diorama.md values; others use documented defaults until STY-02 (M03).
 *
 * Deeply frozen: copy it (or use `resolveStyle`) to derive a variant.
 */
export const dioramaPreset: Readonly<StylePreset> = deepFreeze<StylePreset>({
  id: "diorama",
  version: 1,

  // diorama.md "Palette": every slot of the palette table, in table order.
  palette: {
    slots: {
      // Neutrals
      "cream": "#F6EBD9",
      "warm-paper": "#EFE0C8",
      "warm-gray": "#B8A99A",
      "ink": "#3B3552",
      // Foliage
      "felt-grass-light": "#A6D96F",
      "felt-grass": "#76C255",
      "grass-shade": "#3F8F5A",
      "canopy-light": "#8FD16F",
      "canopy": "#5DB462",
      "canopy-dark": "#2F7D5C",
      // Earth
      "sand-path": "#E8C994",
      "soil": "#C98F5E",
      "clay-red": "#B5674A",
      "cliff-stone": "#CFC2B0",
      "pebble-blue-gray": "#A9B4BF",
      // Wood
      "light-wood": "#E3B07A",
      "wood": "#C47F4A",
      "dark-wood": "#8A5236",
      // Water
      "water-shallow": "#7BE6D8",
      "water": "#2EC4C6",
      "water-deep": "#1A8FA8",
      "foam": "#F2FDF9",
      // Accents
      "coral": "#FF7B6B",
      "tomato": "#E8553F",
      "sunflower": "#FFC93C",
      "sky-blue": "#6CB8F0",
      "lavender": "#B49CF0",
      "bubblegum": "#FF9EC4",
      "mint": "#8EE6C1",
      // Gameplay (reserved, principles.md §3.5)
      "hero-primary": "#3E6FD0",
      "hero-accent": "#FF7B6B",
      "collectible": "#FFC93C",
      "hazard": "#4E1A5C",
      "hazard-stripe": "#F6EBD9",
      // Light and shadow
      "shadow-tint": "#5A5B9E",
      "ao-tint": "#6B5A8E",
      "sky": "#CFE4FF",
      "horizon": "#DCEAF8",
      "bounce": "#E9D3B4",
    },
    ink: "#3B3552",
    shadowTint: "#5A5B9E",
    aoTint: "#6B5A8E",
    sky: "#CFE4FF",
    horizon: "#DCEAF8",
    bounce: "#E9D3B4",
  },

  // diorama.md "Lighting" (noon) and principles.md §4.
  lighting: {
    key: { color: "#FFF0D9", intensity: 2.2, elevationDeg: 55, azimuthDeg: 35, space: "camera" },
    hemisphere: { sky: "#CFE4FF", ground: "#E9D3B4", intensity: 1.0 },
    ambient: { color: "#F2E8FF", intensity: 0.15 },
    shadows: {
      enabled: true,
      strength: 0.45,
      minBrightness: 0.58,
      softnessTexels: 3,
      aoStrength: 0.65,
    },
  },

  // diorama.md "Lighting" (soft, wrap 0.30, no bands); specular and gradient from principles.md §5/§6.
  shading: {
    mode: "soft",
    wrap: 0.3,
    specular: { threshold: 0.92, softness: 0.04, intensity: 0.25 },
    gradient: { top: 0.06, bottom: -0.1, hueShiftDeg: 8 },
  },

  // principles.md §5: the middle of each roughness range plus the family's wrap, sheen and
  // clearcoat. diorama.md overrides vinyl (roughness 0.40), felt (sheen 0.8) and gelWater
  // (roughness 0.08, transmission 0.35). Micro detail arrives with STY-08.
  materials: {
    vinyl: {
      roughness: 0.4,
      metalness: 0,
      // TODO(STY-02): principles.md says "base lightened" without an amount.
      sheen: { amount: 0.2, roughness: 0.5, lighten: 0 },
      clearcoat: { amount: 0.25, roughness: 0.3 },
      wrap: 0.25,
    },
    glossyPlastic: {
      roughness: 0.25,
      metalness: 0,
      clearcoat: { amount: 0.6, roughness: 0.15 },
      wrap: 0.1,
    },
    clay: {
      roughness: 0.825,
      metalness: 0,
      sheen: { amount: 0.15, roughness: 0.8, lighten: 0 },
      wrap: 0.4,
    },
    felt: {
      roughness: 0.95,
      metalness: 0,
      sheen: { amount: 0.8, roughness: 0.6, lighten: 0.3 },
      wrap: 0.35,
    },
    wood: {
      roughness: 0.5,
      metalness: 0,
      clearcoat: { amount: 0.35, roughness: 0.25 },
      wrap: 0.1,
    },
    ceramic: {
      roughness: 0.225,
      metalness: 0,
      clearcoat: { amount: 0.8, roughness: 0.1 },
      wrap: 0.05,
    },
    fabric: {
      roughness: 0.9,
      metalness: 0,
      sheen: { amount: 0.4, roughness: 0.5, lighten: 0.2 },
      wrap: 0.3,
    },
    paper: { roughness: 0.9, metalness: 0, wrap: 0.2 },
    gelWater: {
      roughness: 0.08,
      metalness: 0,
      clearcoat: { amount: 1.0, roughness: 0.05 },
      transmission: 0.35,
    },
    collectible: {
      roughness: 0.15,
      metalness: 0,
      clearcoat: { amount: 1.0, roughness: 0.05 },
      wrap: 0.05,
    },
    emissive: { roughness: 0.5, metalness: 0 },
  },

  // diorama.md "Tilt-shift and post FX" (outlines row); darken/chroma/hue from principles.md §7.
  outline: {
    enabled: true,
    targets: ["characters", "interactive", "collectibles", "hazards"],
    widthPx: 1.25,
    opacity: 0.6,
    darken: 0.45,
    chroma: 1.1,
    hueDeg: 280,
  },

  // diorama.md "Tilt-shift and post FX" (rim row).
  rim: { power: 3.0, intensity: 0.35, color: "#EAF4FF" },

  // diorama.md "Tilt-shift and post FX".
  post: {
    ao: { enabled: true, radius: 0.6, intensity: 0.65 },
    bloom: { enabled: true, threshold: 0.9, strength: 0.22, radius: 0.55 },
    dof: {
      mode: "tiltShift",
      focus: "screen",
      center: 0.5,
      band: 0.14,
      falloff: 0.3,
      maxBlurPx: 7,
      highlightBoost: 1.15,
    },
    grade: {
      saturation: 1.06,
      contrast: 1.02,
      lift: "#F4EEFF",
      liftAmount: 0.03,
      gain: "#FFF6E8",
      gainAmount: 0.05,
    },
    vignette: { intensity: 0.28, smoothness: 0.55, color: "#3B3552" },
    grain: 0.025,
  },

  // diorama.md "Camera".
  camera: {
    projection: "perspective",
    pitchDeg: 52,
    yawDeg: 0,
    rollDeg: 0,
    fovDeg: 22,
    distance: 28,
    lookAhead: 1.2,
    follow: { stiffness: 120, damping: 20, mass: 1 },
    near: 1,
    far: 120,
    deadZone: { width: 1.0, depth: 0.6 },
    targetHeight: 0.5,
  },

  // diorama.md "Characters" (exaggeration 0.6, clamp 0.8–1.2); springs and idle from principles.md §9.
  animation: {
    exaggeration: 0.6,
    squashClamp: [0.8, 1.2],
    springs: {
      bouncy: { stiffness: 400, damping: 18, mass: 1 },
      snappy: { stiffness: 600, damping: 32, mass: 1 },
      soft: { stiffness: 120, damping: 20, mass: 1 },
    },
    idle: { breathScale: 0.025, breathPeriodS: [2.5, 4.0], swayDeg: [2, 5] },
  },

  // Diorama has no living props (a Storybook feature); blink interval from principles.md §9.4.
  living: {
    faces: false,
    blinkIntervalS: [2, 6],
    // TODO(STY-02): neither diorama.md nor principles.md gives beat bop values for Diorama.
    beatBop: { enabled: false, squash: 0, fallbackBpm: 0 },
    awakenTags: [],
  },

  // principles.md §10: particle colors from the palette accents; smoke and dust use cream.
  vfx: {
    // TODO(STY-02): no documented scales yet; 1 leaves the VFX presets unchanged.
    gravityScale: 1,
    sizeScale: 1,
    countScale: 1,
    palette: ["coral", "tomato", "sunflower", "sky-blue", "lavender", "bubblegum", "mint", "cream"],
  },

  // audio-style.md "Per-preset audio defaults".
  audio: {
    reverb: { decayS: 0.9, wet: 0.14 },
    buses: { music: 0, sfx: 0, ui: 0, ambience: 0 },
    musicStyle: "cozy-village",
  },

  // principles.md §11.1 tokens; colors from the diorama.md UI color table.
  ui: {
    radius: { s: 10, m: 16, l: 24 },
    borderWidth: 3,
    depth: 4,
    fontDisplay: '"Fredoka", "Baloo 2", system-ui, sans-serif',
    fontBody: '"Nunito", system-ui, sans-serif',
    colors: {
      "panel": "#FFF7EA",
      "border": "#A27650",
      "primary": "#FF7B6B",
      "on-primary": "#3B3552",
      "secondary": "#6CB8F0",
      "on-secondary": "#3B3552",
      "success": "#76C255",
      "warning": "#FFC93C",
      "danger": "#E8553F",
      "text": "#3B3552",
      "focus": "#3E6FD0",
    },
  },
});
