using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.OpenWorld.Internal;
using ToyArtEngine.Server.Storage;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Persistence;

/// <summary>
/// Loads Game Worlds from the Game's database (M10 contract §10.3): Edit ops in Chunk, then seq
/// order, and persisted Entity states. Any storage failure becomes TAE8938.
/// </summary>
/// <param name="editOps">The Edit op repository.</param>
/// <param name="entities">The Entity state repository.</param>
/// <param name="editChunks">The per-Chunk Edit Layer rows (M13, migration 0004), or null in tests that skip them.</param>
/// <param name="flags">The world-scope Flags (M16, migration 0006), or null in tests that skip them.</param>
internal sealed class DatabaseWorldStore(EditOpRepository editOps, WorldEntityRepository entities, EditChunkRepository? editChunks = null, WorldFlagRepository? flags = null) : IWorldStore
{
    /// <inheritdoc/>
    public async Task<IReadOnlyDictionary<string, int>> LoadFlagsAsync(string worldId, CancellationToken cancellationToken)
    {
        try
        {
            return flags is null ? new Dictionary<string, int>(StringComparer.Ordinal) : await flags.ListAsync(worldId, cancellationToken).ConfigureAwait(false);
        }
        catch (Exception exception) when (exception is not ToyArtException and not OperationCanceledException)
        {
            throw ServerErrors.PersistenceLoadFailed($"The Flags of Game World \"{worldId}\"", exception.Message);
        }
    }

    /// <inheritdoc/>
    public Task<ChunkStoreData> LoadChunkAsync(string worldId, ChunkKey chunk, CancellationToken cancellationToken) =>
        LoadChunkAsync(worldId, chunk, ChunkLoadOptions.None, cancellationToken);

    /// <inheritdoc/>
    public async Task<ChunkStoreData> LoadChunkAsync(string worldId, ChunkKey chunk, ChunkLoadOptions options, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(options);
        try
        {
            var ops = await editOps.ListChunkAsync(worldId, chunk, cancellationToken).ConfigureAwait(false);
            var row = editChunks is null ? null : await editChunks.GetAsync(worldId, chunk, cancellationToken).ConfigureAwait(false);
            var states = await entities.ListChunkAsync(worldId, chunk, cancellationToken).ConfigureAwait(false);
            var homed = ChunkStoreData.HomedStableIds(ops, options.StableIds);
            homed.ExceptWith(states.Select(state => state.StableId));
            if (homed.Count > 0)
            {
                states = [.. states, .. await entities.ListByStableIdsAsync(worldId, homed, cancellationToken).ConfigureAwait(false)];
            }

            var lastSeq = Math.Max(row?.LastSeq ?? 0, ops.Count > 0 ? ops[^1].Seq : 0);
            if (options.ReserveSeqs && editChunks is not null)
            {
                lastSeq = await editChunks.ReserveSeqsAsync(worldId, chunk, lastSeq + ChunkStoreData.ReservedSeqGap, TimeProvider.System.GetUtcNow(), cancellationToken).ConfigureAwait(false);
            }

            var info = new EditChunkInfo(lastSeq, row?.CompactedThrough ?? 0, ops.Count);
            return new ChunkStoreData(chunk, ops, info, row?.Revision ?? ChunkStoreData.FirstRevision, states);
        }
        catch (Exception exception) when (exception is not ToyArtException and not OperationCanceledException)
        {
            throw ServerErrors.ChunkLoadFailed(chunk.ToString(), exception.Message);
        }
    }

    /// <inheritdoc/>
    public async Task<GameWorldData> LoadAsync(string worldId, CancellationToken cancellationToken)
    {
        try
        {
            var ops = await editOps.ListAsync(worldId, cancellationToken).ConfigureAwait(false);
            var states = await entities.ListAsync(worldId, cancellationToken).ConfigureAwait(false);
            var stored = flags is null ? null : await flags.ListAsync(worldId, cancellationToken).ConfigureAwait(false);
            return stored is null ? new GameWorldData(worldId, ops, states) : new GameWorldData(worldId, ops, states) { Flags = stored };
        }
        catch (Exception exception) when (exception is not ToyArtException and not OperationCanceledException)
        {
            throw ServerErrors.PersistenceLoadFailed($"Game World \"{worldId}\"", exception.Message);
        }
    }
}

/// <summary>Loads Player saves from the Game's database (M10 contract §10.3); any storage failure becomes TAE8938.</summary>
/// <param name="saves">The Player save repository.</param>
internal sealed class DatabasePlayerSaveStore(PlayerSaveRepository saves) : IPlayerSaveStore
{
    /// <inheritdoc/>
    public async Task<PlayerSave?> LoadAsync(string accountId, string worldId, CancellationToken cancellationToken)
    {
        try
        {
            return await saves.GetAsync(accountId, worldId, cancellationToken).ConfigureAwait(false);
        }
        catch (Exception exception) when (exception is not ToyArtException and not OperationCanceledException)
        {
            throw ServerErrors.PersistenceLoadFailed($"The Player save of Account {accountId} in Game World \"{worldId}\"", exception.Message);
        }
    }
}
