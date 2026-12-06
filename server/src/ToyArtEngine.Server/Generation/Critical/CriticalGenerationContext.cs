using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Generation.Critical;

/// <summary>What a Critical Generator gets for one Chunk and step (M12 contract §4.3, §5.4).</summary>
public sealed class CriticalGenerationContext
{
    /// <summary>Creates a context (the generation service does this per step).</summary>
    /// <param name="chunk">The Chunk to generate.</param>
    /// <param name="worldSeed">The Level Recipe seed.</param>
    /// <param name="seed">The step seed.</param>
    /// <param name="stepId">The step id.</param>
    /// <param name="parameters">The resolved params.</param>
    /// <param name="earlier">Outputs of earlier critical steps by step id.</param>
    /// <param name="cancellation">Cancelled when superseded or on shutdown.</param>
    public CriticalGenerationContext(
        ChunkKey chunk,
        uint worldSeed,
        uint seed,
        string stepId,
        CriticalParams parameters,
        IReadOnlyDictionary<string, CriticalPayload> earlier,
        CancellationToken cancellation)
    {
        ArgumentNullException.ThrowIfNull(stepId);
        ArgumentNullException.ThrowIfNull(parameters);
        ArgumentNullException.ThrowIfNull(earlier);
        Chunk = chunk;
        WorldSeed = worldSeed;
        Seed = seed;
        StepId = stepId;
        Params = parameters;
        Earlier = earlier;
        Cancellation = cancellation;
    }

    /// <summary>The Chunk to generate; its square is <c>[64·X, 64·X + 64] × [64·Z, 64·Z + 64]</c> m.</summary>
    public ChunkKey Chunk { get; }

    /// <summary>The Level Recipe seed (world seed): border-aware noise derives from it.</summary>
    public uint WorldSeed { get; }

    /// <summary><c>stepSeed(chunkSeed(WorldSeed, Chunk), StepId)</c> (§5.4).</summary>
    public uint Seed { get; }

    /// <summary>The Recipe step's id.</summary>
    public string StepId { get; }

    /// <summary>The step's resolved params.</summary>
    public CriticalParams Params { get; }

    /// <summary>Outputs of earlier critical steps of the same Recipe and Chunk, by step id.</summary>
    public IReadOnlyDictionary<string, CriticalPayload> Earlier { get; }

    /// <summary>Cancelled when the request is superseded (live editing) or the server stops.</summary>
    public CancellationToken Cancellation { get; }

    /// <summary>
    /// The earlier outputs whose data is a <typeparamref name="T"/>, in ordinal step id order, so the
    /// result never depends on dictionary order (ADR 0082). <c>walkable@1</c> finds its inputs this way.
    /// </summary>
    /// <typeparam name="T">The Critical Data type.</typeparam>
    /// <returns>The matching outputs' data.</returns>
    internal IReadOnlyList<T> EarlierOfType<T>() where T : class =>
        [.. Earlier.OrderBy(pair => pair.Key, StringComparer.Ordinal).Select(pair => pair.Value.Data).OfType<T>()];
}
