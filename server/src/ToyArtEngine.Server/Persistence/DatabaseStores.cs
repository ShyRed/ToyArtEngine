using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Storage;

namespace ToyArtEngine.Server.Persistence;

/// <summary>
/// Loads Game Worlds from the Game's database (M10 contract §10.3): Edit ops in Chunk, then seq
/// order, and persisted Entity states. Any storage failure becomes TAE8938.
/// </summary>
/// <param name="editOps">The Edit op repository.</param>
/// <param name="entities">The Entity state repository.</param>
/// <param name="chunks">The per-Chunk reads of Open Worlds (M13 §11.2); null filters a whole Game World load.</param>
internal sealed class DatabaseWorldStore(EditOpRepository editOps, WorldEntityRepository entities, ChunkReads? chunks = null) : IWorldStore
{
    /// <inheritdoc/>
    public async Task<OpenWorld.Internal.ChunkStoreData> LoadChunkAsync(string worldId, World.ChunkKey chunk, CancellationToken cancellationToken)
    {
        try
        {
            return chunks is null
                ? OpenWorld.Internal.ChunkStoreData.FromWorld(await LoadAsync(worldId, cancellationToken).ConfigureAwait(false), chunk)
                : await chunks.LoadChunkAsync(worldId, chunk, cancellationToken).ConfigureAwait(false);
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
