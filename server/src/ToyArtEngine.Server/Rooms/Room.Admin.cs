using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;

namespace ToyArtEngine.Server.Rooms;

/// <summary>The admin seams of a Room (M17 contract §7.2): snapshots and kicks, applied on the Room's own thread.</summary>
internal sealed partial class Room
{
    /// <summary>When the Room opened; set by the Room manager.</summary>
    public DateTimeOffset CreatedAt { get; init; }

    /// <summary>The Room as the admin API shows it when it does not answer: its header and reserved seat count, no members.</summary>
    /// <param name="seats">The reserved seats (read under the manager's lock).</param>
    /// <returns>The snapshot.</returns>
    internal AdminRoomSnapshot HeaderSnapshot(int seats) =>
        new(Id, HostsOpenWorld, Level, IsPrivate, JoinCode, MaxPlayers, CreatedAt, Responding: false, seats, []);

    /// <summary>Applies an admin command; false for any other command.</summary>
    private bool ApplyAdmin(RoomCommand command, long nowMs)
    {
        switch (command)
        {
            case AdminSnapshotCommand snapshot:
                snapshot.Reply.TrySetResult(Snapshot());
                return true;
            case AdminKickCommand kick:
                kick.Reply.TrySetResult(Kick(kick, nowMs));
                return true;
            default:
                return false;
        }
    }

    private AdminRoomSnapshot Snapshot()
    {
        var members = _members.Values
            .Where(member => !member.IsGuestSeat)
            .OrderBy(member => member.JoinedAtMs)
            .ThenBy(member => member.Player.PlayerId)
            .Select(member => new AdminMemberSnapshot(
                member.Player.PlayerId,
                member.Player.AccountId,
                member.Player.DisplayName,
                member.GuestMembers.Count,
                member.Client?.ConnectionId,
                member.JoinedAtMs,
                member.RttMs))
            .ToArray();
        return new AdminRoomSnapshot(Id, HostsOpenWorld, Level, IsPrivate, JoinCode, MaxPlayers, CreatedAt, Responding: true, _members.Count, members, TickProfiler.Summarize());
    }

    /// <summary>
    /// Sends <c>Disconnect{ kicked, TAE8514 }</c> to the Player's connection, expires the Player (it
    /// cannot resume) and removes it with its guest seats, releasing the seat.
    /// </summary>
    private AdminKickOutcome? Kick(AdminKickCommand kick, long nowMs)
    {
        if (!_members.TryGetValue(kick.PlayerId, out var member))
        {
            return null;
        }

        member = member.PrimaryMember ?? member; // One connection: its guest seats go with it.
        var error = ServerErrors.KickedByAdmin(kick.Reason);
        member.Client?.Disconnect(DisconnectReason.Kicked, error);
        member.Player.Expire();
        RemoveMember(member, "kicked", releaseSeat: true, nowMs);
        RoomsLog.PlayerKicked(_logger, error.Code, member.Player.PlayerId, Id);
        return new AdminKickOutcome(member.Player.PlayerId, member.Player.AccountId);
    }
}
