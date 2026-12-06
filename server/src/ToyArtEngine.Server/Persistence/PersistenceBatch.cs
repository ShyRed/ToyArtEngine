using System.Globalization;
using ToyArtEngine.Server.Gameplay;

namespace ToyArtEngine.Server.Persistence;

/// <summary>
/// An immutable copy of a Room's dirty records (M10 contract §10.6, ADR 0075), committed by the
/// <see cref="PersistenceWriter"/> in one transaction. The Room keeps the records dirty until
/// <see cref="Committed"/> reports success.
/// </summary>
/// <param name="Id">The batch id (unique per process).</param>
/// <param name="WorldId">The Game World of the Entity states and Edit ops.</param>
/// <param name="Entities">Persisted networked Entity states to upsert.</param>
/// <param name="RemovedEntities">Stable IDs whose stored state goes (their Entity was removed by an Edit op).</param>
/// <param name="EditOps">New Edit ops, in Chunk, then seq order.</param>
/// <param name="Saves">Player saves to upsert (each names its own Game World).</param>
/// <param name="Committed">Called by the writer once with (<see cref="Id"/>, succeeded); null when nobody waits.</param>
internal sealed record PersistenceBatch(
    long Id,
    string WorldId,
    IReadOnlyList<PersistedEntity> Entities,
    IReadOnlyList<string> RemovedEntities,
    IReadOnlyList<EditOperation> EditOps,
    IReadOnlyList<PlayerSave> Saves,
    Action<long, bool>? Committed)
{
    private static long _lastId;

    /// <summary>
    /// Compacted Chunk layers (M13 §13.5): each replaces every stored op of its Chunk, after the
    /// batch's <see cref="EditOps"/> were written, in the same transaction.
    /// </summary>
    public IReadOnlyList<ChunkCompaction> Compactions { get; init; } = [];

    /// <summary>
    /// True for an Open World Room's batches (M13 §11.1: one Room writes the Game World): an Edit op
    /// whose (Chunk, seq) is stored already fails the batch instead of replacing the stored op, which
    /// two Rooms of one Level do on purpose (ADR 0075).
    /// </summary>
    public bool StrictEditSeqs { get; init; }

    /// <summary>World-scope Flags of <see cref="WorldId"/> that changed since the last batch, by name (<c>world_flags</c> upserts, M16 §18.4).</summary>
    public IReadOnlyDictionary<string, int> WorldFlags { get; init; } = new Dictionary<string, int>(StringComparer.Ordinal);

    /// <summary>True when the batch holds nothing to write.</summary>
    public bool IsEmpty => Entities.Count == 0 && RemovedEntities.Count == 0 && EditOps.Count == 0 && Saves.Count == 0 && Compactions.Count == 0 && WorldFlags.Count == 0;

    /// <summary>A new process-unique batch id.</summary>
    /// <returns>The id.</returns>
    public static long NextId() => Interlocked.Increment(ref _lastId);

    /// <summary>What the batch holds, for log lines (TAE8937, TAE8939).</summary>
    /// <returns>For example <c>batch 7 of "level.yard" (2 Entities, 1 removal, 3 Edit ops, 1 Player save)</c>.</returns>
    public string Describe() => string.Create(
        CultureInfo.InvariantCulture,
        $"batch {Id} of \"{WorldId}\" ({Entities.Count} Entities, {RemovedEntities.Count} removals, {EditOps.Count} Edit ops, {Saves.Count} Player saves{(Compactions.Count > 0 ? $", {Compactions.Count} compactions" : "")})");
}

/// <summary>One Chunk's compacted Edit Layer for the writer (M13 §13.5, ADR 0089).</summary>
/// <param name="Chunk">The Chunk.</param>
/// <param name="Ops">The folded layer in seq order: the Chunk's stored rows become exactly these.</param>
/// <param name="LastSeq">The Chunk's last sequence number when it was folded.</param>
/// <param name="CompactedThrough">The last folded sequence number.</param>
internal sealed record ChunkCompaction(World.ChunkKey Chunk, IReadOnlyList<EditOperation> Ops, uint LastSeq, uint CompactedThrough);
