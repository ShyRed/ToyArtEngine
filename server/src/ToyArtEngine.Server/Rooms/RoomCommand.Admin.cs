using ToyArtEngine.Server.Diagnostics;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// A command of the admin API (M17 contract §7.2). The Room applies it before anything else in its
/// Tick, even while its first Level is still loading, so a read answers as soon as the Room ticks.
/// </summary>
internal abstract record AdminCommand : RoomCommand;

/// <summary>Reads the Room's header and members on its own thread.</summary>
/// <param name="Reply">Completed with the snapshot.</param>
internal sealed record AdminSnapshotCommand(TaskCompletionSource<AdminRoomSnapshot> Reply) : AdminCommand;

/// <summary>Removes a Player (and its connection's guest seats) with <c>Disconnect{ kicked, TAE8514 }</c>.</summary>
/// <param name="PlayerId">The Player id; a guest seat's id kicks its connection's primary Player.</param>
/// <param name="Reason">The admin's reason, or null for the default text.</param>
/// <param name="Reply">Completed with the kicked Player, or null when the Room has no such Player.</param>
internal sealed record AdminKickCommand(int PlayerId, string? Reason, TaskCompletionSource<AdminKickOutcome?> Reply) : AdminCommand;

/// <summary>A Room as the admin API lists it, read on the Room's thread (or from its header when it did not answer).</summary>
/// <param name="RoomId">The Room id.</param>
/// <param name="OpenWorld">True for an Open World Room (M13).</param>
/// <param name="Level">The Level key.</param>
/// <param name="IsPrivate">True for a private Room.</param>
/// <param name="JoinCode">The Join Code.</param>
/// <param name="MaxPlayers">Its seats.</param>
/// <param name="CreatedAt">When it opened.</param>
/// <param name="Responding">False when it did not answer in time.</param>
/// <param name="PlayerCount">Its members (guest seats included); the reserved seats when it did not answer.</param>
/// <param name="Members">Its primary members; empty when it did not answer.</param>
/// <param name="TickProfile">Its Tick and Tick phase timings over the last Ticks (M18 §5.4); null when it did not answer.</param>
internal sealed record AdminRoomSnapshot(
    string RoomId,
    bool OpenWorld,
    string Level,
    bool IsPrivate,
    string JoinCode,
    int MaxPlayers,
    DateTimeOffset CreatedAt,
    bool Responding,
    int PlayerCount,
    IReadOnlyList<AdminMemberSnapshot> Members,
    RoomTickProfile? TickProfile = null);

/// <summary>One primary member of a Room.</summary>
/// <param name="PlayerId">The Player id.</param>
/// <param name="AccountId">The Account id.</param>
/// <param name="DisplayName">The display name.</param>
/// <param name="GuestSeats">The guest seats its connection holds in the Room.</param>
/// <param name="ConnectionId">The connection id, or null in the grace window.</param>
/// <param name="JoinedAtMs">Server Unix ms of the join.</param>
/// <param name="RttMs">The reported RTT, 0 when unknown.</param>
internal sealed record AdminMemberSnapshot(int PlayerId, string AccountId, string DisplayName, int GuestSeats, string? ConnectionId, long JoinedAtMs, int RttMs);

/// <summary>The Player an admin kick removed.</summary>
/// <param name="PlayerId">Its Player id.</param>
/// <param name="AccountId">Its Account.</param>
internal sealed record AdminKickOutcome(int PlayerId, string AccountId);
