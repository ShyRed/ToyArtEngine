namespace ToyArtEngine.Server.Rooms;

/// <summary>The Critical Data delivery state of a member (M12 contract §10.2), kept by <c>Room.Critical.cs</c>.</summary>
internal sealed partial class RoomMember
{
    /// <summary>A <see cref="CriticalDelivery"/> no Room state has: the member gets the current state in the next Tick.</summary>
    public const int CriticalNeverDelivered = -1;

    /// <summary>
    /// The Room's Critical Data state this member was last sent (the Room counts its state changes):
    /// a member that missed a regeneration while it was away, or resumed on a new connection, gets
    /// the current state when it is back.
    /// </summary>
    public int CriticalDelivery { get; set; }
}
