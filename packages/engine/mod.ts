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
 * The binding API contract is docs/architecture/m01-runtime-api.md §8.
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
export type { BrowserGameOptions, HeadlessGameOptions, Perspective } from "./src/game_options.ts";
export type { AutomationState, CaptureResult, ToyArtAutomation } from "./src/automation.ts";
export { engineInfo } from "./src/package_info.ts";

// core: everything in §3.13 except createSimulation and corePlugin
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
  Hidden,
  inverseLerp,
  isToyArtError,
  lerp,
  mergeData,
  murmur3,
  Name,
  Parent,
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

// style
export type {
  MaterialFamilyId,
  StyleOverride,
  StylePreset,
  StylePresetId,
  StyleState,
} from "@toyart/style";
export {
  dioramaPreset,
  MATERIAL_FAMILIES,
  resolveColor,
  styleInfo,
  validateStylePreset,
} from "@toyart/style";

// input
export type {
  ActionName,
  AxisName,
  AxisValue,
  Binding,
  GameInput,
  InjectOptions,
  Input,
  InputActions,
  InputAxes,
  InputOptions,
  KeyCode,
} from "@toyart/input";
export { defaultInputOptions, inputInfo } from "@toyart/input";

// animation
export type {
  EaseName,
  NumericPath,
  TweenData,
  TweenOptions,
  TweenTarget,
} from "@toyart/animation";
export {
  animationInfo,
  cancelTweens,
  ease,
  EASE_NAMES,
  tween,
  TweenFinished,
  Tweens,
  tweenSequence,
} from "@toyart/animation";

// render
export type {
  CapturedPixels,
  CaptureOptions,
  Renderer,
  RendererPreference,
  RenderStats,
} from "@toyart/render";
export { Camera, Light, Mesh, renderInfo } from "@toyart/render";

// The per-package *Info re-exports stay until the packages they describe have real APIs.
export { assetsInfo } from "@toyart/assets";
export { audioInfo } from "@toyart/audio";
export { netInfo } from "@toyart/net";
export { physicsInfo } from "@toyart/physics";
export { procgenInfo } from "@toyart/procgen";
export { uiInfo } from "@toyart/ui";
export { worldInfo } from "@toyart/world";
