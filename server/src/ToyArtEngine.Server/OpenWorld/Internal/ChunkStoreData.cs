using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Persistence;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.OpenWorld.Internal;

/// <summary>
/// One Chunk of an Open World as a Chunk slot loads it from storage (M13 §11.2,
/// <c>IWorldStore.LoadChunkAsync</c>): its Edit Layer ops, its <c>edit_chunks</c> row, its Critical
/// Data revision and its persistent Entities.
/// </summary>
/// <param name="Chunk">The Chunk.</param>
/// <param name="Ops">Its Edit Layer ops in seq order.</param>
/// <param name="Info">Its <c>edit_chunks</c> row (derived from the ops when there is none).</param>
/// <param name="Revision">Its Critical Data revision (<c>edit_chunks.revision</c>, 1 unless upgraded).</param>
/// <param name="Entities">Its persistent Entities.</param>
internal sealed record ChunkStoreData(ChunkKey Chunk, IReadOnlyList<EditOperation> Ops, EditChunkInfo Info, uint Revision, IReadOnlyList<PersistedEntity> Entities)
{
    /// <summary>The first Critical Data revision of every Chunk.</summary>
    public const uint FirstRevision = 1;

    /// <summary>
    /// The sequence numbers a Chunk's first load in a Room skips (M13 §13.5): ops a crash lost may be
    /// known to clients, so new ops never take their seqs again, and a client that knows a skipped seq
    /// gets a reset.
    /// </summary>
    public const uint ReservedSeqGap = 8192;

    /// <summary>A Chunk with nothing stored.</summary>
    /// <param name="chunk">The Chunk.</param>
    /// <returns>The empty data.</returns>
    public static ChunkStoreData Empty(ChunkKey chunk) => new(chunk, [], new EditChunkInfo(0, 0, 0), FirstRevision, []);

    /// <summary>The <c>edit_chunks</c> values of a Chunk without a row: last seq and op count of its ops.</summary>
    /// <param name="ops">The Chunk's ops in seq order.</param>
    /// <returns>The info.</returns>
    public static EditChunkInfo InfoOf(IReadOnlyList<EditOperation> ops)
    {
        ArgumentNullException.ThrowIfNull(ops);
        return new EditChunkInfo(ops.Count == 0 ? 0 : ops.Max(op => op.Seq), 0, ops.Count);
    }

    /// <summary>
    /// The Chunk's part of a whole Game World (<see cref="IWorldStore.LoadAsync"/>): what a store without
    /// per-Chunk queries answers.
    /// </summary>
    /// <param name="world">The loaded Game World.</param>
    /// <param name="chunk">The Chunk.</param>
    /// <returns>The Chunk's data.</returns>
    /// <param name="stableIds">Stable IDs whose states are read wherever they are stored (see <see cref="ChunkLoadOptions"/>).</param>
    public static ChunkStoreData FromWorld(GameWorldData world, ChunkKey chunk, IReadOnlyCollection<string>? stableIds = null)
    {
        ArgumentNullException.ThrowIfNull(world);
        EditOperation[] ops = [.. world.EditOps.Where(op => op.Chunk == chunk).OrderBy(op => op.Seq)];
        var homed = HomedStableIds(ops, stableIds);
        PersistedEntity[] entities = [.. world.Entities.Where(entity => entity.Chunk == chunk || homed.Contains(entity.StableId))];
        return new ChunkStoreData(chunk, ops, InfoOf(ops), FirstRevision, entities);
    }

    /// <summary>The Stable IDs placed by <paramref name="ops"/> plus <paramref name="stableIds"/>: their states belong to the Chunk wherever they are stored.</summary>
    /// <param name="ops">The Chunk's ops.</param>
    /// <param name="stableIds">More Stable IDs (Level Entities of the Chunk), or null.</param>
    /// <returns>The set.</returns>
    public static HashSet<string> HomedStableIds(IReadOnlyList<EditOperation> ops, IReadOnlyCollection<string>? stableIds)
    {
        ArgumentNullException.ThrowIfNull(ops);
        var homed = new HashSet<string>(stableIds ?? [], StringComparer.Ordinal);
        foreach (var op in ops)
        {
            if (op.Kind == EditOpKind.Place && op.StableId.Length > 0)
            {
                homed.Add(op.StableId);
            }
        }

        return homed;
    }
}

/// <summary>What a Chunk slot load asks of the store besides the Chunk's own rows (M13 §11.2).</summary>
/// <param name="StableIds">
/// Stable IDs homed in the Chunk (its Level Entities): their stored states are read wherever they were
/// filed, since a persistent Entity's state is filed under the Chunk it stood in. The Stable IDs the
/// Chunk's <c>place</c> ops name are always added.
/// </param>
/// <param name="ReserveSeqs">
/// True on the Chunk's first load in a Room: <c>edit_chunks.last_seq</c> moves on by
/// <see cref="ChunkStoreData.ReservedSeqGap"/> before the load returns, so ops a crash lost never
/// share a seq with new ones.
/// </param>
internal sealed record ChunkLoadOptions(IReadOnlyCollection<string> StableIds, bool ReserveSeqs)
{
    /// <summary>Only the Chunk's own rows, no reservation.</summary>
    public static ChunkLoadOptions None { get; } = new([], false);
}
