/**
 * @toyart/input: device-independent, action-based input for keyboard + mouse, gamepad and touch.
 *
 * - Named Actions (`jump`) and Axes (`move`) bound to physical controls (Bindings).
 * - The `input` Resource Systems read, Tick-latched so a Tick's input is deterministic.
 * - Injection (`press`, `setAxis`, ...) for tests, automation and AI agents.
 * - DOM device adapters that load only in browser Games.
 *
 * - Binding Contexts, rebinding, Binding Presets, control capture and the Active Device (M05).
 * - Keyboard Bindings with modifier prefixes, `matchesShortcut` and the editor Actions (M08).
 *
 * The binding API contract is docs/architecture/m01-runtime-api.md §5, with the M02 modifiers,
 * Tick device, haptics and recording/replay in docs/architecture/m02-runtime-api.md §9 and the M05
 * additions in docs/architecture/m05-runtime-api.md §8 and the M08 ones in
 * docs/architecture/m08-runtime-api.md §16, and the M20 Local Players in
 * docs/architecture/m20-runtime-api.md §3–§7, and the M18 Touch Layouts and touch bindings in
 * docs/architecture/m18-runtime-api.md §12.
 *
 * @module
 */

export type {
  ActionName,
  AxisName,
  AxisValue,
  InputActions,
  InputAxes,
} from "./src/input_names.ts";
export type { Binding, BindingDeviceKind, KeyCode } from "./src/bindings.ts";
export {
  bindingDevice,
  bindingDimension,
  formatBinding,
  parseBinding,
  parseBindingString,
} from "./src/bindings.ts";
export type { InputOptions } from "./src/default_bindings.ts";
export type {
  TouchButtonBinding,
  TouchControlDefinition,
  TouchControlKind,
  TouchControlOverride,
  TouchLayoutDefinition,
  TouchLayoutSettings,
  TouchRegion,
} from "./src/touch/touch_layout.ts";
export {
  DEFAULT_TOUCH_LAYOUT_SETTINGS,
  TOUCH_BUTTON_BINDINGS,
  TOUCH_CONTROL_KINDS,
  TOUCH_OPACITY_MAX,
  TOUCH_OPACITY_MIN,
  TOUCH_SCALE_MAX,
  TOUCH_SCALE_MIN,
  TOUCH_SETTING_STEP,
  TOUCH_SIZE_REM_MAX,
  TOUCH_SIZE_REM_MIN,
  validateTouchLayout,
} from "./src/touch/touch_layout.ts";
export { DEFAULT_TOUCH_LAYOUTS } from "./src/touch/default_touch_layouts.ts";
export {
  defaultInputOptions,
  EDITOR_ACTIONS,
  EDITOR_DEFAULT_BINDINGS,
} from "./src/default_bindings.ts";
export type { BindingContextDefinition } from "./src/contexts/context_definitions.ts";
export type { BindingContexts } from "./src/contexts/binding_contexts.ts";
export type {
  BindingConflict,
  BindingsControl,
  BindingTarget,
  RebindOptions,
  RebindResult,
} from "./src/bindings/bindings_control.ts";
export type { BindingPreset } from "./src/bindings/binding_presets.ts";
export { BINDING_PRESETS } from "./src/bindings/binding_presets.ts";
export type { CaptureOptions } from "./src/bindings/capture.ts";
export type {
  KeyEventLike,
  ModifiedKeyBinding,
  ShortcutModifier,
  ShortcutPrefix,
} from "./src/bindings/shortcut.ts";
export { matchesShortcut, SHORTCUT_MODIFIERS, shortcutLabel } from "./src/bindings/shortcut.ts";
export type { GameInput, InjectOptions, Input, InputDevice } from "./src/input_state.ts";
export { getGameInput } from "./src/input_state.ts";
export { createInputPlugin } from "./src/input_plugin.ts";
export type {
  DeviceTargets,
  EventTargetLike,
  GamepadLike,
  KeyboardScope,
} from "./src/devices/device_targets.ts";
export { isTextEntryTarget } from "./src/devices/device_targets.ts";
export { isEditableTarget } from "./src/devices/keyboard.ts";
export { attachDevices, attachSlot0Gamepads } from "./src/devices/attach_devices.ts";
export { touchControlsVisible } from "./src/devices/touch_visibility.ts";
export { axisScaleCell } from "./src/axis_scale.ts";
export type { HapticPattern, HapticPreset, Haptics } from "./src/haptics.ts";
export { HAPTIC_PRESETS } from "./src/haptics.ts";
export type { InputRecording } from "./src/recording/input_recording.ts";
export { INPUT_RECORDING_FORMAT, parseInputRecording } from "./src/recording/input_recording.ts";
export type {
  HapticPlayOptions,
  InputRecordingExpect,
  InputRecordingMeta,
  InputRecordingStream,
  LocalPlayer,
  LocalPlayerDevice,
  LocalPlayerDeviceLostEvent,
  LocalPlayerDeviceRestoredEvent,
  LocalPlayerDriver,
  LocalPlayerDriverOptions,
  LocalPlayerJoinedEvent,
  LocalPlayerLeftEvent,
  LocalPlayers,
  LocalPlayerSlot,
  LocalPlayerState,
  RecordedActions,
  RecordedAxes,
  RecordedDevices,
} from "./src/local/local_player_types.ts";
export { LOCAL_PLAYER_MAX } from "./src/local/local_player_types.ts";
/** The input error catalog (TAE3xxx), for sibling engine packages and tools. */
export { inputErrors } from "./src/input_errors.ts";
export { inputInfo } from "./src/package_info.ts";
