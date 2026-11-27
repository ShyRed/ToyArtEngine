/**
 * ToyGame client entry point. The engine is imported from ./.toyart/engine/ (see deno.json),
 * which the ToyArtEngine.Client NuGet package syncs on `dotnet restore` / `dotnet build`.
 */
import { createGame } from "@toyart/engine";

const game = createGame({ container: "#game", style: "diorama" });
await game.start();
