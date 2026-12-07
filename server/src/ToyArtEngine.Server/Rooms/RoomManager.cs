using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// Creates, finds and closes Rooms and reserves their seats (M09 contract §8, NET-06, SRV-06, SRV-29).
/// Seat reservations happen under one lock, so concurrent quick joins never exceed a Room's seats and
/// two quick joins of an empty server land in one Room. A reservation posts a <see cref="JoinCommand"/>
/// to the Room; <c>RoomJoined</c> comes from the Room's next Tick. Requests that fail answer at once
/// with a <c>RoomRefused</c> for the connection to send.
/// </summary>
internal sealed partial class RoomManager : IAsyncDisposable
{
    private readonly Lock _gate = new();
    private readonly List<Room> _rooms = [];
    private readonly List<Task> _loops = [];
    private readonly CancellationTokenSource _stopping = new();
    private readonly TimeProvider _time;
    private readonly ILogger _logger;
    private readonly ToyArtMetrics _metrics;
    private readonly bool _runTickLoops;
    private int _disposed;

    /// <summary>The DI constructor: settings from the options, a tick loop per Room, the registered Room services.</summary>
    public RoomManager(IOptions<ToyArtOptions> options, TimeProvider time, ILoggerFactory loggers, ToyArtMetrics metrics, IServiceProvider provider)
        : this(RoomSettings.From(options.Value), time, loggers, metrics, runTickLoops: true, RoomServices.From(provider))
    {
    }

    /// <summary>Creates a manager; tests pass <paramref name="runTickLoops"/> false and call <see cref="Room.Tick"/> themselves.</summary>
    /// <param name="settings">The Room settings.</param>
    /// <param name="time">The clock of the tick loops.</param>
    /// <param name="loggers">The logger factory (category <c>ToyArtEngine.Rooms</c>).</param>
    /// <param name="metrics">The engine's instruments.</param>
    /// <param name="runTickLoops">Start a tick loop for each new Room.</param>
    /// <param name="services">The services Rooms share (M10); null for <see cref="RoomServices.Empty"/>.</param>
    public RoomManager(RoomSettings settings, TimeProvider time, ILoggerFactory loggers, ToyArtMetrics metrics, bool runTickLoops, RoomServices? services = null)
    {
        ArgumentNullException.ThrowIfNull(settings);
        ArgumentNullException.ThrowIfNull(time);
        ArgumentNullException.ThrowIfNull(loggers);
        ArgumentNullException.ThrowIfNull(metrics);
        Settings = settings;
        _time = time;
        _logger = loggers.CreateLogger(ToyArtLogCategories.Rooms);
        _metrics = metrics;
        _runTickLoops = runTickLoops;
        Services = services ?? RoomServices.Empty;
    }

    /// <summary>The Room settings.</summary>
    public RoomSettings Settings { get; }

    /// <summary>The services every Room shares (M10).</summary>
    public RoomServices Services { get; }

    /// <summary>The open Rooms in creation order (a copy).</summary>
    public IReadOnlyList<Room> Rooms
    {
        get
        {
            lock (_gate)
            {
                return [.. _rooms];
            }
        }
    }

    /// <summary>Answers <c>ListRooms</c>: open public Rooms (of one Level when given), most Players first, at most 256; empty in single-player mode.</summary>
    /// <param name="request">The request.</param>
    /// <returns>The answer.</returns>
    public RoomList List(ListRooms request)
    {
        ArgumentNullException.ThrowIfNull(request);
        if (Settings.SinglePlayer)
        {
            return new RoomList { RequestId = request.RequestId };
        }

        lock (_gate)
        {
            var rooms = _rooms
                .Where(room => !room.IsPrivate && (request.Level.Length == 0 || room.Level == request.Level))
                .OrderByDescending(room => room.Seats.Count)
                .Take(256)
                .Select(room => room.ToInfo(room.Seats.Count))
                .ToArray();
            return new RoomList { RequestId = request.RequestId, Rooms = rooms };
        }
    }

    /// <summary>Answers <c>CreateRoom</c>: a new Room the Player joins (private with one seat in single-player mode).</summary>
    /// <returns>Null when the join was posted, else the refusal to send.</returns>
    public RoomRefused? Create(Player player, IRoomClient client, CreateRoom request)
    {
        ArgumentNullException.ThrowIfNull(player);
        ArgumentNullException.ThrowIfNull(client);
        ArgumentNullException.ThrowIfNull(request);
        if (!RoomIds.IsLevelKey(request.Level))
        {
            return Refuse(player, request.RequestId, RoomRefusalReason.InvalidLevel, ServerErrors.RoomNotFound($"\"{request.Level}\" is not a Level key."));
        }

        if (!Settings.SinglePlayer && OpenWorldOf(request.Level) is { } openWorld)
        {
            return JoinOpenWorld(player, client, request.RequestId, request.Components, openWorld);
        }

        var save = LoadSave(player, request.Level);
        Room? room;
        lock (_gate)
        {
            if (HoldsASoloRoom(player))
            {
                return Refuse(player, request.RequestId, RoomRefusalReason.RoomLimit, ServerErrors.RoomLimitReached(Settings.MaxRooms));
            }

            room = OpenRoom(request.Level, request.IsPrivate, player.AccountId);
            if (room is null)
            {
                return Refuse(player, request.RequestId, RoomRefusalReason.RoomLimit, ServerErrors.RoomLimitReached(Settings.MaxRooms));
            }

            Reserve(room, player, client, request.RequestId, request.Components, save);
        }

        StartOutsideTheLock(room);
        return null;
    }

    /// <summary>Answers <c>JoinRoom</c>: by Room id (when given) or Join Code; refused in single-player mode.</summary>
    /// <returns>Null when the join was posted, else the refusal to send.</returns>
    public RoomRefused? Join(Player player, IRoomClient client, JoinRoom request)
    {
        ArgumentNullException.ThrowIfNull(player);
        ArgumentNullException.ThrowIfNull(client);
        ArgumentNullException.ThrowIfNull(request);
        if (Settings.SinglePlayer)
        {
            return Refuse(player, request.RequestId, RoomRefusalReason.SinglePlayer, ServerErrors.SinglePlayerOnly());
        }

        string? level;
        lock (_gate)
        {
            level = FindRoom(request)?.Level;
        }

        var save = level is null ? LoadedSave.None : LoadSave(player, level);
        lock (_gate)
        {
            var room = FindRoom(request);
            if (room is null)
            {
                return Refuse(player, request.RequestId, RoomRefusalReason.NotFound, ServerErrors.RoomNotFound("No open Room has that id or Join Code."));
            }

            if (!HasSeatFor(room, player))
            {
                return Refuse(player, request.RequestId, RoomRefusalReason.Full, ServerErrors.RoomFull(room.MaxPlayers));
            }

            Reserve(room, player, client, request.RequestId, request.Components, save);
            return null;
        }
    }

    /// <summary>Answers <c>QuickJoin</c>: the open public Room of the Level with the most Players and a free seat, else a new public Room.</summary>
    /// <returns>Null when the join was posted, else the refusal to send.</returns>
    public RoomRefused? QuickJoin(Player player, IRoomClient client, QuickJoin request)
    {
        ArgumentNullException.ThrowIfNull(player);
        ArgumentNullException.ThrowIfNull(client);
        ArgumentNullException.ThrowIfNull(request);
        if (Settings.SinglePlayer)
        {
            return Create(player, client, new CreateRoom { RequestId = request.RequestId, Level = request.Level, IsPrivate = true, Components = request.Components });
        }

        if (!RoomIds.IsLevelKey(request.Level))
        {
            return Refuse(player, request.RequestId, RoomRefusalReason.InvalidLevel, ServerErrors.RoomNotFound($"\"{request.Level}\" is not a Level key."));
        }

        if (OpenWorldOf(request.Level) is { } openWorld)
        {
            return JoinOpenWorld(player, client, request.RequestId, request.Components, openWorld);
        }

        var save = LoadSave(player, request.Level);
        Room? opened = null;
        lock (_gate)
        {
            Room? best = null;
            foreach (var room in _rooms)
            {
                if (!room.IsPrivate && room.Level == request.Level && HasSeatFor(room, player) &&
                    (best is null || room.Seats.Count > best.Seats.Count))
                {
                    best = room;
                }
            }

            if (best is null && !HoldsASoloRoom(player))
            {
                best = opened = OpenRoom(request.Level, isPrivate: false, player.AccountId);
            }

            if (best is null)
            {
                return Refuse(player, request.RequestId, RoomRefusalReason.RoomLimit, ServerErrors.RoomLimitReached(Settings.MaxRooms));
            }

            Reserve(best, player, client, request.RequestId, request.Components, save);
        }

        if (opened is not null)
        {
            StartOutsideTheLock(opened);
        }

        return null;
    }

    /// <summary>Answers <c>LeaveRoom</c>: the seat is released now and the Room despawns the Player's Entities at its next Tick.</summary>
    /// <returns>The <c>RoomLeft</c> to send at once when the Player is in no Room; null when the Room answers.</returns>
    public RoomLeft? Leave(Player player, LeaveRoom request)
    {
        ArgumentNullException.ThrowIfNull(player);
        ArgumentNullException.ThrowIfNull(request);
        lock (_gate)
        {
            if (player.Room is not { } room)
            {
                return new RoomLeft { RequestId = request.RequestId, Reason = LeaveReason.Left, Code = "" };
            }

            if (ReleaseSeatLocked(room, player))
            {
                // The Room closed with the seat (nobody else ever joined it): answer here.
                return new RoomLeft { RequestId = request.RequestId, Reason = LeaveReason.Left, Code = "" };
            }

            room.Post(new LeaveCommand(player, request.RequestId, Silent: false));
            return null;
        }
    }

    /// <summary>Posts an owned update to the Player's Room (dropped when it is in none).</summary>
    public static void PostOwnedUpdate(Player player, IRoomClient client, OwnedUpdate update)
    {
        ArgumentNullException.ThrowIfNull(player);
        player.Room?.Post(new OwnedUpdateCommand(player, client, update));
    }

    /// <summary>Posts a command about <paramref name="player"/> to its Room; false when it is in none (M10 dispatch).</summary>
    /// <param name="player">The Player.</param>
    /// <param name="command">The command.</param>
    /// <returns>True when posted.</returns>
    public static bool PostToRoom(Player player, PlayerCommand command)
    {
        ArgumentNullException.ThrowIfNull(player);
        if (player.Room is not { } room)
        {
            return false;
        }

        room.Post(command);
        return true;
    }

    /// <summary>The Player's connection closed: its Room starts the grace window.</summary>
    public static void OnDisconnected(Player player, IRoomClient client)
    {
        ArgumentNullException.ThrowIfNull(player);
        player.Room?.Post(new DisconnectedCommand(player, client));
    }

    /// <summary>The Player resumed on a new connection: its Room sends a full Snapshot.</summary>
    public static void OnResumed(Player player, IRoomClient client)
    {
        ArgumentNullException.ThrowIfNull(player);
        player.Room?.Post(new ResumedCommand(player, client));
    }

    /// <summary>Releases the Player's seat in <paramref name="room"/> (grace expired); a Room calls it from its Tick.</summary>
    internal void ReleaseSeat(Room room, Player player)
    {
        lock (_gate)
        {
            ReleaseSeatLocked(room, player);
        }
    }

    /// <summary>Closes <paramref name="room"/> when no seat is reserved (a join may have raced the empty timeout).</summary>
    /// <returns>True when the Room is closed now.</returns>
    internal bool TryClose(Room room)
    {
        lock (_gate)
        {
            if (room.Seats.Count > 0 || !_rooms.Remove(room))
            {
                return false;
            }

            room.MarkClosed();
        }

        _metrics.RecordRoomsOpen(-1);
        RoomsLog.RoomClosed(_logger, room.Id);
        return true;
    }

    /// <summary>Stops every tick loop (host stop).</summary>
    public async ValueTask DisposeAsync()
    {
        if (Interlocked.Exchange(ref _disposed, 1) != 0)
        {
            return;
        }

        await _stopping.CancelAsync().ConfigureAwait(false);
        Task[] loops;
        lock (_gate)
        {
            loops = [.. _loops];
        }

        await Task.WhenAll(loops).ConfigureAwait(false);
        _stopping.Dispose();
    }

    /// <summary>The open Room a <c>JoinRoom</c> names (by id when given, else by Join Code), or null; under the lock.</summary>
    private Room? FindRoom(JoinRoom request)
    {
        var code = RoomIds.NormalizeJoinCode(request.JoinCode);
        return request.RoomId.Length > 0
            ? _rooms.Find(candidate => candidate.Id == request.RoomId)
            : code.Length > 0 ? _rooms.Find(candidate => candidate.JoinCode == code) : null;
    }

    /// <summary>
    /// The Player save of (Account, Game World of <paramref name="level"/>), loaded on the connection's
    /// task before the join is posted (M10 §10.3): null when persistence is off, the Level is a code
    /// Level, or there is none. A failed load (TAE8938) is reported apart from "none", so the Room
    /// never writes that member's save over the stored one. Reading the Level here, outside the
    /// manager's lock, also warms the catalog for the Room's start.
    /// </summary>
    private LoadedSave LoadSave(Player player, string level)
    {
        var clock = Room.SaveClock; // Before the read: a Room's later departure saves are newer than what it returns.
        if (!Services.Levels.Get(level).FromDocument || !Settings.PersistenceEnabled)
        {
            return new LoadedSave(null, false, "", clock); // A code Level has no Game World (M10 invariant 8).
        }

        try
        {
            return new LoadedSave(Services.Saves.LoadAsync(player.AccountId, level, CancellationToken.None).GetAwaiter().GetResult(), false, level, clock);
        }
        catch (Exception exception) when (exception is not OutOfMemoryException)
        {
            AuthorityLog.SaveLoadFailed(_logger, exception, ToyArtErrorCodes.PersistenceLoadFailed, ServerErrors.PersistenceLoadFailed($"The Player save of {player.AccountId} in {level}", exception.Message).What);
            return new LoadedSave(null, true, level, clock);
        }
    }

    private static bool HasSeatFor(Room room, Player player) =>
        room.Seats.Count < room.MaxPlayers || room.Seats.ContainsKey(player.AccountId) || ReferenceEquals(player.Room, room);

    /// <summary>
    /// True when another Room created by the Player's Account is open, no other Account ever held a
    /// seat in it, and a connected Player of the Account still sits in it. Such an Account may not
    /// open another Room, so one Account cannot take every Room slot. The Room the Player is in does
    /// not count: the new Room's reservation leaves it, and it closes at once.
    /// </summary>
    private bool HoldsASoloRoom(Player player) => _rooms.Exists(room =>
        !ReferenceEquals(room, player.Room) &&
        !room.HadOtherMember &&
        string.Equals(room.CreatedBy, player.AccountId, StringComparison.Ordinal) &&
        room.Seats.Values.Any(seated => seated.Client is not null));

    private Room? OpenRoom(string level, bool isPrivate, string createdBy, bool openWorld = false)
    {
        if (_rooms.Count >= Settings.MaxRooms)
        {
            return null;
        }

        string joinCode;
        do
        {
            joinCode = RoomIds.NewJoinCode();
        }
        while (_rooms.Exists(room => room.JoinCode == joinCode));

        var privateRoom = isPrivate || Settings.SinglePlayer;
        openWorld = openWorld || (Settings.SinglePlayer && OpenWorldOf(level) is not null);
        // Single-player: the one connection's Players, its primary and up to three guest seats (M20 §11.3).
        var maxPlayers = Settings.SinglePlayer ? Player.MaxPlayersPerConnection : openWorld ? Settings.OpenWorld.MaxPlayersPerWorld : Settings.MaxPlayersPerRoom;
        var created = new Room(this, RoomIds.NewRoomId(), joinCode, level, maxPlayers, privateRoom, Settings, _logger, _metrics, Services)
        {
            CreatedBy = createdBy,
            CreatedAt = _time.GetUtcNow(),
            HostsOpenWorld = openWorld,
            HadOtherMember = openWorld && !Settings.SinglePlayer, // A shared Open World Room closes after EmptyRoomTimeout, never with its creator's seat.
        };
        _rooms.Add(created);
        _metrics.RecordRoomsOpen(1);
        RoomsLog.RoomOpened(_logger, created.Id, created.JoinCode, level, privateRoom, maxPlayers);
        created.MarkStarting(); // Commands wait for the first Level and Game World (M10 §5.3); StartOutsideTheLock loads them.
        if (_runTickLoops)
        {
            _loops.RemoveAll(loop => loop.IsCompleted);
            _loops.Add(Task.Run(() => RoomTickLoop.RunAsync(created, Settings.TickRateHz, _time, _metrics, _logger, _stopping.Token)));
        }

        return created;
    }

    /// <summary>
    /// Loads a new Room's first Level and Game World after the manager's lock is released: the load
    /// reads documents and the database, and must not stall every other connection's Room requests.
    /// </summary>
    private static void StartOutsideTheLock(Room room) => room.Start();

    private void Reserve(Room room, Player player, IRoomClient client, uint requestId, string[] components, LoadedSave save)
    {
        var fromAnotherRoom = false;
        if (player.Room is { } current && !ReferenceEquals(current, room))
        {
            fromAnotherRoom = true;
            // A connection is in at most one Room: leave the old one first, without a RoomLeft that
            // could arrive after the new Room's RoomJoined.
            ReleaseSeatLocked(current, player);
            current.Post(new LeaveCommand(player, 0, Silent: true));
        }

        if (room.Seats.TryGetValue(player.AccountId, out var other) && !ReferenceEquals(other, player) && ReferenceEquals(other.Room, room))
        {
            ReleaseGuestSeatsLocked(other); // Its guest seats go with it.
            other.Room = null; // The Room replaces the older Player of this Account when the join applies.
        }

        room.Seats[player.AccountId] = player;
        if (!string.Equals(player.AccountId, room.CreatedBy, StringComparison.Ordinal))
        {
            room.HadOtherMember = true;
        }

        player.Room = room;
        player.JoinEpoch++;
        room.Post(new JoinCommand(player, client, requestId, components, player.JoinEpoch, fromAnotherRoom, save.Save, save.Failed, save.WorldId, save.Clock));
    }

    /// <summary>
    /// Runs <paramref name="commit"/> (the join's Net Id write and its <c>RoomJoined</c>) under the
    /// manager's lock when <paramref name="join"/> is still the Player's latest reservation, so no
    /// newer reservation can slip in between the check and the answer.
    /// </summary>
    /// <param name="join">The join being applied.</param>
    /// <param name="commit">What the Room does to apply it.</param>
    /// <returns>False when a newer reservation superseded the join: nothing ran.</returns>
    internal bool TryCommitJoin(JoinCommand join, Action commit)
    {
        lock (_gate)
        {
            if (join.Player.JoinEpoch != join.Epoch)
            {
                return false;
            }

            commit();
            return true;
        }
    }

    /// <summary>
    /// Releases the Player's seat. A Room left with no seat that no other Account ever joined closes
    /// at once instead of after <c>EmptyRoomTimeout</c>, so abandoned solo Rooms do not hold Room slots.
    /// A primary Player's guest seats are released with it (M20 §11.3).
    /// </summary>
    /// <returns>True when the Room closed.</returns>
    private bool ReleaseSeatLocked(Room room, Player player)
    {
        if (player.IsGuestSeat)
        {
            ReleaseGuestSeatLocked(player);
            return false;
        }

        if (ReferenceEquals(player.Room, room))
        {
            ReleaseGuestSeatsLocked(player);
        }

        if (room.Seats.TryGetValue(player.AccountId, out var seated) && ReferenceEquals(seated, player))
        {
            room.Seats.Remove(player.AccountId);
        }

        if (ReferenceEquals(player.Room, room))
        {
            player.Room = null;
        }

        if (room.Seats.Count > 0 || room.HadOtherMember || !_rooms.Remove(room))
        {
            return false;
        }

        // The Player still is a member: its leave (and Player save, M10 §10.5) is applied by the Room's
        // final drain after it closed.
        room.Post(new LeaveCommand(player, 0, Silent: true));
        room.MarkClosed(drainLeaves: true);
        _metrics.RecordRoomsOpen(-1);
        RoomsLog.RoomClosed(_logger, room.Id);
        return true;
    }

    private RoomRefused Refuse(Player player, uint requestId, RoomRefusalReason reason, ToyArtException error)
    {
        RoomsLog.RequestRefused(_logger, error.Code, requestId, player.PlayerId, reason);
        return new RoomRefused { RequestId = requestId, Reason = reason, Code = error.Code };
    }

    /// <summary>A Player save as the connection task loaded it.</summary>
    /// <param name="Save">The save, or null.</param>
    /// <param name="Failed">True when the load failed (TAE8938).</param>
    /// <param name="WorldId">The Game World it was loaded for ("" for none).</param>
    /// <param name="Clock">The <see cref="Room.SaveClock"/> before the read.</param>
    private sealed record LoadedSave(Persistence.PlayerSave? Save, bool Failed, string WorldId, long Clock)
    {
        /// <summary>Nothing loaded (no Room found to load for).</summary>
        public static LoadedSave None { get; } = new(null, false, "", 0);
    }
}
