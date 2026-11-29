# 0053. Local Settings are a Data Document

- Status: Accepted
- Date: 2026-11-29

## Context

CORE-18 asks for per-device settings persisted in `localStorage` with versioned keys; INP-07 asks
for rebinding persisted per Player; M05 adds a locale, a UI Theme pin, a Binding Preset, a gamepad
Glyph style, haptics intensity and accessibility options. Accounts (M06) will mirror these values
to the server, and audio volumes (M14) will extend them. Stored text outlives builds: a Player may
open an older cached build after a newer one, edit storage by hand, or run in a private window
where `localStorage` throws. Ad hoc JSON would have no migrations, no validation and no schema,
while M04 already made every persisted format a Data Document (ADR 0042).

## Decision

- **One `settings` Data Document, format version 1**, defined in `@toyart/engine`
  (`settingsFormat`): `locale` and `quality` (absent = follow the browser or the Game), `theme`
  (`"style"` or a Style Preset name), `input` (Binding overrides as canonical Binding strings, the
  Binding Preset, the gamepad Glyph style, haptics intensity), `accessibility` (reduce motion,
  readable font, camera shake) and a `game` record of strings for the Game's own values. It is
  canonical JSON with a generated JSON Schema, migrated like every ADR 0042 document; it is never
  an Asset.
- **Stored under `localStorage["toyart.<project>.settings"]`** through a small `SettingsStorage`
  interface (`localSettingsStorage`, `memorySettingsStorage`). Headless Games and the split-view
  panes use memory storage. The Resource `settings` (`game.settings`) loads synchronously in
  `createGame`, before the first Frame.
- **Settings never brick a Game.** Unparsable text is kept under `<key>.broken` and replaced by
  defaults; validation runs per unit, so an invalid unit resets alone and valid units survive; a
  newer stored format version gives defaults for the session and is never overwritten; a value that
  cannot be applied (an unknown Style Preset, an unknown Binding Preset) falls back to its default.
  Each problem logs one warning (TAE9014, TAE9015, TAE9020).
- **Write-back.** Binding changes through `input.bindings` and locale changes through
  `localization` persist automatically; storage writes happen at most once per Frame (the System
  `engine.settingsSave`, after `ui.flush`) and on `pagehide`. Another tab's change is picked up
  through the `storage` event; the last writer wins.
- **Quality precedence:** URL `?quality=` > the stored Player choice > `createGame({ quality })` >
  the engine default.
- **Account mirroring is M06** (SRV-09), behind the same `SettingsStorage` seam; audio volumes join
  in M14 as format version 2 with a migration and a fixture.

## Consequences

Positive:

- Corrupt, foreign or newer stored settings never stop a Game; at worst one section returns to its
  defaults with a warning.
- Rebinding and language choices survive reloads without Game code, and Games store their own
  options in the same document (`settings.setGame`).
- The same migration, validation and schema tooling as Levels and Prefabs; the Account mirror in M06
  reuses the document unchanged.

Negative:

- Settings are per browser profile and origin until M06; two tabs of one Game share them with
  last-writer-wins semantics.
- Every new setting is a schema change: a format version bump, a migration and a fixture.
- A newer stored version leaves an older build on defaults for the whole session.

## Alternatives considered

- **Ad hoc JSON without a format.** No migrations, no validation, no schema.
- **One `localStorage` key per setting.** No atomic save, no single version, harder to mirror to an
  Account.
- **IndexedDB.** Asynchronous, so settings could not apply before the first Frame; the document is a
  few hundred bytes.
- **Settings only on the server.** Guests and offline development would lose them, and the server
  arrives in M06.
