using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Gameplay;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// The Room as an Entity message handler sees it when the gameplay stream supplies no view of its
/// own (<c>Room.ProvideGameRoom</c>): everything authority owns (members, Entities, events, Level
/// changes). Edit Layers and data tables belong to other streams and throw here. Room thread only.
/// </summary>
/// <param name="room">The Room.</param>
internal sealed class AuthorityGameRoom(Room room) : IGameRoom
{
    /// <inheritdoc/>
    public string Id => room.Id;

    /// <inheritdoc/>
    public string Level => room.Level;

    /// <inheritdoc/>
    public string WorldId => room.WorldId;

    /// <inheritdoc/>
    public uint ServerTick => room.ServerTick;

    /// <inheritdoc/>
    public long ServerTimeMs => room.CurrentTimeMs;

    /// <inheritdoc/>
    public IReadOnlyList<IRoomPlayer> Players => [.. room.Members.Values.Select(room.PlayerView)];

    /// <inheritdoc/>
    public IRoomEntities Entities { get; } = new RoomEntitiesView(room);

    /// <inheritdoc/>
    public IEditLayers Edits => throw new NotSupportedException("Edit Layers are provided by the persistence integration of the Room.");

    /// <inheritdoc/>
    public IGameTables Tables => throw new NotSupportedException("Data tables are provided by the gameplay integration of the Room.");

    /// <inheritdoc/>
    public void SendEvent<T>(GameEventDescriptor<T> gameEvent, T payload, IRoomPlayer? to = null)
    {
        ArgumentNullException.ThrowIfNull(gameEvent);
        var message = new GameEvent { ServerTick = room.ServerTick, EventTag = gameEvent.Tag, Payload = gameEvent.Payload.Encode(payload) };
        foreach (var member in room.Members.Values)
        {
            if (to is null || member.Player.PlayerId == to.PlayerId)
            {
                member.Client?.Send(message);
            }
        }
    }

    /// <inheritdoc/>
    public Task ChangeLevelAsync(string level, LevelChangeReason reason = LevelChangeReason.Change) => room.ChangeLevelAsync(level, reason);
}

/// <summary>A member as an Entity message handler sees it (authority's fallback view; inventory and data belong to the gameplay stream).</summary>
/// <param name="room">The Room.</param>
/// <param name="member">The member.</param>
internal sealed class AuthorityRoomPlayer(Room room, RoomMember member) : IRoomPlayer
{
    /// <inheritdoc/>
    public int PlayerId => member.Player.PlayerId;

    /// <inheritdoc/>
    public string AccountId => member.Player.AccountId;

    /// <inheritdoc/>
    public string DisplayName => member.Player.DisplayName;

    /// <inheritdoc/>
    public bool Connected => member.Client is not null;

    /// <inheritdoc/>
    public int RttMs => member.RttMs;

    /// <inheritdoc/>
    public uint CharacterNetId => member.NetId;

    /// <inheritdoc/>
    public Vector3d? CharacterPosition => room.PositionOf(member.NetId);

    /// <inheritdoc/>
    public IInventory Inventory => throw new NotSupportedException("Inventories are provided by the gameplay integration of the Room.");

    /// <inheritdoc/>
    public IPlayerData Data => throw new NotSupportedException("Player data is provided by the gameplay integration of the Room.");
}
