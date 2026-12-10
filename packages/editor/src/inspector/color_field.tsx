/** @jsxImportSource preact */
/**
 * Colour fields (EDT-30, M22 §9): a swatch showing the resolved colour (a Palette Slot reference
 * resolved through the active Style Preset) and the text input. For fields that take Palette
 * Slots the swatch opens a popover listing the active preset's slots (swatch + slot id, arrow
 * keys and Enter) with a hex input; `hex` fields show the hex input only.
 *
 * @module
 */

import type { VNode } from "preact";
import { useRef, useState } from "preact/hooks";
import { commit, type FieldProps, TextInput } from "./field_edit.tsx";

const HEX = /^#[0-9A-Fa-f]{6}$/;

/** The palette slots of the active Style Preset, by id (empty without a style). */
export function paletteSlots(field: FieldProps): Readonly<Record<string, string>> {
  try {
    return field.context.host.style.preset.palette.slots;
  } catch {
    return {};
  }
}

/** `#RRGGBB` of a colour value: a hex as is, a slot through the palette, else null. */
export function resolvedColor(
  value: unknown,
  slots: Readonly<Record<string, string>>,
): string | null {
  if (typeof value !== "string") return null;
  if (HEX.test(value)) return value;
  return Object.hasOwn(slots, value) ? slots[value] : null;
}

/** Props of {@link ColorField}. */
export interface ColorFieldProps {
  readonly field: FieldProps;
  readonly path: string;
  readonly value: unknown;
  /** True when the field takes Palette Slots (`hex` fields: false). */
  readonly paletteSlots: boolean;
  readonly mixed: boolean;
}

/** The swatch, the popover and the text input of a colour field. */
export function ColorField(props: ColorFieldProps): VNode {
  const { field, path, value, mixed } = props;
  const [open, setOpen] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  const slots = props.paletteSlots ? paletteSlots(field) : {};
  const resolved = mixed ? null : resolvedColor(value, slots);
  const choose = (next: string) => {
    commit(field, path, next);
    setOpen(false);
  };
  const input = (
    <TextInput
      {...field}
      path={path}
      text={typeof value === "string" ? value : ""}
      ariaLabel={field.label}
      mixed={mixed}
      parse={(text) => ({ value: text })}
    />
  );
  return (
    <div class="tae-color-field">
      <button
        type="button"
        class="tae-swatch"
        aria-label={`${field.label}: ${resolved ?? "no colour"}${
          props.paletteSlots ? ", choose a Palette Slot" : ""
        }`}
        aria-expanded={props.paletteSlots ? open : undefined}
        disabled={!props.paletteSlots}
        style={resolved === null ? undefined : { background: resolved }}
        onClick={() => setOpen(!open)}
      />
      {input}
      {open && (
        <div class="tae-popover" role="dialog" aria-label={`${field.label} Palette Slots`}>
          <ul
            ref={list}
            class="tae-slot-list"
            role="listbox"
            aria-label="Palette Slots"
            onKeyDown={(event) => {
              const items = [
                ...(list.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? []),
              ];
              const at = items.indexOf(event.target as HTMLElement);
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                const step = event.key === "ArrowDown" ? 1 : -1;
                items[(at + step + items.length) % items.length]?.focus();
              } else if (event.key === "Escape") {
                event.preventDefault();
                setOpen(false);
              }
            }}
          >
            {Object.entries(slots).map(([slot, hex]) => (
              <li
                key={slot}
                role="option"
                tabIndex={0}
                aria-selected={value === slot}
                data-slot={slot}
                onClick={() => choose(slot)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    choose(slot);
                  }
                }}
              >
                <span class="tae-swatch" aria-hidden="true" style={{ background: hex }} />
                <code>{slot}</code>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
