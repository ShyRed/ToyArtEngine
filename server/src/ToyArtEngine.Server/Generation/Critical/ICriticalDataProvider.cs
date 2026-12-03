using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Generation.Critical;

/// <summary>Runs Level Recipes' critical steps for Chunks, cached, on background workers (M12 contract §7.1).</summary>
public interface ICriticalDataProvider
{
    /// <summary>
    /// All critical outputs of a Recipe for one Chunk, in step order. Never blocks the caller's
    /// thread on generation; completes on a worker. Faults with CriticalGenerationException (TAE8944–TAE8947).
    /// </summary>
    /// <param name="request">What to generate.</param>
    /// <param name="cancellation">Detaches this caller (a shared request keeps running for others).</param>
    /// <returns>The step outputs.</returns>
    Task<CriticalChunkResult> GetAsync(CriticalChunkRequest request, CancellationToken cancellation = default);
}

/// <summary>Which queue a request joins: workers always take <see cref="Now"/> before <see cref="Ahead"/>.</summary>
public enum CriticalPriority
{
    /// <summary>A Room waits for it (Level load, live preview).</summary>
    Now,

    /// <summary>Generation ahead of Players (M13 streaming).</summary>
    Ahead,
}

/// <summary>One Chunk of one Level Recipe to generate.</summary>
/// <param name="WorldId">The Game World id (the cache key; "" without persistence).</param>
/// <param name="Chunk">The Chunk.</param>
/// <param name="Recipe">The Level Recipe's name.</param>
/// <param name="WorldSeed">The Level Recipe seed.</param>
/// <param name="Overrides">Override key (<c>&lt;stepId&gt;.&lt;param&gt;</c>) → canonical JSON value.</param>
/// <param name="Priority">The queue.</param>
/// <param name="VersionPins">
/// Step id → the Generator Version to run instead of the Recipe's (M13 §14.2, an Open World's world
/// and Chunk pins); null or a missing step uses the Recipe's version. A pinned version that is not
/// registered fails the request with TAE8955; there is no fallback.
/// </param>
public sealed record CriticalChunkRequest(
    string WorldId,
    ChunkKey Chunk,
    string Recipe,
    uint WorldSeed,
    IReadOnlyDictionary<string, string> Overrides,
    CriticalPriority Priority = CriticalPriority.Now,
    IReadOnlyDictionary<string, int>? VersionPins = null)
{
    /// <summary>
    /// The Recipe a Room pinned when it started (M13 §11.6, <c>ContentPin</c>): generation runs it
    /// instead of reading the current document; null reads the Recipe named <see cref="Recipe"/>.
    /// </summary>
    internal Internal.CriticalRecipe? PinnedRecipe { get; init; }
}

/// <summary>Every critical output of a Recipe for one Chunk.</summary>
/// <param name="Chunk">The Chunk.</param>
/// <param name="Recipe">The Level Recipe's name.</param>
/// <param name="Outputs">The step results in Recipe order.</param>
/// <param name="CacheHits">How many steps came from the cache.</param>
/// <param name="Elapsed">Time from the first step to the last.</param>
public sealed record CriticalChunkResult(
    ChunkKey Chunk,
    string Recipe,
    IReadOnlyList<CriticalStepResult> Outputs,
    int CacheHits,
    TimeSpan Elapsed);

/// <summary>One critical step's output.</summary>
/// <param name="StepId">The step id.</param>
/// <param name="Generator">The Critical Generator's name.</param>
/// <param name="GeneratorVersion">Its Generator Version.</param>
/// <param name="Seed">The step seed.</param>
/// <param name="Payload">The encoded output.</param>
/// <param name="FromCache">True when read from the Critical Data cache.</param>
public sealed record CriticalStepResult(
    string StepId,
    string Generator,
    int GeneratorVersion,
    uint Seed,
    CriticalPayload Payload,
    bool FromCache);
