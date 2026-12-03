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
    public static ChunkStoreData FromWorld(GameWorldData world, ChunkKey chunk)
    {
        ArgumentNullException.ThrowIfNull(world);
        EditOperation[] ops = [.. world.EditOps.Where(op => op.Chunk == chunk).OrderBy(op => op.Seq)];
        PersistedEntity[] entities = [.. world.Entities.Where(entity => entity.Chunk == chunk)];
        return new ChunkStoreData(chunk, ops, InfoOf(ops), FirstRevision, entities);
    }
}
