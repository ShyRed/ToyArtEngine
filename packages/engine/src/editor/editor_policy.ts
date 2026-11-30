/**
 * The editor policy (M08 §3.1, EDT-14, PERF-09): who may open the in-game editor, decided from
 * `createGame({ editor })`, the build flags and, for "ship" in production builds, the Account's
 * roles. Pure functions, so `editor_policy_test.ts` covers every combination without a browser.
 *
 * @module
 */

import { engineErrors } from "../engine_errors.ts";
import { editorGateErrors } from "./editor_gate_errors.ts";

/**
 * Who may open the in-game editor (F1). "dev": dev builds and automation builds only. "ship": also
 * production builds made with `toyartVite({ editor: true })`; Edit Mode then needs the `editor` or
 * `admin` role. false: never.
 */
export type EditorPolicy = "dev" | "ship" | false;

/** The build facts the policy reads (from `build_flags.ts`; tests pass their own). */
export interface EditorBuildFlags {
  /** `import.meta.env.DEV !== false`. */
  readonly isDevBuild: boolean;
  /** Dev build or `VITE_TOYART_AUTOMATION=true`. */
  readonly devToolsAllowed: boolean;
  /** {@link devToolsAllowed} or `VITE_TOYART_EDITOR=true` (`editorInBuild()`). */
  readonly editorInBuild: boolean;
}

/**
 * What the policy allows in this build. `available`: F1 is installed and `open()` may load the
 * editor. `blocked`: the error `open()` raises when not available. `needsRole`: Edit Mode needs the
 * `editor` or `admin` role (policy "ship" in a production build).
 */
export type EditorGate =
  | { readonly available: true; readonly needsRole: boolean }
  | { readonly available: false; readonly blocked: "disabled" | "notInBuild" };

/** `createGame({ editor })` as a policy: undefined and `true` are "dev" (M01 compatibility). */
export function resolveEditorPolicy(option: EditorPolicy | boolean | undefined): EditorPolicy {
  if (option === undefined || option === true) return "dev";
  return option;
}

/**
 * The gate of a policy in a build. "dev" needs a dev or automation build; "ship" needs a build that
 * contains the editor (TAE9611 otherwise) and, in production builds, the role check.
 */
export function editorGate(policy: EditorPolicy, build: EditorBuildFlags): EditorGate {
  if (policy === false) return { available: false, blocked: "disabled" };
  if (policy === "dev") {
    return build.devToolsAllowed
      ? { available: true, needsRole: false }
      : { available: false, blocked: "disabled" };
  }
  if (!build.editorInBuild) return { available: false, blocked: "notInBuild" };
  return { available: true, needsRole: !build.isDevBuild };
}

/** True when the roles include `editor` or `admin`. */
export function hasEditorRole(roles: readonly string[] | null | undefined): boolean {
  return roles?.includes("editor") === true || roles?.includes("admin") === true;
}

/**
 * Throws what `open()` must raise for this gate and these roles (null: not signed in): TAE9002 when
 * disabled, TAE9611 when "ship" lacks the build opt-in, TAE9601 when the role is missing.
 */
export function assertEditorMayOpen(
  gate: EditorGate,
  roles: readonly string[] | null,
  method: string,
): void {
  if (!gate.available) {
    if (gate.blocked === "notInBuild") throw editorGateErrors.editorNotInBuild({ method });
    throw engineErrors.editorDisabled({ method });
  }
  if (gate.needsRole && !hasEditorRole(roles)) {
    throw editorGateErrors.editorRoleRequired({ method });
  }
}
