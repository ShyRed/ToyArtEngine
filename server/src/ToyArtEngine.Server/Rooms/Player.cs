namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// A Player: one Account's presence in this process, from a successful <c>Hello</c> until its grace
/// window ends (ADR 0056: Account, Player and Connection are separate). A resumed connection keeps
/// the Player, its id, Room seat and Entities. The connection, the Room manager and the Room's tick
/// loop share it, so the attach, detach and expire transitions take a lock. Guest seats of Local
/// Players (M20 §11.1) are in <c>Player.Guests.cs</c>.
/// </summary>
internal sealed partial class Player
{
    private readonly Lock _gate = new();
    private IRoomClient? _client;
    private bool _expired;
    private Room? _room;
    private uint _netId;

    /// <summary>Creates a Player attached to nothing yet.</summary>
    /// <param name="playerId">The per-process Player id (from 1).</param>
    /// <param name="accountId">The Account.</param>
    /// <param name="displayName">The Account's display name.</param>
    public Player(int playerId, string accountId, string displayName)
    {
        PlayerId = playerId;
        AccountId = accountId;
        DisplayName = displayName;
    }

    /// <summary>The per-process Player id (≥ 1).</summary>
    public int PlayerId { get; }

    /// <summary>The Account this Player belongs to.</summary>
    public string AccountId { get; }

    /// <summary>The Account's display name at the handshake.</summary>
    public string DisplayName { get; }

    /// <summary>The current connection (a guest seat's is its primary's), or null while the Player is in its grace window.</summary>
    public IRoomClient? Client
    {
        get
        {
            if (Primary is { } primary)
            {
                return primary.Client;
            }

            lock (_gate)
            {
                return _client;
            }
        }
    }

    /// <summary>The Room whose seat this Player holds (set by the Room manager under its lock), or null.</summary>
    public Room? Room
    {
        get => Volatile.Read(ref _room);
        internal set => Volatile.Write(ref _room, value);
    }

    /// <summary>The Net Id of the Player Character record in <see cref="Room"/> (0 when not in a Room).</summary>
    public uint NetId
    {
        get => Volatile.Read(ref _netId);
        internal set => Volatile.Write(ref _netId, value);
    }

    /// <summary>
    /// Counts seat reservations (guarded by the Room manager's lock). A <see cref="JoinCommand"/>
    /// carries the value of its reservation; a Room applies it only while it is still current, so a
    /// join superseded by a newer one never answers <c>RoomJoined</c>.
    /// </summary>
    internal int JoinEpoch { get; set; }

    /// <summary>The SHA-256 of the current Resume Token (hex), or null; managed by the Player registry.</summary>
    internal string? ResumeTokenHash { get; set; }

    /// <summary>Wall-clock Unix ms of the last detach; meaningful while <see cref="Client"/> is null.</summary>
    internal long DetachedAtMs { get; private set; }

    /// <summary>True once the grace window ended (for a guest seat: also once its primary expired); an expired Player never comes back.</summary>
    public bool IsExpired
    {
        get
        {
            if (Primary is { IsExpired: true })
            {
                return true;
            }

            lock (_gate)
            {
                return _expired;
            }
        }
    }

    /// <summary>Attaches <paramref name="client"/> (handshake or resume).</summary>
    /// <param name="client">The new connection.</param>
    /// <param name="previous">The connection it replaces (a half-open socket on resume), or null.</param>
    /// <returns>False when the Player already expired.</returns>
    public bool TryAttach(IRoomClient client, out IRoomClient? previous)
    {
        ArgumentNullException.ThrowIfNull(client);
        lock (_gate)
        {
            previous = _client;
            if (_expired)
            {
                return false;
            }

            _client = client;
            return true;
        }
    }

    /// <summary>Detaches <paramref name="client"/> when it is still the current connection; starts the grace window.</summary>
    /// <param name="client">The closed connection.</param>
    /// <param name="nowMs">Wall-clock Unix ms.</param>
    /// <returns>True when the Player is now detached; false when another connection already took over.</returns>
    public bool TryDetach(IRoomClient client, long nowMs)
    {
        lock (_gate)
        {
            if (!ReferenceEquals(_client, client))
            {
                return false;
            }

            _client = null;
            DetachedAtMs = nowMs;
            return true;
        }
    }

    /// <summary>Ends the grace window: the Player expires unless a connection attached in the meantime.</summary>
    /// <returns>True when the Player expired now (or had already).</returns>
    public bool TryExpire()
    {
        lock (_gate)
        {
            if (_client is not null)
            {
                return false;
            }

            _expired = true;
            return true;
        }
    }

    /// <summary>Expires the Player whatever its state (it was replaced or left for good).</summary>
    public void Expire()
    {
        lock (_gate)
        {
            _expired = true;
        }
    }
}
