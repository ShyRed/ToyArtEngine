using ToyArtEngine.Protocol;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// One entry of a Room's inbox (ADR 0070): connections, the Room manager, the persistence writer and
/// the Room synchronization context post commands from any thread; only the Room's own Tick applies
/// them, in arrival order. Commands about one Player derive from <see cref="PlayerCommand"/>; the
/// Room's internal commands (continuations, loads, commits, shutdown) are in <c>RoomCommand.Internal.cs</c>.
/// </summary>
internal abstract record RoomCommand;

/// <summary>A command about one Player.</summary>
/// <param name="Player">The Player the command is about.</param>
internal abstract record PlayerCommand(Player Player) : RoomCommand;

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
/// <param name="Save">The Player save of (Account, Game World), loaded on the connection task before posting (M10 §10.3); null when none or persistence is off.</param>
/// <param name="SaveLoadFailed">True when that load failed (TAE8938): the member's save is never written in that World, so the real one is not overwritten.</param>
/// <param name="SaveWorldId">The Game World the save was loaded for ("" for none); null when unknown (taken as the Room's).</param>
/// <param name="SaveClock">The <see cref="Room.SaveClock"/> before the load read the database: Player saves the Room queued later are newer than <paramref name="Save"/>.</param>
internal sealed record JoinCommand(
    Player Player,
    IRoomClient Client,
    uint RequestId,
    string[] Components,
    int Epoch,
    bool FromAnotherRoom,
    Persistence.PlayerSave? Save = null,
    bool SaveLoadFailed = false,
    string? SaveWorldId = null,
    long SaveClock = 0) : PlayerCommand(Player);

/// <summary>The Player leaves: its Entities despawn now.</summary>
/// <param name="Player">The leaving Player.</param>
/// <param name="RequestId">The request to answer.</param>
/// <param name="Silent">True when it leaves to join another Room: no <c>RoomLeft</c> (it could overtake the new <c>RoomJoined</c>).</param>
internal sealed record LeaveCommand(Player Player, uint RequestId, bool Silent) : PlayerCommand(Player);

/// <summary>An Owner's state of its Entities, already decoded and limit-checked.</summary>
/// <param name="Player">The sender's Player.</param>
/// <param name="Client">The sending connection (Corrections and log lines).</param>
/// <param name="Update">The message.</param>
internal sealed record OwnedUpdateCommand(Player Player, IRoomClient Client, OwnedUpdate Update) : PlayerCommand(Player);

/// <summary>The Player's connection closed: its grace window starts.</summary>
/// <param name="Player">The Player.</param>
/// <param name="Client">The closed connection.</param>
internal sealed record DisconnectedCommand(Player Player, IRoomClient Client) : PlayerCommand(Player);

/// <summary>The Player came back on a new connection within the grace window: full Snapshot next.</summary>
/// <param name="Player">The Player.</param>
/// <param name="Client">The new connection.</param>
internal sealed record ResumedCommand(Player Player, IRoomClient Client) : PlayerCommand(Player);
