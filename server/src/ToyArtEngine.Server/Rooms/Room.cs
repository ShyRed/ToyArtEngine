using System.Collections.Concurrent;
using Microsoft.Extensions.Logging;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// A Room: one running Level shared by up to <see cref="MaxPlayers"/> Players (M09 contract §8, §9.5).
/// Its state (members, Entity store, Component name table, baselines) is changed only by
/// <see cref="Tick"/>, which its tick loop calls at the tick rate and tests call directly (ADR 0070).
/// Other threads talk to it only through <see cref="Post"/>. The seat table <see cref="Seats"/> is the
/// exception: the <see cref="RoomManager"/> reserves and releases seats under its own lock.
/// </summary>
internal sealed partial class Room
{
    private readonly ConcurrentQueue<RoomCommand> _inbox = new();
    private readonly Dictionary<int, RoomMember> _members = [];
    private readonly Dictionary<uint, ServerEntity> _entities = [];
    private readonly ComponentNameTable _names = new();
    private readonly Dictionary<string, int> _namesAddedByAccount = new(StringComparer.Ordinal);
    private readonly RoomManager _manager;
    private readonly RoomSettings _settings;
    private readonly ILogger _logger;
    private readonly ToyArtMetrics _metrics;
    private uint _nextNetId = 1;
    private long? _emptySinceMs;
    private volatile bool _closed;

    /// <summary>The most Component name table entries one Account adds to a Room: what one join request can carry.</summary>
    public const int MaxNamesPerAccount = 64;

    /// <summary>Creates an open Room; the Room manager does this.</summary>
    internal Room(
        RoomManager manager, string id, string joinCode, string level, int maxPlayers, bool isPrivate, RoomSettings settings, ILogger logger, ToyArtMetrics metrics)
    {
        _manager = manager;
        Id = id;
        JoinCode = joinCode;
        Level = level;
        MaxPlayers = maxPlayers;
        IsPrivate = isPrivate;
        _settings = settings;
        _logger = logger;
        _metrics = metrics;
    }

    /// <summary>The Room id ("r" + 12 base32 characters).</summary>
    public string Id { get; }

    /// <summary>The Join Code (4 characters, unique among open Rooms).</summary>
    public string JoinCode { get; }

    /// <summary>The Level key this Room runs.</summary>
    public string Level { get; }

    /// <summary>Seats.</summary>
    public int MaxPlayers { get; }

    /// <summary>Private Rooms are not listed and not quick-joined; they are joined by id or Join Code.</summary>
    public bool IsPrivate { get; }

    /// <summary>The Account that created the Room; set by the Room manager.</summary>
    public string CreatedBy { get; init; } = "";

    /// <summary>True once an Account other than <see cref="CreatedBy"/> held a seat; guarded by the Room manager's lock.</summary>
    internal bool HadOtherMember { get; set; }

    /// <summary>True once the Room closed; its tick loop stops and nothing joins it any more.</summary>
    public bool IsClosed => _closed;

    /// <summary>The current server Tick (bumped at the end of every <see cref="Tick"/>).</summary>
    public uint ServerTick { get; private set; }

    /// <summary>Reserved seats by Account id; guarded by the Room manager's lock.</summary>
    internal Dictionary<string, Player> Seats { get; } = new(StringComparer.Ordinal);

    /// <summary>The Entity store (tick thread and tests only).</summary>
    internal IReadOnlyDictionary<uint, ServerEntity> Entities => _entities;

    /// <summary>The members by Player id (tick thread and tests only).</summary>
    internal IReadOnlyDictionary<int, RoomMember> Members => _members;

    /// <summary>The Component name table (tick thread and tests only).</summary>
    internal ComponentNameTable ComponentNames => _names;

    /// <summary>Queues a command for the next Tick; safe from any thread.</summary>
    /// <param name="command">The command.</param>
    public void Post(RoomCommand command)
    {
        ArgumentNullException.ThrowIfNull(command);
        _inbox.Enqueue(command);
    }

    /// <summary>
    /// One Tick, in this order: drain the inbox (joins, leaves, owned updates, disconnects, resumes in
    /// arrival order), expire grace windows, build and enqueue Snapshots, bump the tick counter, and
    /// close the Room when it has been empty for <c>EmptyRoomTimeout</c>.
    /// </summary>
    /// <param name="serverTimeMs">The server's Unix ms for this Tick.</param>
    public void Tick(long serverTimeMs)
    {
        if (_closed)
        {
            return;
        }

        while (_inbox.TryDequeue(out var command))
        {
            Apply(command, serverTimeMs);
        }

        ExpireGraceWindows(serverTimeMs);
        SendSnapshots(serverTimeMs);
        ServerTick++;
        CloseWhenEmpty(serverTimeMs);
    }

    /// <summary>The Room as clients see it.</summary>
    /// <param name="players">The Player count to report.</param>
    /// <returns>The wire value.</returns>
    public RoomInfo ToInfo(int players) => new()
    {
        RoomId = Id,
        JoinCode = JoinCode,
        Level = Level,
        Players = players,
        MaxPlayers = MaxPlayers,
        IsPrivate = IsPrivate,
    };

    /// <summary>Marks the Room closed (the Room manager, under its lock).</summary>
    internal void MarkClosed() => _closed = true;

    private void Apply(RoomCommand command, long nowMs)
    {
        switch (command)
        {
            case JoinCommand join:
                ApplyJoin(join);
                break;
            case LeaveCommand leave:
                ApplyLeave(leave);
                break;
            case OwnedUpdateCommand update:
                ApplyOwnedUpdate(update, nowMs);
                break;
            case DisconnectedCommand disconnected:
                if (_members.TryGetValue(disconnected.Player.PlayerId, out var member) && ReferenceEquals(member.Client, disconnected.Client))
                {
                    member.Client = null;
                    member.DisconnectedAtMs = nowMs;
                }

                break;
            case ResumedCommand resumed:
                ApplyResume(resumed);
                break;
        }
    }

    /// <summary>
    /// Applies a join unless a newer reservation of the Player superseded it (another join before
    /// this Tick): then nothing happens here, and the Leave queued behind it cleans up.
    /// </summary>
    private void ApplyJoin(JoinCommand join)
    {
        if (!_manager.TryCommitJoin(join, () => CommitJoin(join)))
        {
            RoomsLog.JoinSuperseded(_logger, join.Player.PlayerId, Id, join.RequestId);
        }
    }

    private void CommitJoin(JoinCommand join)
    {
        var player = join.Player;
        DeclareComponents(player.AccountId, join.Components);
        if (_members.TryGetValue(player.PlayerId, out var existing))
        {
            // The Player asked for the Room it is in: answer again and start over with a full Snapshot.
            existing.Client = join.Client;
            existing.DisconnectedAtMs = null;
            existing.ResetBaseline();
            player.NetId = existing.NetId;
            join.Client.Send(Joined(join.RequestId, player, existing.NetId));
            return;
        }

        var replaced = _members.Values.FirstOrDefault(other => string.Equals(other.Player.AccountId, player.AccountId, StringComparison.Ordinal));
        if (replaced is not null)
        {
            var error = ServerErrors.PlayerReplaced();
            replaced.Client?.Send(new RoomLeft { RequestId = 0, Reason = LeaveReason.Replaced, Code = error.Code });
            replaced.Client?.Disconnect(DisconnectReason.Replaced, error);
            replaced.Player.Expire();
            RemoveMember(replaced, "replaced", releaseSeat: false);
            RoomsLog.PlayerReplaced(_logger, error.Code, player.PlayerId, replaced.Player.PlayerId, Id);
        }

        var netId = _nextNetId++;
        _entities[netId] = new ServerEntity(netId, player.PlayerId, ServerTick);
        _members[player.PlayerId] = new RoomMember(player, join.Client, netId, synced: !join.FromAnotherRoom);
        player.NetId = netId;
        join.Client.Send(Joined(join.RequestId, player, netId));
        RoomsLog.PlayerJoined(_logger, player.PlayerId, Id, join.Client.ConnectionId, netId);
    }

    private RoomJoined Joined(uint requestId, Player player, uint netId) => new()
    {
        RequestId = requestId,
        Room = ToInfo(_members.Count),
        PlayerId = player.PlayerId,
        PlayerNetId = netId,
        ServerTick = ServerTick,
        ComponentNames = _names.EntriesFrom(0),
    };

    private void ApplyLeave(LeaveCommand leave)
    {
        if (!leave.Silent)
        {
            leave.Player.Client?.Send(new RoomLeft { RequestId = leave.RequestId, Reason = LeaveReason.Left, Code = "" });
        }

        if (_members.TryGetValue(leave.Player.PlayerId, out var member))
        {
            RemoveMember(member, "left", releaseSeat: false);
        }
    }

    private void ApplyResume(ResumedCommand resumed)
    {
        if (!_members.TryGetValue(resumed.Player.PlayerId, out var member))
        {
            // The grace window ended in this Room before the resume arrived.
            resumed.Client.Send(new RoomLeft { RequestId = 0, Reason = LeaveReason.GraceExpired, Code = "" });
            _manager.ReleaseSeat(this, resumed.Player);
            return;
        }

        member.Client = resumed.Client;
        member.DisconnectedAtMs = null;
        member.ResetBaseline();
    }

    private void ExpireGraceWindows(long nowMs)
    {
        List<RoomMember>? expired = null;
        foreach (var member in _members.Values)
        {
            if (member.DisconnectedAtMs is { } since && nowMs - since >= _settings.ResumeGraceMs && member.Player.TryExpire())
            {
                (expired ??= []).Add(member);
            }
        }

        foreach (var member in expired ?? [])
        {
            RemoveMember(member, "graceExpired", releaseSeat: true);
        }
    }

    private void SendSnapshots(long nowMs)
    {
        foreach (var member in _members.Values)
        {
            if (member.Client is not { } client || !ReferenceEquals(member.Player.Room, this))
            {
                continue; // Disconnected, or already reserved elsewhere: a late Snapshot would land in the new Room.
            }

            var snapshot = SnapshotBuilder.Build(member, _entities, _names, ServerTick, nowMs, _members.Count);
            if (ProtocolValidation.Validate(snapshot) is { } problem)
            {
                // A Snapshot that cannot be encoded never becomes the baseline: the member gets a
                // full Snapshot once the store is valid again.
                RoomsLog.SnapshotInvalid(_logger, Id, client.ConnectionId, problem);
                member.ResetBaseline();
                continue;
            }

            if (client.TryEnqueueSnapshot(snapshot))
            {
                SnapshotBuilder.Commit(member, snapshot, _entities, _names);
                continue;
            }

            member.SkippingSinceMs ??= nowMs;
            var skipping = nowMs - member.SkippingSinceMs.Value;
            if (skipping >= _settings.SlowConsumerTimeoutMs)
            {
                var error = ServerErrors.SlowConsumer(TimeSpan.FromMilliseconds(_settings.SlowConsumerTimeoutMs));
                RoomsLog.SlowConsumer(_logger, error.Code, client.ConnectionId, skipping);
                client.Disconnect(DisconnectReason.SlowConsumer, error);
                member.Client = null;
                member.DisconnectedAtMs = nowMs;
            }
        }
    }

    private void CloseWhenEmpty(long nowMs)
    {
        if (_members.Count > 0)
        {
            _emptySinceMs = null;
            return;
        }

        _emptySinceMs ??= nowMs;
        if (nowMs - _emptySinceMs.Value >= _settings.EmptyRoomTimeoutMs)
        {
            _manager.TryClose(this);
        }
    }

    private void RemoveMember(RoomMember member, string reason, bool releaseSeat)
    {
        _members.Remove(member.Player.PlayerId);
        var owned = _entities.Values.Where(entity => entity.OwnerPlayerId == member.Player.PlayerId).Select(entity => entity.NetId).ToList();
        foreach (var netId in owned)
        {
            _entities.Remove(netId);
        }

        if (releaseSeat)
        {
            _manager.ReleaseSeat(this, member.Player);
        }

        RoomsLog.PlayerLeft(_logger, member.Player.PlayerId, Id, reason);
    }

    /// <summary>
    /// Adds an Account's declared names to the table. Each Account adds at most
    /// <see cref="MaxNamesPerAccount"/> entries over the Room's life (leaving and joining again
    /// included), so one member cannot fill the table for everyone else.
    /// </summary>
    private void DeclareComponents(string accountId, string[] names)
    {
        var rejected = new List<string>();
        var addedBefore = _namesAddedByAccount.GetValueOrDefault(accountId);
        var added = _names.Declare(names, rejected, MaxNamesPerAccount - addedBefore);
        if (added > 0)
        {
            _namesAddedByAccount[accountId] = addedBefore + added;
        }

        foreach (var name in rejected)
        {
            RoomsLog.InvalidComponentName(_logger, Id, name);
        }
    }
}
