# 0018. Supported import formats and 3D-first representation

- Status: Accepted
- Date: 2026-11-27

## Context

Game Developers want to import premade art and audio as well as use procedural content. Supporting many
formats multiplies loader code and testing. The toy art look is volumetric; flat elements are still
useful for props, backgrounds and effects.

## Decision

- **Meshes:** glTF 2.0 / GLB only, including skinned meshes and animations, with Meshopt and Draco
  compression.
- **Textures:** PNG, JPG, WebP, KTX2 (Basis Universal).
- **Audio:** OGG, MP3, WAV.
- **Music:** audio files, or **MIDI** played through the procedural synth (so it takes on the toy audio feel).
- **Not supported:** FBX, OBJ (convert to glTF), pixel-art sprite sheets.
- **Representation:** primarily **3D models** (imported or procedural). **Paper Cutouts** (flat textured
  cards with edge thickness and outline) are a first-class but secondary renderable for props,
  side-scroller background layers and effects. There is no pixel-art sprite pipeline.

## Consequences

Positive:

- Small, well-tested loader surface; glTF is the standard for the web and three.js.
- MIDI + synth keeps imported music stylistically consistent and tiny to download.

Negative:

- Developers with FBX/OBJ assets need a conversion step (for example via a DCC tool's glTF exporter).
- Purely 2D pixel-art games are out of scope.

## Alternatives considered

- **Support FBX/OBJ directly.** Common in asset stores, but larger, inconsistent loaders.
- **A sprite pipeline for 2D games.** Would split the renderer and the art style.
- **Audio only (no MIDI).** Simpler, but loses the synth's style consistency and tiny file size.
