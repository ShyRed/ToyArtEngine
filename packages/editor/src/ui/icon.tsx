/** @jsxImportSource preact */
/**
 * `Icon` (M22 §5.3): one symbol of the icon sprite as `<svg><use href="…#toy-icon-<name>"></svg>`,
 * 1em square in `currentColor` unless `size` is given. Decorative (`aria-hidden`) without a
 * label; with one it is `role="img"` named by it. The same markup `<toy-icon>` renders.
 *
 * @module
 */

import type { VNode } from "preact";
import { iconHref, type IconName } from "./ui_imports.ts";

/** Props of {@link Icon}. */
export interface IconProps {
  readonly name: IconName;
  /** Accessible name; absent, the icon is decorative. */
  readonly label?: string;
  /** Square size in px; absent, 1em. */
  readonly size?: number;
}

/** One sprite icon. */
export function Icon({ name, label, size }: IconProps): VNode {
  const extent = size === undefined ? "1em" : `${size}px`;
  return (
    <svg
      class="tae-icon"
      width={extent}
      height={extent}
      focusable="false"
      data-icon={name}
      {...(label === undefined ? { "aria-hidden": "true" } : { role: "img", "aria-label": label })}
    >
      <use href={iconHref(name)} />
    </svg>
  );
}
