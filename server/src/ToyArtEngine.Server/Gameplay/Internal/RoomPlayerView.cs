using ToyArtEngine.Server.Rooms;

namespace ToyArtEngine.Server.Gameplay.Internal;

/// <summary>A Room member as Rule Handlers see it (<see cref="IRoomPlayer"/>), read live from the Room.</summary>
/// <param name="room">The Room.</param>
/// <param name="state">The member's gameplay state.</param>
internal sealed class RoomPlayerView(Room room, PlayerGameplay state) : IRoomPlayer
{
    private RoomMember Member
    {
        get
        {
            room.SyncContext.CheckOnRoomThread();
            return state.Member;
        }
    }

    /// <inheritdoc/>
    public int PlayerId => state.Member.Player.PlayerId;

    /// <inheritdoc/>
    public string AccountId => state.Member.Player.AccountId;

    /// <inheritdoc/>
    public string DisplayName => state.Member.Player.DisplayName;

    /// <inheritdoc/>
    public bool Connected => Member.Client is not null;

    /// <inheritdoc/>
    public int RttMs => Member.RttMs;

    /// <inheritdoc/>
    public uint CharacterNetId => state.Member.NetId;

    /// <inheritdoc/>
    public Vector3d? CharacterPosition =>
        room.Entities.TryGetValue(Member.NetId, out var character) && character.Transform is { } transform
            ? RoomEntitiesView.PositionOf(transform, room.GameplaySettings.ChunkSizeMeters)
            : null;

    /// <inheritdoc/>
    public IInventory Inventory => state.Inventory;

    /// <inheritdoc/>
    public IPlayerData Data => state.Data;

    /// <inheritdoc/>
    public IWorldFlags Flags => room.PlayerFlagsOf(state);

    /// <inheritdoc/>
    public bool IsGuestSeat => state.Member.Player.IsGuestSeat;

    /// <inheritdoc/>
    public IRoomPlayer? Primary =>
        Member.PrimaryMember is { } primary ? room.GameplayOf(primary.Player.PlayerId)?.View : null;
}
