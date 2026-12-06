using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;

namespace ToyArtEngine.Server.Rooms;

/// <summary>What the connection does with an <c>AddLocalPlayer</c> after the Room manager saw it.</summary>
/// <param name="Refusal">The <c>LocalPlayerRefused</c> to send at once, or null.</param>
/// <param name="Malformed">The TAE8965 error that closes the connection, or null.</param>
internal readonly record struct LocalSeatAnswer(LocalPlayerRefused? Refusal, ToyArtException? Malformed)
{
    /// <summary>The seat was reserved; <c>LocalPlayerAdded</c> comes from the Room's next Tick.</summary>
    public static LocalSeatAnswer Posted => default;
}

/// <summary>
/// Guest seats (M20 §11.3, ADR 0102): a connection's primary Player seats Local Players 1–3 in its
/// Room. Seats are keyed <c>accountId#seat</c> and reserved under the manager's lock like any seat, so
/// they count against the Room's limit; the Room applies the reservation at its next Tick.
/// </summary>
internal sealed partial class RoomManager
{
    /// <summary>
    /// Answers <c>AddLocalPlayer</c>: a slot outside 1–3 (or a fifth Player) is malformed (TAE8965); a
    /// slot this connection already holds is answered again (see <see cref="RepeatAddLocalPlayer"/>); a
    /// primary Player in no Room is refused <c>notInRoom</c>, a full Room <c>full</c> (TAE8964);
    /// otherwise the guest seat is reserved (the Room refuses it <c>busy</c> during a Level change).
    /// </summary>
    /// <param name="primary">The connection's primary Player.</param>
    /// <param name="client">The connection.</param>
    /// <param name="request">The request.</param>
    /// <param name="createGuest">Creates the guest seat Player (<c>PlayerRegistry.CreateGuest</c>).</param>
    /// <returns>What the connection does next.</returns>
    public LocalSeatAnswer AddLocalPlayer(Player primary, IRoomClient client, AddLocalPlayer request, Func<Player, int, Player> createGuest)
    {
        ArgumentNullException.ThrowIfNull(primary);
        ArgumentNullException.ThrowIfNull(client);
        ArgumentNullException.ThrowIfNull(request);
        ArgumentNullException.ThrowIfNull(createGuest);
        var slot = request.Slot;
        lock (_gate)
        {
            if (slot < 1 || slot >= Player.MaxPlayersPerConnection)
            {
                return new(null, ServerErrors.LocalPlayerMalformed($"slot {slot} is not a Local Player slot 1–3"));
            }

            if (primary.GuestAt(slot) is { } held)
            {
                return RepeatAddLocalPlayer(primary, held, client, request);
            }

            if (primary.Guests.Count + 1 >= Player.MaxPlayersPerConnection)
            {
                return new(null, ServerErrors.LocalPlayerMalformed("a connection carries at most 4 Players"));
            }

            if (primary.Room is not { } room || room.IsClosed)
            {
                return RefuseSeat(primary, request, RoomRefusalReason.NotInRoom, ServerErrors.RoomNotFound("The Player is in no Room; join one before adding Local Players."));
            }

            if (room.Seats.Count >= room.MaxPlayers)
            {
                return RefuseSeat(primary, request, RoomRefusalReason.Full, ServerErrors.LocalPlayerRoomFull(slot, room.MaxPlayers));
            }

            var guest = createGuest(primary, slot);
            room.Seats[guest.SeatKey] = guest;
            primary.SetGuest(guest);
            guest.Room = room;
            room.Post(new AddLocalPlayerCommand(guest, client, request.RequestId, request.Components));
            return LocalSeatAnswer.Posted;
        }
    }

    /// <summary>
    /// A repeated <c>AddLocalPlayer</c> for a slot the connection already holds (the client retried
    /// after its request timed out, or re-added a seat a resumed Welcome did not list yet): a seat the
    /// Room applied is answered <c>LocalPlayerAdded</c> again with the new request id at the Room's next
    /// Tick; a reservation the Room has not applied yet is refused <c>busy</c>, so the client tries again.
    /// Under the lock.
    /// </summary>
    private LocalSeatAnswer RepeatAddLocalPlayer(Player primary, Player held, IRoomClient client, AddLocalPlayer request)
    {
        if (held.NetId == 0 || held.Room is not { } room || room.IsClosed)
        {
            return new(RefuseSeat(primary, request.RequestId, request.Slot, RoomRefusalReason.Busy, ""), null);
        }

        room.Post(new AddLocalPlayerCommand(held, client, request.RequestId, request.Components));
        return LocalSeatAnswer.Posted;
    }

    /// <summary>Answers <c>RemoveLocalPlayer</c>: releases the slot's guest seat now; the Room removes its member at the next Tick. An unseated slot is ignored (the client may race a removal).</summary>
    /// <param name="primary">The connection's primary Player.</param>
    /// <param name="slot">The Local Player slot.</param>
    public void RemoveLocalPlayer(Player primary, int slot)
    {
        ArgumentNullException.ThrowIfNull(primary);
        lock (_gate)
        {
            if (primary.GuestAt(slot) is not { } guest)
            {
                return;
            }

            var room = guest.Room;
            ReleaseGuestSeatLocked(guest);
            room?.Post(new LeaveCommand(guest, 0, Silent: true));
        }
    }

    /// <summary>Releases a guest seat a Room removed (its primary left, a Level change, a removal); a Room calls it from its Tick.</summary>
    /// <param name="guest">The guest seat.</param>
    internal void ReleaseGuestSeat(Player guest)
    {
        lock (_gate)
        {
            ReleaseGuestSeatLocked(guest);
        }
    }

    /// <summary>Releases every guest seat of <paramref name="primary"/> (it leaves its Room); under the lock.</summary>
    private static void ReleaseGuestSeatsLocked(Player primary)
    {
        foreach (var guest in primary.Guests)
        {
            ReleaseGuestSeatLocked(guest);
        }
    }

    /// <summary>Forgets the guest seat in its Room's seat table and in its primary's slots; under the lock.</summary>
    private static void ReleaseGuestSeatLocked(Player guest)
    {
        if (guest.Primary is not { } primary)
        {
            return;
        }

        if (ReferenceEquals(primary.GuestAt(guest.Seat), guest))
        {
            primary.RemoveGuest(guest.Seat);
        }

        if (guest.Room is { } room)
        {
            if (room.Seats.TryGetValue(guest.SeatKey, out var seated) && ReferenceEquals(seated, guest))
            {
                room.Seats.Remove(guest.SeatKey);
            }

            guest.Room = null;
        }
    }

    /// <summary>Logs a refused guest seat and builds its <c>LocalPlayerRefused</c>.</summary>
    /// <param name="primary">The connection's primary Player.</param>
    /// <param name="requestId">The request to answer.</param>
    /// <param name="slot">The Local Player slot.</param>
    /// <param name="reason">Why.</param>
    /// <param name="code">The TAE code to log ("" for none).</param>
    /// <returns>The refusal to send.</returns>
    internal LocalPlayerRefused RefuseSeat(Player primary, uint requestId, int slot, RoomRefusalReason reason, string code)
    {
        LocalPlayersLog.SeatRefused(_logger, code, slot, primary.PlayerId, reason);
        return new LocalPlayerRefused { RequestId = requestId, Slot = slot, Reason = reason };
    }

    private LocalSeatAnswer RefuseSeat(Player primary, AddLocalPlayer request, RoomRefusalReason reason, ToyArtException error) =>
        new(RefuseSeat(primary, request.RequestId, request.Slot, reason, error.Code), null);
}
