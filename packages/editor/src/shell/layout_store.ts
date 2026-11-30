/**
 * The shell layout (M08 §19): dock sizes, collapsed docks and panel visibility, persisted in
 * `localStorage` under `toyart.editor.layout` (every access in try/catch; without storage the
 * defaults apply).
 *
 * @module
 */

/** Storage key of the layout. */
export const LAYOUT_STORAGE_KEY = "toyart.editor.layout";

/** One dock's size (px) and collapsed flag. */
export interface DockLayout {
  readonly size: number;
  readonly collapsed: boolean;
}

/** The persisted layout. */
export interface EditorLayout {
  readonly left: DockLayout;
  readonly right: DockLayout;
  readonly bottom: DockLayout;
  /** Panel name -> visible (missing = visible). */
  readonly panels: Readonly<Record<string, boolean>>;
}

/** The default layout. */
export const DEFAULT_LAYOUT: EditorLayout = {
  left: { size: 260, collapsed: false },
  right: { size: 320, collapsed: false },
  bottom: { size: 200, collapsed: true },
  panels: {},
};

/** Smallest and largest dock size (px). */
const MIN_DOCK_PX = 120;
const MAX_DOCK_PX = 900;

/** `size` clamped to the dock limits. */
export function clampDockSize(size: number): number {
  return Math.round(Math.max(MIN_DOCK_PX, Math.min(MAX_DOCK_PX, size)));
}

/** Storage as far as the layout uses it (window.localStorage satisfies it). */
export interface LayoutStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** The stored layout merged over the defaults; the defaults when missing or unreadable. */
export function readLayout(storage: LayoutStorage | null): EditorLayout {
  try {
    const text = storage?.getItem(LAYOUT_STORAGE_KEY) ?? null;
    if (text === null) return DEFAULT_LAYOUT;
    const raw = JSON.parse(text) as Partial<Record<keyof EditorLayout, unknown>>;
    const dock = (value: unknown, fallback: DockLayout): DockLayout => {
      if (typeof value !== "object" || value === null) return fallback;
      const { size, collapsed } = value as Partial<DockLayout>;
      return {
        size: typeof size === "number" && Number.isFinite(size)
          ? clampDockSize(size)
          : fallback.size,
        collapsed: typeof collapsed === "boolean" ? collapsed : fallback.collapsed,
      };
    };
    const panels: Record<string, boolean> = {};
    if (typeof raw.panels === "object" && raw.panels !== null) {
      for (const [name, visible] of Object.entries(raw.panels)) {
        if (typeof visible === "boolean") panels[name] = visible;
      }
    }
    return {
      left: dock(raw.left, DEFAULT_LAYOUT.left),
      right: dock(raw.right, DEFAULT_LAYOUT.right),
      bottom: dock(raw.bottom, DEFAULT_LAYOUT.bottom),
      panels,
    };
  } catch {
    return DEFAULT_LAYOUT;
  }
}

/** Stores the layout (ignored when storage is missing or throws). */
export function writeLayout(storage: LayoutStorage | null, layout: EditorLayout): void {
  try {
    storage?.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(layout));
  } catch {
    // Storage disabled (private mode, quota): the layout lasts for this session only.
  }
}

/** The page's localStorage, or null where it is unavailable. */
export function browserStorage(): LayoutStorage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}
