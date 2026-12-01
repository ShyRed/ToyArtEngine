using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Rooms;

namespace ToyArtEngine.Server.Gameplay.Internal;

/// <summary>A Room as Rule Handlers see it (<see cref="IGameRoom"/>), an adapter over the Room's state.</summary>
/// <param name="room">The Room.</param>
/// <param name="tables">The loaded data tables.</param>
internal sealed class GameRoomView(Room room, IGameTables tables) : IGameRoom
{
    private readonly RoomEntitiesView _entities = new(room);

    /// <inheritdoc/>
    public string Id => room.Id;

    /// <inheritdoc/>
    public string Level => room.Level;

    /// <inheritdoc/>
    public string WorldId => room.WorldId;

    /// <inheritdoc/>
    public uint ServerTick => room.ServerTick;

    /// <inheritdoc/>
    public long ServerTimeMs => room.GameplayTimeMs;

    /// <inheritdoc/>
    public IReadOnlyList<IRoomPlayer> Players
    {
        get
        {
            room.SyncContext.CheckOnRoomThread();
            return room.GameplayPlayers();
        }
    }

    /// <inheritdoc/>
    public IRoomEntities Entities => _entities;

    /// <inheritdoc/>
    public IEditLayers Edits => room.EditLayers();

    /// <inheritdoc/>
    public IGameTables Tables => tables;

    /// <inheritdoc/>
    public void SendEvent<T>(GameEventDescriptor<T> gameEvent, T payload, IRoomPlayer? to = null)
    {
        room.SyncContext.CheckOnRoomThread();
        ArgumentNullException.ThrowIfNull(gameEvent);
        room.SendGameEvent(gameEvent.Tag, gameEvent.Payload.Encode(payload), to?.PlayerId);
    }

    /// <inheritdoc/>
    public Task ChangeLevelAsync(string level, LevelChangeReason reason = LevelChangeReason.Change)
    {
        room.SyncContext.CheckOnRoomThread();
        ArgumentNullException.ThrowIfNull(level);
        if (room.TryStartLevelChange(level, reason, out var loaded) is { } refused)
        {
            return Task.FromException(new InvalidOperationException(
                $"{refused.Code}: the Level change to \"{level}\" was refused ({refused.Params?.GetValueOrDefault("reason") ?? refused.Key})."));
        }

        return loaded;
    }
}

/// <summary>
/// The Edit Layers of a Room whose persistence side provides none (not wired yet, or no Game World):
/// nothing can be placed, removed or modified.
/// </summary>
internal sealed class UnavailableEditLayers : IEditLayers
{
    /// <summary>The one instance.</summary>
    public static UnavailableEditLayers Instance { get; } = new();

    /// <inheritdoc/>
    public IReadOnlyList<EditOperation> All => [];

    /// <inheritdoc/>
    public string Place(string prefab, Vector3d position, QuaternionD? rotation = null, string? stableId = null, IReadOnlyDictionary<string, byte[]>? components = null) =>
        throw new InvalidOperationException("This Room has no Edit Layers (persistence is not available).");

    /// <inheritdoc/>
    public bool Remove(string stableId) => false;

    /// <inheritdoc/>
    public bool Modify(string stableId, IReadOnlyDictionary<string, byte[]> components) => false;
}
