/**
 * @toyart/engine: the umbrella package a Game imports. Game code imports nothing else.
 *
 * Exposes {@link createGame} and {@link defineLevel} and re-exports the curated public API of the
 * other engine packages. Augment the type maps on this module:
 *
 * ```ts
 * declare module "@toyart/engine" {
 *   interface ComponentTypes {
 *     mover: ComponentData<typeof Mover>;
 *   }
 * }
 * ```
 *
 * `@toyart/editor` is never imported statically; it is loaded with a dynamic `import()`, and the
 * static import graph of this module never contains three.js.
 *
 * The binding API contract is docs/architecture/m01-runtime-api.md §8, with the M02 additions
 * (physics, Character Controllers, camera rigs, input feel, Level requests, replay) in
 * docs/architecture/m02-runtime-api.md §10 and the M03 additions (Style System, Quality Presets,
 * feel, Generators) in docs/architecture/m03-runtime-api.md §12.7.
 *
 * @example
 * ```ts
 * import { createGame } from "@toyart/engine";
 *
 * const game = createGame({ container: "#game", perspective: "topDown", style: "diorama" });
 * await game.start();
 * ```
 *
 * @module
 */

// engine
export { createGame } from "./src/create_game.ts";
export type { LevelContext, LevelDefinition } from "./src/level.ts";
export { defineLevel } from "./src/level.ts";
export type { BrowserGame, Game, GameState, HeadlessGame } from "./src/game.ts";
export type { BrowserGameOptions, HeadlessGameOptions } from "./src/game_options.ts";
export type { AutomationState, CaptureResult, ToyArtAutomation } from "./src/automation.ts";
export { engineInfo } from "./src/package_info.ts";
export { PlayerInput } from "./src/player_input.ts";
export { CameraZone } from "./src/glue/camera_zones.ts";
export type { LevelControl } from "./src/level_control.ts";
export type { ReplayOptions, ReplayResult } from "./src/replay.ts";
export { replayRecording } from "./src/replay.ts";

// core: everything in §3.13 except createSimulation and corePlugin, plus the M02 §3 additions
export type {
  AnySystemDefinition,
  BehaviorDefinition,
  BooleanField,
  ColorField,
  ColorRef,
  ComponentData,
  ComponentDefinition,
  ComponentName,
  ComponentTypes,
  DebugDraw,
  DeepPartial,
  Entity,
  EntityField,
  EntityId,
  EntityWith,
  EnumField,
  ErrorCode,
  ErrorTemplate,
  EventBus,
  EventData,
  EventDefinition,
  EventName,
  EventReader,
  EventTypes,
  FieldData,
  FieldDef,
  Fields,
  FieldsData,
  FloatingOrigin,
  FramePhase,
  FrameReport,
  FrameTime,
  HashWorldOptions,
  Hex,
  HexField,
  IntegerField,
  ListField,
  LiteralField,
  Logger,
  LogLevel,
  LogRecord,
  NumberField,
  ObjectField,
  OptionalField,
  PackageInfo,
  Perspective,
  PerspectiveState,
  Phase,
  Plugin,
  PluginContext,
  Quat,
  QuatField,
  Query,
  QuerySpec,
  QuerySpecs,
  RangeField,
  RecordField,
  RegisteredComponent,
  RegisteredSystem,
  RegistryView,
  ResourceData,
  ResourceDefinition,
  ResourceName,
  ResourceTypes,
  Seed,
  SeedPart,
  Simulation,
  SimulationOptions,
  SpawnData,
  SpringParams,
  StringField,
  SystemContext,
  SystemDefinition,
  SystemErrorPolicy,
  SystemEvents,
  SystemFunction,
  TickField,
  TickPhase,
  TickTime,
  TimeControl,
  Unit,
  Unsubscribe,
  ValidationProblem,
  VariantField,
  Vec2,
  Vec2Field,
  Vec3,
  Vec3Field,
  World,
} from "@toyart/core";
export {
  addLogSink,
  assertNever,
  captureLogs,
  clamp,
  copyData,
  coreErrors,
  coreInfo,
  createData,
  damp,
  defineBehavior,
  defineComponent,
  defineErrors,
  defineEvent,
  definePlugin,
  defineResource,
  defineSystem,
  degToRad,
  deriveSeed,
  didYouMean,
  equalsData,
  errorTemplate,
  field,
  formatDidYouMean,
  fromOriginRelative,
  getLogger,
  hashWorld,
  Hidden,
  inverseLerp,
  isToyArtError,
  lerp,
  mergeData,
  murmur3,
  Name,
  Parent,
  PERSPECTIVES,
  PHASES,
  quat,
  radToDeg,
  remap,
  SeededRandom,
  setLogLevel,
  springStep,
  timer,
  toOriginRelative,
  ToyArtError,
  Transform,
  validateData,
  vec2,
  vec3,
  wrapAngle,
} from "@toyart/core";
// easing moved to core in M03 (§2.1); one export each, unchanged names
export type { EaseName } from "@toyart/core";
export { ease, EASE_NAMES } from "@toyart/core";

// style
export type {
  AnimationFeel,
  DetailRecipeId,
  FogStyle,
  MaterialFamilyId,
  PaletteKey,
  ParallaxStyle,
  SkyStyle,
  StyleBlendSpec,
  StyleCheckIssue,
  StyleColor,
  StyleLayer,
  StyleLayerInfo,
  StyleLayerOptions,
  StyleOverride,
  StylePalette,
  StylePreset,
  StylePresetId,
  StyleRegistry,
  StyleSpec,
  StyleState,
  StyleTransition,
  StyleTransitionOptions,
} from "@toyart/style";
export {
  checkStylePreset,
  completeStylePreset,
  dioramaPreset,
  FAMILY_DETAIL_RECIPE,
  MATERIAL_FAMILIES,
  resolveColor,
  resolveStyleColor,
  resolveStyleSpec,
  SHARED_PALETTE_SLOTS,
  SHIPPED_PALETTES,
  storybookPreset,
  STYLE_LAYOUT,
  StyleAnchor,
  styleChannel,
  styleInfo,
  StyleOverrideComponent,
  StyleTransitionFinished,
  StyleZone,
  validateStylePreset,
} from "@toyart/style";

// input
export type {
  ActionName,
  AxisName,
  AxisValue,
  Binding,
  GameInput,
  HapticPattern,
  HapticPreset,
  Haptics,
  InjectOptions,
  Input,
  InputActions,
  InputAxes,
  InputDevice,
  InputOptions,
  InputRecording,
  KeyCode,
} from "@toyart/input";
export {
  defaultInputOptions,
  HAPTIC_PRESETS,
  INPUT_RECORDING_FORMAT,
  inputInfo,
  parseInputRecording,
} from "@toyart/input";

// animation
export type {
  CutoutAction,
  NumericPath,
  SquashKind,
  TweenData,
  TweenOptions,
  TweenTarget,
} from "@toyart/animation";
export {
  animationInfo,
  cancelTweens,
  CutoutMotion,
  FEEL_COMPONENT_NAMES,
  FeelPose,
  FollowThrough,
  IdleMotion,
  Jiggle,
  Lean,
  playCutout,
  Squash,
  squash,
  ToyLocomotion,
  tween,
  TweenFinished,
  Tweens,
  tweenSequence,
} from "@toyart/animation";

// physics: everything in M02 §4.10 except createPhysicsPlugin and physicsErrors
export type {
  CollisionLayer,
  CollisionLayers,
  ExplodeOptions,
  JumpPhysics,
  PhysicsOptions,
  PhysicsStats,
  PhysicsWorld,
  QueryOptions,
  QueryShape,
  RaycastHit,
  ShapeCastHit,
  TeleportOptions,
} from "@toyart/physics";
export {
  applyImpulse,
  applyKnockback,
  CHARACTER_DEFAULTS,
  CharacterController,
  CharacterIntent,
  CharacterJumped,
  CharacterLanded,
  CharacterState,
  Collider,
  ContactEnded,
  ContactImpact,
  ContactStarted,
  DEFAULT_COLLISION_LAYERS,
  DEFAULT_IGNORED_LAYER_PAIRS,
  defaultPhysicsOptions,
  explode,
  Joint,
  jumpPhysics,
  launchSpeedFor,
  physicsInfo,
  PlatformPath,
  RigidBody,
  samplePlatformPath,
  teleport,
  TriggerEntered,
  TriggerExited,
} from "@toyart/physics";

// render
export type {
  CameraRigName,
  CapturedPixels,
  CaptureOptions,
  FollowSettings,
  ParticlePreset,
  ParticlePresetName,
  QualityLevel,
  QualitySettings,
  ReadabilityRole,
  RenderEffects,
  Renderer,
  RendererPreference,
  RenderStats,
  ScreenRect,
} from "@toyart/render";
export {
  /** @deprecated Use usedCameraYawDeg (M03 §11.3); kept until M04. */
  activeCameraYawDeg,
  Camera,
  CAMERA_RIG_DEFAULTS,
  emitParticles,
  FeltTufts,
  Light,
  Mesh,
  PaperCutout,
  ParallaxLayer,
  PARTICLE_PRESET_NAMES,
  PARTICLE_PRESETS,
  ParticleBurst,
  ParticleEmitter,
  QUALITY_LEVELS,
  qualitySettings,
  Readability,
  renderInfo,
  resolveCameraRig,
  resolveFollowSettings,
  /** @deprecated Use selectUsedCamera (M03 §11.3); kept until M04. */
  selectActiveCamera,
  selectUsedCamera,
  usedCameraYawDeg,
} from "@toyart/render";

// procgen
export type { Generator, GeneratorRegistry } from "@toyart/procgen";
export { cutoutOutline, defineGenerator, scatterPoints } from "@toyart/procgen";

// The per-package *Info re-exports stay until the packages they describe have real APIs.
export { assetsInfo } from "@toyart/assets";
export { audioInfo } from "@toyart/audio";
export { netInfo } from "@toyart/net";
export { procgenInfo } from "@toyart/procgen";
export { uiInfo } from "@toyart/ui";
export { worldInfo } from "@toyart/world";
