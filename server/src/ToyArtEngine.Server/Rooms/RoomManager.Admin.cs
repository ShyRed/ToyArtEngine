using ToyArtEngine.Protocol;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// The admin seams of the Room manager (M17 contract §5.2, §7.2): Room snapshots read on each Room's
/// own thread with a timeout, admin kicks, Server Notices to a Room's members and the Room counts
/// of the <c>toyart.rooms.active</c> gauge.
/// </summary>
internal sealed partial class RoomManager
{
    /// <summary>How long an admin read or kick waits for a Room to answer (TUNED).</summary>
    public static readonly TimeSpan AdminReadTimeout = TimeSpan.FromSeconds(2);

    /// <summary>
    /// Every open Room, sorted by creation time, each read on its own thread. A Room that does not
    /// answer within <see cref="AdminReadTimeout"/> is listed from its header with <c>Responding</c>
    /// false and no members. The Rooms are asked in parallel.
    /// </summary>
    /// <param name="cancellationToken">Aborts the wait.</param>
    /// <returns>The snapshots.</returns>
    public async Task<IReadOnlyList<AdminRoomSnapshot>> SnapshotAsync(CancellationToken cancellationToken)
    {
        var rooms = AdminHeaders();
        var snapshots = await Task.WhenAll(rooms.Select(room => ReadAsync(room.Room, room.Seats, cancellationToken))).ConfigureAwait(false);
        return [.. snapshots.OrderBy(snapshot => snapshot.CreatedAt).ThenBy(snapshot => snapshot.RoomId, StringComparer.Ordinal)];
    }

    /// <summary>One open Room read on its own thread (or its header when it does not answer), or null when no open Room has that id.</summary>
    /// <param name="roomId">The Room id.</param>
    /// <param name="cancellationToken">Aborts the wait.</param>
    /// <returns>The snapshot, or null.</returns>
    public async Task<AdminRoomSnapshot?> SnapshotAsync(string roomId, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(roomId);
        var header = AdminHeaders().Find(room => room.Room.Id == roomId);
        return header.Room is null ? null : await ReadAsync(header.Room, header.Seats, cancellationToken).ConfigureAwait(false);
    }

    /// <summary>
    /// Kicks a Player from a Room on the Room's thread: <c>Disconnect{ kicked, TAE8514 }</c>, then the
    /// Player and its connection's guest seats leave (M17 §7.2).
    /// </summary>
    /// <param name="roomId">The Room id.</param>
    /// <param name="playerId">The Player id.</param>
    /// <param name="reason">The admin's reason, or null.</param>
    /// <param name="cancellationToken">Aborts the wait.</param>
    /// <returns>The kicked Player, or null when the Room or the Player does not exist.</returns>
    /// <exception cref="TimeoutException">The Room did not answer within <see cref="AdminReadTimeout"/> (the kick still applies when it ticks).</exception>
    public async Task<AdminKickOutcome?> KickAsync(string roomId, int playerId, string? reason, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(roomId);
        Room? room;
        lock (_gate)
        {
            room = _rooms.Find(candidate => candidate.Id == roomId);
        }

        if (room is null)
        {
            return null;
        }

        var reply = new TaskCompletionSource<AdminKickOutcome?>(TaskCreationOptions.RunContinuationsAsynchronously);
        room.Post(new AdminKickCommand(playerId, reason, reply));
        return await reply.Task.WaitAsync(AdminReadTimeout, _time, cancellationToken).ConfigureAwait(false);
    }

    /// <summary>
    /// Queues a <c>ServerNotice</c> to every connection with a seat in the Room (one per connection:
    /// guest seats share their primary's), through the normal send path.
    /// </summary>
    /// <param name="roomId">The Room id.</param>
    /// <param name="text">The notice text.</param>
    /// <returns>The connections it was queued to, or null when no open Room has that id.</returns>
    public int? Broadcast(string roomId, string text)
    {
        ArgumentNullException.ThrowIfNull(roomId);
        ArgumentNullException.ThrowIfNull(text);
        List<IRoomClient> clients;
        lock (_gate)
        {
            if (_rooms.Find(candidate => candidate.Id == roomId) is not { } room)
            {
                return null;
            }

            clients = [.. room.Seats.Values
                .Where(player => !player.IsGuestSeat && ReferenceEquals(player.Room, room))
                .Select(player => player.Client)
                .OfType<IRoomClient>()
                .Distinct()];
        }

        foreach (var client in clients)
        {
            client.Send(new ServerNotice { Text = text });
        }

        return clients.Count;
    }

    /// <summary>The open Rooms per kind (<c>room</c>, <c>openWorld</c>) for the <c>toyart.rooms.active</c> gauge.</summary>
    /// <returns>One entry per kind that has open Rooms.</returns>
    public IReadOnlyList<KeyValuePair<string, int>> CountByKind()
    {
        lock (_gate)
        {
            return [.. _rooms
                .GroupBy(room => KindOf(room))
                .OrderBy(group => group.Key, StringComparer.Ordinal)
                .Select(group => new KeyValuePair<string, int>(group.Key, group.Count()))];
        }
    }

    /// <summary>The admin API's name of a Room's kind.</summary>
    /// <param name="openWorld">True for an Open World Room.</param>
    /// <returns><c>openWorld</c> or <c>room</c>.</returns>
    public static string KindName(bool openWorld) => openWorld ? "openWorld" : "room";

    private static string KindOf(Room room) => KindName(room.HostsOpenWorld);

    private List<(Room Room, int Seats)> AdminHeaders()
    {
        lock (_gate)
        {
            return [.. _rooms.Select(room => (room, room.Seats.Count))];
        }
    }

    private async Task<AdminRoomSnapshot> ReadAsync(Room room, int seats, CancellationToken cancellationToken)
    {
        var reply = new TaskCompletionSource<AdminRoomSnapshot>(TaskCreationOptions.RunContinuationsAsynchronously);
        room.Post(new AdminSnapshotCommand(reply));
        try
        {
            return await reply.Task.WaitAsync(AdminReadTimeout, _time, cancellationToken).ConfigureAwait(false);
        }
        catch (TimeoutException)
        {
            return room.HeaderSnapshot(seats);
        }
    }
}
