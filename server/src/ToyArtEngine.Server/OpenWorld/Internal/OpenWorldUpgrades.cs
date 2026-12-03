using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Generation.Critical;
using ToyArtEngine.Server.Generation.Critical.Internal;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.Storage;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.OpenWorld.Internal;

/// <summary>
/// Generator Version upgrades of Open World Chunks (M13 contract §14.3, ADR 0090): per Chunk, Active
/// or not, regenerate with the Recipe's current versions (a cache miss through the new version),
/// then write the Chunk pins, increment <c>edit_chunks.revision</c> and, when an Open World Room
/// hosts the Game World, post <see cref="ChunkUpgradedCommand"/> so its subscribers get the new
/// revision (clients reapply the Edit Layer, terrain deltas included). Failures are collected per
/// Chunk (TAE8960) without stopping the others. Never on a Room thread.
/// </summary>
/// <param name="levels">Reads the Open World Level (its Recipe).</param>
/// <param name="generation">Regenerates Chunks.</param>
/// <param name="recipes">The Level Recipe source (the current versions).</param>
/// <param name="pins">The pin tables.</param>
/// <param name="time">The clock of the writes.</param>
/// <param name="services">Resolves the Room manager (absent in some tests).</param>
internal sealed class OpenWorldUpgrades(
    ILevelCatalog levels,
    ICriticalDataProvider generation,
    ICriticalRecipeSource recipes,
    GeneratorPinRepository pins,
    TimeProvider time,
    IServiceProvider services)
{
    /// <summary>Upgrades <paramref name="chunks"/> (null: every generated Chunk) of an Open World.</summary>
    /// <param name="worldId">The Game World id (the Open World Level key).</param>
    /// <param name="chunks">The Chunks, or null.</param>
    /// <param name="ct">Cancels between Chunks.</param>
    /// <returns>The counts and one message per failure.</returns>
    /// <exception cref="ToyArtException">TAE8950 when <paramref name="worldId"/> is not an Open World Level with a Level Recipe.</exception>
    public async Task<OpenWorldUpgradeResult> UpgradeAsync(string worldId, IReadOnlyList<ChunkKey>? chunks, CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(worldId);
        var level = levels.Get(worldId);
        if (level.OpenWorld is null || level.Recipe is not { } recipe)
        {
            throw ServerErrors.NotOpenWorld($"The Game World \"{worldId}\"");
        }

        var targets = chunks ?? await pins.ListGeneratedChunksAsync(worldId, ct).ConfigureAwait(false);
        var errors = new List<string>();
        var upgraded = 0;
        foreach (var chunk in targets.Distinct())
        {
            ct.ThrowIfCancellationRequested();
            try
            {
                await UpgradeChunkAsync(worldId, chunk, recipe, ct).ConfigureAwait(false);
                upgraded++;
            }
            catch (Exception exception) when (exception is not OperationCanceledException and not OutOfMemoryException)
            {
                var error = ServerErrors.ChunkUpgradeFailed(chunk.ToString(), exception is ToyArtException toyArt ? toyArt.What : exception.Message);
                errors.Add($"{error.Code} {error.What}");
            }
        }

        return new OpenWorldUpgradeResult(upgraded, errors.Count, errors);
    }

    private async Task UpgradeChunkAsync(string worldId, ChunkKey chunk, LevelRecipe recipe, CancellationToken ct)
    {
        if (!recipes.TryGet(recipe.Name, out var current))
        {
            throw ServerErrors.InvalidLevelRecipe(recipe.Name, [$"the Recipe \"{recipe.Name}\" is missing or invalid"]);
        }

        var versions = current.CriticalSteps.ToDictionary(step => step.Id, step => step.GeneratorVersion, StringComparer.Ordinal);
        WorldGeneratorPin[] chunkPins = [.. current.CriticalSteps.Select(step => new WorldGeneratorPin(step.Id, step.Generator, step.GeneratorVersion))];
        CriticalChunkResult result;
        try
        {
            result = await generation.GetAsync(new CriticalChunkRequest(worldId, chunk, recipe.Name, recipe.Seed, recipe.Overrides, CriticalPriority.Now, versions), ct).ConfigureAwait(false);
        }
        catch (CriticalGenerationException exception)
        {
            throw new InvalidOperationException($"{exception.Code} {exception.Message}", exception);
        }

        // Pins and revision in one transaction: a load reads the revision before the pins, so it either
        // sees both or neither (a load that read neither gets this upgrade through the command below).
        var revision = await pins.UpgradeChunkAsync(worldId, chunk, chunkPins, time.GetUtcNow(), ct).ConfigureAwait(false);
        var room = services.GetService<RoomManager>()?.Rooms.FirstOrDefault(room => !room.IsClosed && room.WorldId == worldId && room.OpenWorldChunks is not null);
        room?.Post(new ChunkUpgradedCommand(chunk, revision, result));
    }
}
