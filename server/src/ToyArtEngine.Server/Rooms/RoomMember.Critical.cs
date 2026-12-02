namespace ToyArtEngine.Server.Rooms;

/// <summary>The Critical Data delivery state of a member (M12 contract §10.2), kept by <c>Room.Critical.cs</c>.</summary>
internal sealed partial class RoomMember
{
    /// <summary>
    /// The Room's Critical Data state this member was last sent (the Room counts its state changes):
    /// a member that missed a regeneration while it was away gets the current state when it is back.
    /// </summary>
    public int CriticalDelivery { get; set; }
}
