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
    public IEditLayers Edits => room.EditLayers;

    /// <inheritdoc/>
    public IGameTables Tables => tables;

    /// <inheritdoc/>
    public IWorldFlags Flags => room.WorldFlags;

    /// <inheritdoc/>
    public IWorldTransformations Transformations => room.Transformations;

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
        return room.ChangeLevelAsync(level, reason);
    }
}
