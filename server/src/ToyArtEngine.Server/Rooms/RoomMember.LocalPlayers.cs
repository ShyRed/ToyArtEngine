namespace ToyArtEngine.Server.Rooms;

/// <summary>The guest seats of a member's connection (M20 §11.3), kept by <c>Room.LocalPlayers.cs</c>.</summary>
internal sealed partial class RoomMember
{
    /// <summary>True for the member of a guest seat.</summary>
    public bool IsGuestSeat => Player.IsGuestSeat;

    /// <summary>The primary Player's member of a guest seat's member; null for a primary member.</summary>
    public RoomMember? PrimaryMember { get; set; }

    /// <summary>The members of this primary member's guest seats (empty for a guest seat).</summary>
    public List<RoomMember> GuestMembers { get; } = [];

    /// <summary>
    /// True when <paramref name="playerId"/> is this member's Player or one of its guest seats: its
    /// connection simulates what they own, so a Snapshot never echoes it.
    /// </summary>
    /// <param name="playerId">A Player id (an Entity's Owner).</param>
    /// <returns>True for a Player of this member's connection.</returns>
    public bool IsConnectionPlayer(int playerId)
    {
        if (playerId == Player.PlayerId)
        {
            return true;
        }

        foreach (var guest in GuestMembers)
        {
            if (guest.Player.PlayerId == playerId)
            {
                return true;
            }
        }

        return false;
    }
}
