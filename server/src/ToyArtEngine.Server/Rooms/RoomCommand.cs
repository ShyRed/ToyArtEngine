using ToyArtEngine.Protocol;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// One entry of a Room's inbox (ADR 0070): connections and the Room manager post commands from any
/// thread; only the Room's own Tick applies them, in arrival order.
/// </summary>
/// <param name="Player">The Player the command is about.</param>
internal abstract record RoomCommand(Player Player);

/// <summary>A reserved seat becomes a member: Player Character record, <c>RoomJoined</c>, full Snapshot.</summary>
/// <param name="Player">The joining Player.</param>
/// <param name="Client">Its connection.</param>
/// <param name="RequestId">The request to answer.</param>
/// <param name="Components">Replicated Component names the client declared.</param>
/// <param name="Epoch">The Player's join epoch when the seat was reserved; a later reservation supersedes this join.</param>
/// <param name="FromAnotherRoom">
/// True when the Player sat in another Room at the reservation: owned updates for the old Room may
/// still be in flight, so the member ignores updates until the client reports its new Net Id in this Room's Level.
/// </param>
internal sealed record JoinCommand(Player Player, IRoomClient Client, uint RequestId, string[] Components, int Epoch, bool FromAnotherRoom) : RoomCommand(Player);

/// <summary>The Player leaves: its Entities despawn now.</summary>
/// <param name="Player">The leaving Player.</param>
/// <param name="RequestId">The request to answer.</param>
/// <param name="Silent">True when it leaves to join another Room: no <c>RoomLeft</c> (it could overtake the new <c>RoomJoined</c>).</param>
internal sealed record LeaveCommand(Player Player, uint RequestId, bool Silent) : RoomCommand(Player);

/// <summary>An Owner's state of its Entities, already decoded and limit-checked.</summary>
/// <param name="Player">The sender's Player.</param>
/// <param name="Client">The sending connection (Corrections and log lines).</param>
/// <param name="Update">The message.</param>
internal sealed record OwnedUpdateCommand(Player Player, IRoomClient Client, OwnedUpdate Update) : RoomCommand(Player);

/// <summary>The Player's connection closed: its grace window starts.</summary>
/// <param name="Player">The Player.</param>
/// <param name="Client">The closed connection.</param>
internal sealed record DisconnectedCommand(Player Player, IRoomClient Client) : RoomCommand(Player);

/// <summary>The Player came back on a new connection within the grace window: full Snapshot next.</summary>
/// <param name="Player">The Player.</param>
/// <param name="Client">The new connection.</param>
internal sealed record ResumedCommand(Player Player, IRoomClient Client) : RoomCommand(Player);
