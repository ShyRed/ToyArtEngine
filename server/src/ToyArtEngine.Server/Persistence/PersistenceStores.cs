using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Persistence;

/// <summary>One persisted networked Entity of a Game World (<c>world_entities</c>, M10 §10.2).</summary>
/// <param name="StableId">The Stable ID.</param>
/// <param name="Prefab">The Prefab.</param>
/// <param name="Chunk">The Chunk it is in.</param>
/// <param name="Position">The absolute position in metres.</param>
/// <param name="Rotation">The rotation.</param>
/// <param name="Components">Component blobs by Component name.</param>
internal sealed record PersistedEntity(
    string StableId, string Prefab, ChunkKey Chunk, Vector3d Position, QuaternionD Rotation, IReadOnlyDictionary<string, byte[]> Components);

/// <summary>A loaded Game World: its Edit ops (Chunk, then seq order) and persisted Entity states.</summary>
/// <param name="WorldId">The Game World id.</param>
/// <param name="EditOps">Every Edit op.</param>
/// <param name="Entities">Every persisted Entity state.</param>
internal sealed record GameWorldData(string WorldId, IReadOnlyList<EditOperation> EditOps, IReadOnlyList<PersistedEntity> Entities)
{
    /// <summary>A Game World with nothing saved yet.</summary>
    /// <param name="worldId">The Game World id.</param>
    /// <returns>The empty World.</returns>
    public static GameWorldData Empty(string worldId) => new(worldId, [], []);
}

/// <summary>A Player save (<c>player_saves</c>, WLD-06): where the Player Character was, the inventory and the Game data.</summary>
/// <param name="AccountId">The Account.</param>
/// <param name="WorldId">The Game World.</param>
/// <param name="Level">The Level the Player was on.</param>
/// <param name="Position">The absolute position in metres.</param>
/// <param name="Rotation">The rotation.</param>
/// <param name="Inventory">The inventory slots.</param>
/// <param name="Data">The <c>IPlayerData</c> entries (payload bytes by key).</param>
internal sealed record PlayerSave(
    string AccountId, string WorldId, string Level, Vector3d Position, QuaternionD Rotation, IReadOnlyList<InventorySlotState> Inventory, IReadOnlyDictionary<string, byte[]> Data);

/// <summary>Loads Game Worlds (M10 §10.3); off the Room thread.</summary>
internal interface IWorldStore
{
    /// <summary>Loads <paramref name="worldId"/>; throws on a storage failure (TAE8938).</summary>
    /// <param name="worldId">The Game World id.</param>
    /// <param name="cancellationToken">Cancels the load.</param>
    /// <returns>The Game World (empty when nothing is saved).</returns>
    Task<GameWorldData> LoadAsync(string worldId, CancellationToken cancellationToken);

    /// <summary>
    /// Loads one Chunk of an Open World (M13 §11.2): its Edit ops, <c>edit_chunks</c> row and
    /// persistent Entities; throws on a storage failure (TAE8938). Stores without per-Chunk data
    /// answer an empty Chunk.
    /// </summary>
    /// <param name="worldId">The Game World id.</param>
    /// <param name="chunk">The Chunk.</param>
    /// <param name="cancellationToken">Cancels the load.</param>
    /// <returns>The Chunk's stored state (empty when nothing is saved).</returns>
    Task<ChunkWorldData> LoadChunkAsync(string worldId, ChunkKey chunk, CancellationToken cancellationToken) =>
        Task.FromResult(ChunkWorldData.Empty);
}

/// <summary>One stored Chunk of an Open World (M13 §11.2).</summary>
/// <param name="Ops">Its Edit ops in seq order.</param>
/// <param name="Info">Its <c>edit_chunks</c> row (all zero when it has none).</param>
/// <param name="Revision">Its Critical Data revision (<c>edit_chunks.revision</c>, 1 when it has no row).</param>
/// <param name="Entities">Its persisted Entity states.</param>
internal sealed record ChunkWorldData(IReadOnlyList<EditOperation> Ops, OpenWorld.Internal.EditChunkInfo Info, uint Revision, IReadOnlyList<PersistedEntity> Entities)
{
    /// <summary>A Chunk with nothing saved.</summary>
    public static ChunkWorldData Empty { get; } = new([], new OpenWorld.Internal.EditChunkInfo(0, 0, 0), 1, []);
}

/// <summary>Loads Player saves (M10 §10.3); off the Room thread.</summary>
internal interface IPlayerSaveStore
{
    /// <summary>Loads the save of (<paramref name="accountId"/>, <paramref name="worldId"/>); throws on a storage failure (TAE8938).</summary>
    /// <param name="accountId">The Account.</param>
    /// <param name="worldId">The Game World.</param>
    /// <param name="cancellationToken">Cancels the load.</param>
    /// <returns>The save, or null when there is none.</returns>
    Task<PlayerSave?> LoadAsync(string accountId, string worldId, CancellationToken cancellationToken);
}

/// <summary>
/// Graceful shutdown of the Rooms and the writer (M10 §10.7 steps 2–3), run by the realtime
/// shutdown after Hellos are refused and before connections close.
/// </summary>
internal interface IRoomShutdown
{
    /// <summary>Final batches and Player saves of every Room, then drains the writer, within <paramref name="budget"/>.</summary>
    /// <param name="budget">The shutdown budget (<c>Persistence:ShutdownTimeout</c>).</param>
    /// <param name="cancellationToken">The host's stop token.</param>
    /// <returns>The shutdown.</returns>
    Task ShutdownAsync(TimeSpan budget, CancellationToken cancellationToken);
}

/// <summary>A store with nothing saved (persistence not wired yet, or <c>Scope = None</c>).</summary>
internal sealed class EmptyWorldStore : IWorldStore
{
    /// <inheritdoc/>
    public Task<GameWorldData> LoadAsync(string worldId, CancellationToken cancellationToken) => Task.FromResult(GameWorldData.Empty(worldId));
}

/// <summary>A store without Player saves.</summary>
internal sealed class EmptyPlayerSaveStore : IPlayerSaveStore
{
    /// <inheritdoc/>
    public Task<PlayerSave?> LoadAsync(string accountId, string worldId, CancellationToken cancellationToken) => Task.FromResult<PlayerSave?>(null);
}

/// <summary>A shutdown with nothing to write.</summary>
internal sealed class NoRoomShutdown : IRoomShutdown
{
    /// <inheritdoc/>
    public Task ShutdownAsync(TimeSpan budget, CancellationToken cancellationToken) => Task.CompletedTask;
}
