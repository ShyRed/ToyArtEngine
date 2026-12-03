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
/// <param name="editChunks">The per-Chunk Edit Layer state (M13), or null before migration 0004 is wired (tests).</param>
internal sealed class DatabaseWorldStore(EditOpRepository editOps, WorldEntityRepository entities, EditChunkRepository? editChunks = null) : IWorldStore
{
    /// <inheritdoc/>
    public async Task<ChunkWorldData> LoadChunkAsync(string worldId, ChunkKey chunk, CancellationToken cancellationToken)
    {
        try
        {
            var ops = await editOps.ListChunkAsync(worldId, chunk, cancellationToken).ConfigureAwait(false);
            var row = editChunks is null ? null : await editChunks.GetAsync(worldId, chunk, cancellationToken).ConfigureAwait(false);
            var states = await entities.ListChunkAsync(worldId, chunk, cancellationToken).ConfigureAwait(false);
            var lastSeq = Math.Max(row?.LastSeq ?? 0, ops.Count > 0 ? ops[^1].Seq : 0);
            var info = new EditChunkInfo(lastSeq, row?.CompactedThrough ?? 0, ops.Count);
            return new ChunkWorldData(ops, info, row?.Revision ?? 1, states);
        }
        catch (Exception exception) when (exception is not ToyArtException and not OperationCanceledException)
        {
            throw ServerErrors.PersistenceLoadFailed($"Chunk {chunk} of Game World \"{worldId}\"", exception.Message);
        }
    }

    /// <inheritdoc/>
    public async Task<GameWorldData> LoadAsync(string worldId, CancellationToken cancellationToken)
    {
        try
        {
            var ops = await editOps.ListAsync(worldId, cancellationToken).ConfigureAwait(false);
            var states = await entities.ListAsync(worldId, cancellationToken).ConfigureAwait(false);
            return new GameWorldData(worldId, ops, states);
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
