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
    /// <summary>The world-scope Flags (<c>world_flags</c>, M16 §18.4) by name; empty when none are stored.</summary>
    public IReadOnlyDictionary<string, int> Flags { get; init; } = new Dictionary<string, int>(StringComparer.Ordinal);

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
    /// Loads one Chunk of an Open World (M13 §11.2): its Edit Layer ops, <c>edit_chunks</c> row and
    /// persistent Entities; throws on a storage failure (TAE8959). The default filters <see cref="LoadAsync"/>.
    /// </summary>
    /// <param name="worldId">The Game World id.</param>
    /// <param name="chunk">The Chunk.</param>
    /// <param name="cancellationToken">Cancels the load.</param>
    /// <returns>The Chunk's stored state (empty when nothing is saved).</returns>
    Task<OpenWorld.Internal.ChunkStoreData> LoadChunkAsync(string worldId, ChunkKey chunk, CancellationToken cancellationToken) =>
        LoadChunkAsync(worldId, chunk, OpenWorld.Internal.ChunkLoadOptions.None, cancellationToken);

    /// <summary>
    /// <see cref="LoadChunkAsync(string, ChunkKey, CancellationToken)"/> that also reads the states of
    /// the Stable IDs homed in the Chunk and reserves seqs (<see cref="OpenWorld.Internal.ChunkLoadOptions"/>).
    /// The default filters <see cref="LoadAsync"/> and reserves nothing (it stores nothing).
    /// </summary>
    /// <param name="worldId">The Game World id.</param>
    /// <param name="chunk">The Chunk.</param>
    /// <param name="options">The homed Stable IDs and the reservation.</param>
    /// <param name="cancellationToken">Cancels the load.</param>
    /// <returns>The Chunk's stored state.</returns>
    async Task<OpenWorld.Internal.ChunkStoreData> LoadChunkAsync(
        string worldId, ChunkKey chunk, OpenWorld.Internal.ChunkLoadOptions options, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(options);
        return OpenWorld.Internal.ChunkStoreData.FromWorld(await LoadAsync(worldId, cancellationToken).ConfigureAwait(false), chunk, options.StableIds);
    }

    /// <summary>
    /// Loads only the world-scope Flags of <paramref name="worldId"/> (an Open World Room, which loads
    /// its Chunks one by one, M16 §18.4); throws on a storage failure. The default reads <see cref="LoadAsync"/>.
    /// </summary>
    /// <param name="worldId">The Game World id.</param>
    /// <param name="cancellationToken">Cancels the load.</param>
    /// <returns>The Flags by name.</returns>
    async Task<IReadOnlyDictionary<string, int>> LoadFlagsAsync(string worldId, CancellationToken cancellationToken) =>
        (await LoadAsync(worldId, cancellationToken).ConfigureAwait(false)).Flags;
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
