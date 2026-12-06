using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// Guest seats in a Room (M20 §11.3, ADR 0102). A guest seat's member has its own Player Character
/// record, spawn, ownership and inventory, and shares its primary member's connection through a
/// <see cref="GuestSeatClient"/>: the primary member's Snapshot covers the whole connection, with
/// Interest Management centred on every Character of the connection. Guest seats follow their
/// primary: they drop, resume and expire with it, and leave with it. A Level change removes them
/// (the client seats them again after <c>LevelStart</c>). They keep no Player Save.
/// </summary>
internal sealed partial class Room
{
    /// <summary>
    /// Seats a reserved guest seat: refused <c>notInRoom</c> when its primary left meanwhile and
    /// <c>busy</c> while a Level change loads or waits for <c>LevelReady</c>, or while the primary
    /// member itself has not started on the Level; otherwise the member, its spawn and
    /// <c>LocalPlayerAdded</c>. A seat that is already a member (a repeated request) is answered again.
    /// Once the primary started, other members still loading the Level (<c>LevelFlow</c> Started) do
    /// not hold the seat back: it is placed at once.
    /// </summary>
    private void ApplyAddLocalPlayer(AddLocalPlayerCommand command, long nowMs)
    {
        var guest = command.Player;
        var primary = guest.Primary!;
        if (!ReferenceEquals(guest.Room, this) || !_members.TryGetValue(primary.PlayerId, out var primaryMember) || !ReferenceEquals(primaryMember.Player, primary))
        {
            RefuseGuestSeat(command, RoomRefusalReason.NotInRoom, ToyArtErrorCodes.RoomNotFound);
            return;
        }

        if (_members.TryGetValue(guest.PlayerId, out var seated) && ReferenceEquals(seated.Player, guest))
        {
            SendLocalPlayerAdded(command, seated.NetId);
            return;
        }

        if (LevelFlow is LevelFlowPhase.Loading or LevelFlowPhase.Waiting || primaryMember.AwaitingLevelStart)
        {
            RefuseGuestSeat(command, RoomRefusalReason.Busy, "");
            return;
        }

        DeclareComponents(guest.AccountId, command.Components);
        var netId = _nextNetId++;
        _entities[netId] = new ServerEntity(netId, guest.PlayerId, ServerTick) { IsPlayerCharacter = true };
        var member = new RoomMember(guest, new GuestSeatClient(command.Client), netId, synced: true)
        {
            JoinedAtMs = nowMs,
            RttMs = primaryMember.RttMs,
            PrimaryMember = primaryMember,
        };
        if (primaryMember.Client is null)
        {
            member.Client = null; // The connection dropped since the request: the seat waits for the resume with it.
            member.DisconnectedAtMs = primaryMember.DisconnectedAtMs;
        }

        _members[guest.PlayerId] = member;
        primaryMember.GuestMembers.Add(member);
        guest.NetId = netId;
        OnMemberJoinedAuthority(member, nowMs); // Places the Player Character: LocalPlayerAdded.spawn carries it.
        SendLocalPlayerAdded(command, netId);
        OnMemberJoinedGameplay(member, nowMs); // A session-only inventory (no Player Save, ADR 0102).
        OnMemberJoinedPersistence(member, nowMs);
        LocalPlayersLog.SeatJoined(_logger, guest.Seat, primary.PlayerId, Id, guest.PlayerId, netId);
    }

    /// <summary>Answers the request with the seat and where its Player Character stands now.</summary>
    private void SendLocalPlayerAdded(AddLocalPlayerCommand command, uint netId) =>
        command.Client.Send(new LocalPlayerAdded
        {
            RequestId = command.RequestId,
            Slot = command.Player.Seat,
            PlayerId = command.Player.PlayerId,
            PlayerNetId = netId,
            Spawn = _entities.TryGetValue(netId, out var character) ? character.Transform?.ToNet() : null,
        });

    private void RefuseGuestSeat(AddLocalPlayerCommand command, RoomRefusalReason reason, string code)
    {
        var guest = command.Player;
        _manager.ReleaseGuestSeat(guest);
        command.Client.Send(_manager.RefuseSeat(guest.Primary!, command.RequestId, guest.Seat, reason, code));
    }

    /// <summary>Removes every guest seat of <paramref name="primary"/> (it leaves the Room).</summary>
    private void RemoveGuestMembers(RoomMember primary, string reason, long nowMs)
    {
        if (primary.GuestMembers.Count == 0)
        {
            return;
        }

        foreach (var guest in primary.GuestMembers.ToList())
        {
            RemoveMember(guest, reason, releaseSeat: true, nowMs);
        }
    }

    /// <summary>A Level change removes every guest seat of the Room (M20 §11.3).</summary>
    private void RemoveAllGuestSeats(long nowMs)
    {
        foreach (var guest in _members.Values.Where(member => member.IsGuestSeat).ToList())
        {
            RemoveMember(guest, "levelChange", releaseSeat: true, nowMs);
        }
    }

    /// <summary>The primary member's connection dropped: its guest seats wait in the grace window with it.</summary>
    private void DisconnectGuests(RoomMember primary, long nowMs)
    {
        foreach (var guest in primary.GuestMembers)
        {
            if (guest.Client is null)
            {
                continue;
            }

            guest.Client = null;
            guest.DisconnectedAtMs = nowMs;
            OnMemberDisconnected(guest, nowMs);
        }
    }

    /// <summary>The primary member resumed on <paramref name="client"/>: its guest seats come back with it.</summary>
    private static void ResumeGuests(RoomMember primary, IRoomClient client)
    {
        foreach (var guest in primary.GuestMembers)
        {
            guest.Client = new GuestSeatClient(client);
            guest.DisconnectedAtMs = null;
        }
    }

    /// <summary>The primary member's RTT report is its guest seats' too (they share the connection).</summary>
    private static void ShareRtt(RoomMember primary)
    {
        foreach (var guest in primary.GuestMembers)
        {
            guest.RttMs = primary.RttMs;
        }
    }
}
