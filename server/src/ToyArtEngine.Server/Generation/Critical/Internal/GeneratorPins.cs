using ToyArtEngine.Server.Storage;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Generation.Critical.Internal;

/// <summary>
/// The Generator Versions an Open World Chunk generates with (M13 contract §14.2, ADR 0090). Stream
/// A's Chunk slots and the upgrade call it off the Room thread and pass the result as
/// <see cref="CriticalChunkRequest.VersionPins"/>. Rooms on Levels never call it (they do not pin).
/// </summary>
internal interface IGeneratorPins
{
    /// <summary>
    /// Per critical step of <paramref name="recipe"/>: the Chunk's pin, else the Game World's pin,
    /// else the Recipe's version, which is recorded as the world pin at once (the first generation
    /// pins every step; a step added later is pinned when first used).
    /// </summary>
    /// <param name="worldId">The Game World id.</param>
    /// <param name="chunk">The Chunk.</param>
    /// <param name="recipe">The Level Recipe's name.</param>
    /// <param name="cancellationToken">Cancels the reads and writes.</param>
    /// <returns>Step id → Generator Version (empty when the Recipe is unknown: the planner reports it).</returns>
    Task<IReadOnlyDictionary<string, int>> ResolveAsync(string worldId, ChunkKey chunk, string recipe, CancellationToken cancellationToken);
}

/// <summary>The <see cref="IGeneratorPins"/> over <c>world_generator_pins</c> and <c>chunk_generator_pins</c>.</summary>
/// <param name="pins">The pin tables.</param>
/// <param name="recipes">The Level Recipe source.</param>
/// <param name="time">The clock of <c>created_at</c>.</param>
internal sealed class GeneratorPins(GeneratorPinRepository pins, ICriticalRecipeSource recipes, TimeProvider time) : IGeneratorPins
{
    /// <inheritdoc/>
    public async Task<IReadOnlyDictionary<string, int>> ResolveAsync(string worldId, ChunkKey chunk, string recipe, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(worldId);
        var resolved = new Dictionary<string, int>(StringComparer.Ordinal);
        if (!recipes.TryGet(recipe, out var steps))
        {
            return resolved;
        }

        var world = await WorldPinsAsync(worldId, cancellationToken).ConfigureAwait(false);
        var missing = steps.CriticalSteps.Where(step => !world.ContainsKey(step.Id)).ToList();
        if (missing.Count > 0)
        {
            foreach (var step in missing)
            {
                await pins.AddWorldPinAsync(worldId, new WorldGeneratorPin(step.Id, step.Generator, step.GeneratorVersion), time.GetUtcNow(), cancellationToken).ConfigureAwait(false);
            }

            world = await WorldPinsAsync(worldId, cancellationToken).ConfigureAwait(false); // Another Room may have pinned first.
        }

        var chunkPins = await pins.GetChunkPinsAsync(worldId, chunk, cancellationToken).ConfigureAwait(false);
        foreach (var step in steps.CriticalSteps)
        {
            if (chunkPins.TryGetValue(step.Id, out var chunkPin) && (chunkPin.Generator.Length == 0 || chunkPin.Generator == step.Generator))
            {
                resolved[step.Id] = chunkPin.Version; // A pin of another Generator (the step switched) does not apply, as for world pins.
            }
            else if (world.TryGetValue(step.Id, out var pin) && pin.Generator == step.Generator)
            {
                resolved[step.Id] = pin.Version;
            }
            else
            {
                resolved[step.Id] = step.GeneratorVersion; // The step now names another Generator: its pin does not apply.
            }
        }

        return resolved;
    }

    private async Task<Dictionary<string, WorldGeneratorPin>> WorldPinsAsync(string worldId, CancellationToken cancellationToken)
    {
        var list = await pins.ListWorldAsync(worldId, cancellationToken).ConfigureAwait(false);
        return list.ToDictionary(pin => pin.StepId, StringComparer.Ordinal);
    }
}
