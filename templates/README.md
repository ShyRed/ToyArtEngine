# ToyArtEngine.Templates

`dotnet new` templates for ToyArtEngine games.

```sh
dotnet new install ToyArtEngine.Templates
dotnet new toyart-game -n MyGame          # optional: --EngineVersion 0.1.0
```

| Short name | Identity | Creates |
| --- | --- | --- |
| `toyart-game` | `ToyArtEngine.Templates.Game` | `Server/MyGame.Server.csproj` (C#) + `client/` (Deno + Vite) |

Planned variants: `toyart-sidescroller`, `toyart-topdown`, `toyart-openworld`.

## Working on the templates

- Template sources live in `content/<template>/`; `ToyArtEngine.Templates.csproj` packs them and
  never compiles them (`EnableDefaultItems=false`).
- `sourceName` is `ToyGame`: every occurrence in file names and contents becomes the `-n` name.
- `TOYART_ENGINE_VERSION` is replaced by the `EngineVersion` parameter. Its `defaultValue` must equal
  `VersionPrefix` in `Directory.Build.props`; the build fails otherwise (lockstep versioning).
- Try locally without publishing: `dotnet new install ./templates/content/toyart-game`, then
  `dotnet new uninstall` with the same path when done.
