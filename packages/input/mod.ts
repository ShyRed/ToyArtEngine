/**
 * @toyart/input: device-independent, action-based input for keyboard + mouse, gamepad and touch.
 *
 * - Named Actions (`jump`) and Axes (`move`) bound to physical controls (Bindings).
 * - The `input` Resource Systems read, Tick-latched so a Tick's input is deterministic.
 * - Injection (`press`, `setAxis`, ...) for tests, automation and AI agents.
 * - DOM device adapters that load only in browser Games.
 *
 * The binding API contract is docs/architecture/m01-runtime-api.md §5, with the M02 modifiers,
 * Tick device, haptics and recording/replay in docs/architecture/m02-runtime-api.md §9.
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
export type { Binding, KeyCode } from "./src/bindings.ts";
export { bindingDimension, parseBinding } from "./src/bindings.ts";
export type { InputOptions } from "./src/default_bindings.ts";
export { defaultInputOptions } from "./src/default_bindings.ts";
export type { GameInput, InjectOptions, Input, InputDevice } from "./src/input_state.ts";
export { getGameInput } from "./src/input_state.ts";
export { createInputPlugin } from "./src/input_plugin.ts";
export type { DeviceTargets, EventTargetLike, GamepadLike } from "./src/devices/device_targets.ts";
export { attachDevices } from "./src/devices/attach_devices.ts";
export type { HapticPattern, HapticPreset, Haptics } from "./src/haptics.ts";
export { HAPTIC_PRESETS } from "./src/haptics.ts";
export type { InputRecording } from "./src/recording/input_recording.ts";
export { INPUT_RECORDING_FORMAT, parseInputRecording } from "./src/recording/input_recording.ts";
/** The input error catalog (TAE3xxx), for sibling engine packages and tools. */
export { inputErrors } from "./src/input_errors.ts";
export { inputInfo } from "./src/package_info.ts";
