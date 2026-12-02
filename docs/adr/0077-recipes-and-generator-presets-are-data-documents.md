# 0077. Recipes and Generator Presets are Data Documents referenced by name

- Status: Accepted
- Date: 2026-12-02

## Context

PROC-02 asks for JSON Recipes that name Generators, versions, params and seeds, in one format for
cosmetic and critical steps. PROC-16 asks for named parameter sets (`tree.round-oak`) so that a new
tree, rock or house type is a JSON file, listed in the engine catalog. The engine ships some of these
sets itself, as it ships Style Presets; Projects add their own. Data Documents (ADR 0042) already
give canonical JSON, versions, migrations, JSON Schemas and import checks.

## Decision

- A Recipe is a Data Document of format `recipe` (`*.recipe.json`, asset type `recipe`). It names
  either one Generator (`generator`, `generatorVersion`, `params`) or a list of `steps`, each with a
  `side` of `cosmetic` or `critical`. Clients refuse critical steps (ADR 0017); the server runs
  them from M12 on, from the same documents.
- A **Generator Preset** is a seed-less single-Generator Recipe. It may `extend` another Recipe of
  the same Generator. Number params may be `[min, max]` ranges, sampled per seed with
  `paramSeed(seed, name)`.
- Recipes are **referenced by name** (`<kind>.<name>`, equal to the file name), like Style
  Presets, not by Asset ID: shipped presets have no Asset ID, and `extends` and placements need
  names that survive re-imports. Names are unique across the engine and the Project (TAE7906).
- `generatorVersion` must equal the registered Generator Version (TAE7907). A Generator bump makes
  every Recipe written for the old version fail loudly until its params are reviewed.
- The engine catalog lists the shipped Recipes; the project catalog adds the Project's.

## Consequences

Positive:

- A new tree, rock, house or Kit Set is a JSON file with a schema, editor support and a catalog
  entry; AI agents and people write the same file.
- One format reaches M12 unchanged; critical steps already validate today.

Negative:

- Names are a second identity next to Asset IDs; renaming a Recipe breaks references (the asset
  checks report them as unknown Recipes).
- A Generator Version bump forces edits to every Recipe of that Generator.

## Alternatives considered

- **TypeScript preset objects.** No file per type, no schema, not editable in the editor.
- **Asset ID references.** Consistent with other Assets, but shipped presets would need IDs of their
  own and every hand-written Recipe would carry opaque IDs.
- **Separate formats for presets and step Recipes.** Two schemas for one idea.
