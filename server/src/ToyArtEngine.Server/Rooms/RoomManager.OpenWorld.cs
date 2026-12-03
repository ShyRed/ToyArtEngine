using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// Open World hosting (M13 contract §11.1, ADR 0086): a create, join by Level or quick join for an
/// Open World Level lands in its one Open World Room (opened on demand, public, with
/// <c>MaxPlayersPerWorld</c> seats); a full Room refuses with <c>RoomRefused{full}</c> (TAE8908). A
/// Level whose <c>settings.openWorld</c> is malformed is not hosted (TAE8944). <c>JoinRoom</c> by id
/// or Join Code works as for Rooms. Single-player mode keeps its private one-seat Rooms.
/// </summary>
internal sealed partial class RoomManager
{
    /// <summary>The open Open World Room of <paramref name="level"/>, or null (any thread).</summary>
    /// <param name="level">The Level key.</param>
    /// <returns>The Room, or null.</returns>
    public Room? OpenWorldRoom(string level)
    {
        lock (_gate)
        {
            return _rooms.Find(room => room.HostsOpenWorld && room.Level == level && !room.IsClosed);
        }
    }

    /// <summary>The running Open World Rooms with their Players (seats) and slot counts (any thread).</summary>
    /// <returns>One status per open Open World Room, in creation order.</returns>
    public IReadOnlyList<OpenWorld.OpenWorldStatus> OpenWorldStatuses()
    {
        lock (_gate)
        {
            return [.. _rooms
                .Where(room => room.HostsOpenWorld && !room.IsClosed)
                .Select(room => new OpenWorld.OpenWorldStatus(room.GameWorldId, room.Level, room.Id, room.Seats.Count, room.ActiveChunkCount, room.IdleChunkCount))];
        }
    }

    /// <summary>The Level as read when it is an Open World (or a malformed one); null for a plain Level. Read outside the lock.</summary>
    private LevelInfo? OpenWorldOf(string level)
    {
        LevelInfo info;
        try
        {
            info = Services.Levels.Get(level);
        }
        catch (Exception exception) when (exception is not OutOfMemoryException)
        {
            return null; // The Room's start reports an unreadable Level (TAE8933).
        }

        return info.OpenWorld is not null || info.OpenWorldProblems.Count > 0 ? info : null;
    }

    /// <summary>Reserves a seat in the Level's Open World Room, opening it when none is open.</summary>
    /// <returns>Null when the join was posted, else the refusal to send.</returns>
    private RoomRefused? JoinOpenWorld(Player player, IRoomClient client, uint requestId, string[] components, LevelInfo info)
    {
        if (info.OpenWorldProblems.Count > 0)
        {
            return Refuse(player, requestId, RoomRefusalReason.InvalidLevel, ServerErrors.InvalidLevelRecipe(info.Key, info.OpenWorldProblems));
        }

        var save = LoadSave(player, info.Key);
        Room? opened = null;
        lock (_gate)
        {
            var room = _rooms.Find(candidate => candidate.HostsOpenWorld && candidate.Level == info.Key && !candidate.IsClosed);
            if (room is null)
            {
                room = opened = OpenRoom(info.Key, isPrivate: false, player.AccountId, openWorld: true);
                if (room is null)
                {
                    return Refuse(player, requestId, RoomRefusalReason.RoomLimit, ServerErrors.RoomLimitReached(Settings.MaxRooms));
                }
            }
            else if (!HasSeatFor(room, player))
            {
                return Refuse(player, requestId, RoomRefusalReason.Full, ServerErrors.RoomFull(room.MaxPlayers));
            }

            Reserve(room, player, client, requestId, components, save);
        }

        if (opened is not null)
        {
            StartOutsideTheLock(opened);
        }

        return null;
    }
}
