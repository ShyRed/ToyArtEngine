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
    private volatile bool _drainLeaves;

    /// <summary>The most Component name table entries one Account adds to a Room: what one join request can carry.</summary>
    public const int MaxNamesPerAccount = 64;

    /// <summary>Creates an open Room; the Room manager does this.</summary>
    internal Room(
        RoomManager manager, string id, string joinCode, string level, int maxPlayers, bool isPrivate, RoomSettings settings, ILogger logger, ToyArtMetrics metrics, RoomServices? services = null)
    {
        Services = services ?? RoomServices.Empty;
        _manager = manager;
        Id = id;
        JoinCode = joinCode;
        Level = level;
        MaxPlayers = maxPlayers;
        IsPrivate = isPrivate;
        _settings = settings;
        _logger = logger;
        _metrics = metrics;
        TickProfiler = new RoomTickProfiler(metrics);
    }

    /// <summary>The Room id ("r" + 12 base32 characters).</summary>
    public string Id { get; }

    /// <summary>The Join Code (4 characters, unique among open Rooms).</summary>
    public string JoinCode { get; }

    /// <summary>The Level key this Room runs (changed only by a Level change on the tick thread, M10 §11.1).</summary>
    public string Level { get; private set; }

    /// <summary>The Game World id of the current Level ("" when persistence is off, M10 §10.1).</summary>
    public string WorldId { get; private set; } = "";

    /// <summary>The services this Room shares with the others of its manager (M10).</summary>
    internal RoomServices Services { get; }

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

    /// <summary>The server Unix ms of the current (or last) Tick.</summary>
    internal long CurrentTimeMs { get; private set; }

    /// <summary>Reserved seats by Account id; guarded by the Room manager's lock.</summary>
    internal Dictionary<string, Player> Seats { get; } = new(StringComparer.Ordinal);

    /// <summary>The Entity store (tick thread and tests only).</summary>
    internal IReadOnlyDictionary<uint, ServerEntity> Entities => _entities;

    /// <summary>The members by Player id (tick thread and tests only).</summary>
    internal IReadOnlyDictionary<int, RoomMember> Members => _members;

    /// <summary>The Component name table (tick thread and tests only).</summary>
    internal ComponentNameTable ComponentNames => _names;

    /// <summary>The phase timings of the last Ticks (M18 §5.4; tick thread only, read by the admin snapshot).</summary>
    internal RoomTickProfiler TickProfiler { get; }

    /// <summary>Queues a command for the next Tick; safe from any thread.</summary>
    /// <param name="command">The command.</param>
    public void Post(RoomCommand command)
    {
        ArgumentNullException.ThrowIfNull(command);
        _inbox.Enqueue(command);
    }

    /// <summary>
    /// One Tick, in this order: drain the inbox (every command in arrival order), expire grace windows,
    /// the M10 Tick hooks (authority, gameplay, the Gameplay Kit of M16, persistence; §5.5), build and enqueue Snapshots, bump
    /// the tick counter, and close the Room when it has been empty for <c>EmptyRoomTimeout</c>.
    /// </summary>
    /// <param name="serverTimeMs">The server's Unix ms for this Tick.</param>
    public void Tick(long serverTimeMs)
    {
        if (_closed)
        {
            DrainLeavesAfterClose(serverTimeMs);
            EndGameplayScope(); // Scoped Rule Handlers live as long as the Room (§8.2).
            return;
        }

        // The phase mapping of M18 §5.4 (docs/architecture/m18-runtime-api.md): each hook runs in one phase.
        var profiler = TickProfiler;
        profiler.BeginTick(RoomTickPhase.Messages);
        CurrentTimeMs = serverTimeMs;
        while (_inbox.TryDequeue(out var command))
        {
            Apply(command, serverTimeMs);
        }

        ExpireGraceWindows(serverTimeMs);
        profiler.Enter(RoomTickPhase.Simulation);
        TickAuthority(serverTimeMs);
        profiler.Enter(RoomTickPhase.Actions);
        TickGameplay(serverTimeMs);
        profiler.Enter(RoomTickPhase.Simulation);
        TickKit(serverTimeMs);
        profiler.Enter(RoomTickPhase.Persistence);
        TickPersistence(serverTimeMs);
        profiler.Enter(RoomTickPhase.Other);
        TickCritical(serverTimeMs);
        TickOpenWorld(serverTimeMs);
        profiler.Enter(RoomTickPhase.Persistence);
        TickWorldEdits(serverTimeMs);
        SendSnapshots(serverTimeMs); // Switches between Interest and Snapshots per member.
        profiler.Enter(RoomTickPhase.Other);
        ServerTick++;
        CloseWhenEmpty(serverTimeMs);
        profiler.EndTick();
    }

    /// <summary>The Room as clients see it.</summary>
    /// <param name="players">The Player count to report.</param>
    /// <returns>The wire value.</returns>
    public RoomInfo ToInfo(int players)
    {
        var openWorld = false;
        IsOpenWorldRoom(ref openWorld);
        return new()
        {
            RoomId = Id,
            JoinCode = JoinCode,
            Level = Level,
            Players = players,
            MaxPlayers = MaxPlayers,
            IsPrivate = IsPrivate,
            OpenWorld = openWorld,
        };
    }

    /// <summary>Marks the Room closed (the Room manager, under its lock, or the Room itself at shutdown).</summary>
    /// <param name="drainLeaves">
    /// True when the Room closes with a member still in it (a solo Room its only Player left): the next
    /// <see cref="Tick"/>, which the tick loop runs once after it stops, applies the queued leaves so
    /// the members' Player saves and the Game World's dirty state still reach the writer.
    /// </param>
    internal void MarkClosed(bool drainLeaves = false)
    {
        _drainLeaves = drainLeaves;
        _closed = true;
    }

    /// <summary>The final drain of a closed Room: applies the queued leaves and flushes the Game World; once.</summary>
    private void DrainLeavesAfterClose(long nowMs)
    {
        if (!_drainLeaves)
        {
            return;
        }

        _drainLeaves = false;
        CurrentTimeMs = nowMs;
        while (_inbox.TryDequeue(out var command))
        {
            if (command is LeaveCommand leave && _members.TryGetValue(leave.Player.PlayerId, out var member))
            {
                RemoveMember(member, "left", releaseSeat: false, nowMs);
            }
        }

        FlushPersistence();
    }

    private void Apply(RoomCommand command, long nowMs)
    {
        if (command is AdminCommand && ApplyAdmin(command, nowMs))
        {
            return; // Admin reads and kicks answer even while the first Level loads (M17 §7.2).
        }

        if (DeferWhileStarting(command))
        {
            return; // The first Level and Game World are still loading (§5.3): applied in order once they are in.
        }

        switch (command)
        {
            case JoinCommand join:
                ApplyJoin(join, nowMs);
                break;
            case LeaveCommand leave:
                ApplyLeave(leave, nowMs);
                break;
            case OwnedUpdateCommand update:
                ApplyOwnedUpdate(update, nowMs);
                break;
            case DisconnectedCommand disconnected:
                if (_members.TryGetValue(disconnected.Player.PlayerId, out var member) && ReferenceEquals(member.Client, disconnected.Client))
                {
                    member.Client = null;
                    member.DisconnectedAtMs = nowMs;
                    OnMemberDisconnected(member, nowMs);
                    DisconnectGuests(member, nowMs);
                }

                break;
            case ResumedCommand resumed:
                ApplyResume(resumed, nowMs);
                break;
            case AddLocalPlayerCommand addLocalPlayer:
                ApplyAddLocalPlayer(addLocalPlayer, nowMs);
                break;
            case GameActionCommand action:
                ApplyGameAction(action, nowMs);
                break;
            case GameContinuationCommand continuation:
                ApplyGameContinuation(continuation, nowMs);
                break;
            case EntityMessageCommand entityMessage:
                ApplyEntityMessage(entityMessage, nowMs);
                break;
            case OwnershipCommand ownership:
                ApplyOwnershipRequest(ownership, nowMs);
                break;
            case LevelReadyCommand ready:
                ApplyLevelReady(ready, nowMs);
                break;
            case LevelLoadedCommand loaded:
                ApplyLevelLoaded(loaded, nowMs);
                break;
            case PingCommand ping:
                if (_members.TryGetValue(ping.Player.PlayerId, out var pinging))
                {
                    pinging.RttMs = ping.RttMs;
                    ShareRtt(pinging);
                }

                ApplyPing(ping, nowMs);
                break;
            case PlayerSaveLoadedCommand saveLoaded:
                ApplyPlayerSaveLoadedGameplay(saveLoaded); // The saved inventory first: B3 then records the save as clean.
                ApplyPlayerSaveLoaded(saveLoaded, nowMs);
                OnPlayerSaveLoadedAuthority(saveLoaded, nowMs); // After B3 took the inventory and data: the spawn may follow.
                break;
            case PersistenceCommittedCommand committed:
                ApplyPersistenceCommitted(committed, nowMs);
                break;
            case ShutdownCommand shutdown:
                ApplyShutdown(shutdown, nowMs);
                break;
            case CriticalParamsCommand criticalParams:
                ApplyCriticalParams(criticalParams, nowMs);
                break;
            case CriticalResultCommand criticalResult:
                ApplyCriticalResult(criticalResult, nowMs);
                break;
            case CriticalDocumentCheckedCommand documentChecked:
                ApplyCriticalDocumentChecked(documentChecked);
                break;
            case ChunkRequestCommand chunkRequest:
                ApplyChunkRequest(chunkRequest, nowMs);
                break;
            case ChunkReleaseCommand chunkRelease:
                ApplyChunkRelease(chunkRelease, nowMs);
                break;
            case ChunkLoadedCommand chunkLoaded:
                ApplyChunkLoaded(chunkLoaded, nowMs);
                break;
            case ChunkCriticalReadyCommand chunkCritical:
                ApplyChunkCriticalReady(chunkCritical, nowMs);
                break;
            case ChunkCompactedCommand chunkCompacted:
                ApplyChunkCompacted(chunkCompacted, nowMs);
                break;
            case ChunkUpgradedCommand chunkUpgraded:
                ApplyChunkUpgraded(chunkUpgraded, nowMs);
                break;
        }
    }

    // ---- M10 seams (§5.5): each stream implements its hooks in its own partial file ----------

    /// <summary>B2 (<c>Room.GameActions.cs</c>): a Game Action request.</summary>
    partial void ApplyGameAction(GameActionCommand command, long nowMs);

    /// <summary>B2: a continuation of a Rule Handler on the Room thread.</summary>
    partial void ApplyGameContinuation(GameContinuationCommand command, long nowMs);

    /// <summary>B1 (<c>Room.EntityMessages.cs</c>): an Entity message to route.</summary>
    partial void ApplyEntityMessage(EntityMessageCommand command, long nowMs);

    /// <summary>B1 (<c>Room.Ownership.cs</c>): an ownership request or release.</summary>
    partial void ApplyOwnershipRequest(OwnershipCommand command, long nowMs);

    /// <summary>B1 (<c>Room.LevelFlow.cs</c>): a member loaded the new Level.</summary>
    partial void ApplyLevelReady(LevelReadyCommand command, long nowMs);

    /// <summary>B1: the new Level and Game World of a Level change loaded.</summary>
    partial void ApplyLevelLoaded(LevelLoadedCommand command, long nowMs);

    /// <summary>B1 (<c>Room.Delegation.cs</c>): an RTT report (the member's <c>RttMs</c> is already set).</summary>
    partial void ApplyPing(PingCommand command, long nowMs);

    /// <summary>B3 (<c>Room.Persistence.cs</c>): a Player save the Room asked for loaded.</summary>
    partial void ApplyPlayerSaveLoaded(PlayerSaveLoadedCommand command, long nowMs);

    /// <summary>B3: the writer committed a batch.</summary>
    partial void ApplyPersistenceCommitted(PersistenceCommittedCommand command, long nowMs);

    /// <summary>B3: graceful shutdown (final batch, saves, <c>Disconnect{serverShutdown}</c>).</summary>
    partial void ApplyShutdown(ShutdownCommand command, long nowMs);

    /// <summary>B1: delegation, idle releases, Level flow timeouts.</summary>
    partial void TickAuthority(long nowMs);

    /// <summary>B2: Game Action timeouts, inventory events.</summary>
    partial void TickGameplay(long nowMs);

    /// <summary>B3: flush dirty state when due.</summary>
    partial void TickPersistence(long nowMs);

    /// <summary>B1: spawn placement of a new member (before <c>RoomJoined</c>, which carries the spawn).</summary>
    partial void OnMemberJoinedAuthority(RoomMember member, long nowMs);

    /// <summary>B2: the new member's inventory (<c>InventoryChanged</c>); after <c>RoomJoined</c> was sent.</summary>
    partial void OnMemberJoinedGameplay(RoomMember member, long nowMs);

    /// <summary>B3: <c>EditOps{full}</c> for the new member.</summary>
    partial void OnMemberJoinedPersistence(RoomMember member, long nowMs);

    /// <summary>B1: releases what the leaving member owns or holds.</summary>
    partial void OnMemberLeavingAuthority(RoomMember member, long nowMs);

    /// <summary>B2: cancels the leaving member's pending Game Actions.</summary>
    partial void OnMemberLeavingGameplay(RoomMember member, long nowMs);

    /// <summary>B3: the leaving member's Player save.</summary>
    partial void OnMemberLeavingPersistence(RoomMember member, long nowMs);

    /// <summary>B1: reassigns what a dropped member simulated.</summary>
    partial void OnMemberDisconnected(RoomMember member, long nowMs);

    // ---- M12 seams (§10): stream C implements them in Room.Critical*.cs ---------------------------

    /// <summary>C (<c>Room.Critical*.cs</c>): a live preview of the Level Recipe setting (§10.4); stores it and (re)starts the debounce.</summary>
    partial void ApplyCriticalParams(CriticalParamsCommand command, long nowMs);

    /// <summary>C: a regeneration finished or failed (§10.4): next revision, <c>CriticalData</c> to every member, <c>CriticalParamsResult</c> to the requesters.</summary>
    partial void ApplyCriticalResult(CriticalResultCommand command, long nowMs);

    /// <summary>C: the debounce of a live preview (posts the regeneration when it is due).</summary>
    partial void TickCritical(long nowMs);

    /// <summary>C: the Critical Data of a newly loaded Level (§10.1), before <c>SwitchWorld</c> spawns and places anything.</summary>
    partial void OnLevelLoadedCritical(LevelLoadedCommand command, long nowMs);

    /// <summary>C: <c>CriticalData</c> or <c>CriticalUnavailable</c> for a new member, after <c>RoomJoined</c> in the same Tick (§10.2).</summary>
    partial void OnMemberJoinedCritical(RoomMember member, long nowMs);

    /// <summary>C: <c>CriticalData</c> or <c>CriticalUnavailable</c> after a member's <c>LevelStart</c> on a Level change (§10.2).</summary>
    partial void OnMemberLevelStartedCritical(RoomMember member, long nowMs);

    /// <summary>C: forgets the leaving member's pending preview requests.</summary>
    partial void OnMemberLeavingCritical(RoomMember member, long nowMs);

    /// <summary>C: a resumed member gets the current Critical Data again (what was sent on its dead connection may be lost).</summary>
    partial void OnMemberResumedCritical(RoomMember member, long nowMs);

    // ---- M13 seams (§11, §13): stream A in Room.OpenWorld*.cs, stream B in Room.WorldEdits.cs ------

    /// <summary>A: sets <paramref name="openWorld"/> to true when this Room hosts an Open World Level (<c>RoomInfo.openWorld</c>).</summary>
    partial void IsOpenWorldRoom(ref bool openWorld);

    /// <summary>A: the Open World limits <c>RoomJoined.openWorld</c> carries; left null outside an Open World Room.</summary>
    partial void DescribeOpenWorld(RoomMember member, ref OpenWorldInfo? info);

    /// <summary>A (<c>Room.OpenWorld*.cs</c>): checks and queues a member's Chunk wants (§12.1).</summary>
    partial void ApplyChunkRequest(ChunkRequestCommand command, long nowMs);

    /// <summary>A: drops a member's subscriptions and queued wants (§12.2).</summary>
    partial void ApplyChunkRelease(ChunkReleaseCommand command, long nowMs);

    /// <summary>A: a Chunk slot's stored Edit Layer and Entities arrived (§11.2).</summary>
    partial void ApplyChunkLoaded(ChunkLoadedCommand command, long nowMs);

    /// <summary>A: a Chunk slot's Critical Data arrived or failed (§11.2).</summary>
    partial void ApplyChunkCriticalReady(ChunkCriticalReadyCommand command, long nowMs);

    /// <summary>A: serves Chunk queues, updates slot activity and evicts Idle slots (§11.2, §12.2).</summary>
    partial void TickOpenWorld(long nowMs);

    /// <summary>A: the new member's Open World state (its server-known centre), after <c>RoomJoined</c>.</summary>
    partial void OnMemberJoinedOpenWorld(RoomMember member, long nowMs);

    /// <summary>A: drops the leaving member's subscriptions and queued wants.</summary>
    partial void OnMemberLeavingOpenWorld(RoomMember member, long nowMs);

    /// <summary>A: a resumed member re-requests its Chunks (the client resends wants with known revisions, §7.1).</summary>
    partial void OnMemberResumedOpenWorld(RoomMember member, long nowMs);

    /// <summary>B (<c>Room.WorldEdits.cs</c>): the writer stored or failed to store a compacted layer (§13.5).</summary>
    partial void ApplyChunkCompacted(ChunkCompactedCommand command, long nowMs);

    /// <summary>B: an upgrade regenerated a Chunk (§14.3); pushes <c>CriticalData</c> when its slot is Active.</summary>
    partial void ApplyChunkUpgraded(ChunkUpgradedCommand command, long nowMs);

    /// <summary>B: compactions that are due (§13.5) and the edit quota's buckets.</summary>
    partial void TickWorldEdits(long nowMs);

    /// <summary>
    /// The leave hooks: authority, gameplay, persistence, then the member's gameplay state goes. The
    /// persistence hook builds the departure save from the live inventory, so that state may only be
    /// dropped after it ran.
    /// </summary>
    private void OnMemberLeaving(RoomMember member, long nowMs)
    {
        OnMemberLeavingAuthority(member, nowMs);
        OnMemberLeavingGameplay(member, nowMs);
        OnMemberLeavingPersistence(member, nowMs);
        OnMemberLeavingCritical(member, nowMs);
        OnMemberLeavingOpenWorld(member, nowMs);
        ForgetGameplay(member);
    }

    /// <summary>
    /// Applies a join unless a newer reservation of the Player superseded it (another join before
    /// this Tick): then nothing happens here, and the Leave queued behind it cleans up.
    /// </summary>
    private void ApplyJoin(JoinCommand join, long nowMs)
    {
        if (!_manager.TryCommitJoin(join, () => CommitJoin(join, nowMs)))
        {
            RoomsLog.JoinSuperseded(_logger, join.Player.PlayerId, Id, join.RequestId);
        }
    }

    private void CommitJoin(JoinCommand join, long nowMs)
    {
        var player = join.Player;
        var save = join.Save;
        var saveFailed = join.SaveLoadFailed;
        DeclareComponents(player.AccountId, join.Components);
        if (_members.TryGetValue(player.PlayerId, out var existing))
        {
            // The Player asked for the Room it is in: answer again and start over with a full Snapshot.
            existing.Client = join.Client;
            existing.DisconnectedAtMs = null;
            existing.ResetBaseline();
            player.NetId = existing.NetId;
            join.Client.Send(Joined(join.RequestId, player, existing.NetId, existing));
            return;
        }

        var replaced = _members.Values.FirstOrDefault(other => !other.IsGuestSeat && string.Equals(other.Player.AccountId, player.AccountId, StringComparison.Ordinal));
        if (replaced is not null)
        {
            var error = ServerErrors.PlayerReplaced();
            replaced.Client?.Send(new RoomLeft { RequestId = 0, Reason = LeaveReason.Replaced, Code = error.Code });
            replaced.Client?.Disconnect(DisconnectReason.Replaced, error);
            replaced.Player.Expire();
            RemoveMember(replaced, "replaced", releaseSeat: false, nowMs);
            RoomsLog.PlayerReplaced(_logger, error.Code, player.PlayerId, replaced.Player.PlayerId, Id);
        }

        // The save loaded for another Game World (the Room changed Level since) is not this World's.
        var reload = WorldId.Length > 0 && join.SaveWorldId is { } loadedFor && loadedFor != WorldId;
        if (reload)
        {
            (save, saveFailed) = (null, false);
        }

        var carried = CarriedSave(player.AccountId, join.SaveClock); // Newer than the database read (a replaced or just departed member).
        if (carried is not null)
        {
            (save, saveFailed, reload) = (carried.Save, false, false);
        }

        var netId = _nextNetId++;
        _entities[netId] = new ServerEntity(netId, player.PlayerId, ServerTick) { IsPlayerCharacter = true };
        var member = new RoomMember(player, join.Client, netId, synced: !join.FromAnotherRoom) { JoinedSave = save, SaveLoadFailed = saveFailed, JoinedAtMs = nowMs };
        _members[player.PlayerId] = member;
        player.NetId = netId;
        OnMemberJoinedAuthority(member, nowMs); // Places the Player Character: RoomJoined.spawn carries it.
        if (reload && member.SaveLoaded)
        {
            LoadSaveIfNeeded(member); // This World's save follows; the member's save is not written until it is in.
        }
        join.Client.Send(Joined(join.RequestId, player, netId, member));
        OnMemberJoinedGameplay(member, nowMs); // After RoomJoined: messages for the Room follow it.
        OnMemberJoinedPersistence(member, nowMs);
        OnMemberJoinedCritical(member, nowMs); // CriticalData or CriticalUnavailable in the same Tick (M12 §10.2).
        OnMemberJoinedOpenWorld(member, nowMs);
        if (carried is { Unwritten: true })
        {
            member.QueuedSave = null; // The carried state may not reach the database yet: written with the next flush.
        }

        RoomsLog.PlayerJoined(_logger, player.PlayerId, Id, join.Client.ConnectionId, netId);
    }

    private RoomJoined Joined(uint requestId, Player player, uint netId, RoomMember member)
    {
        OpenWorldInfo? openWorld = null;
        DescribeOpenWorld(member, ref openWorld);
        return new()
        {
            RequestId = requestId,
            Room = ToInfo(_members.Count),
            PlayerId = player.PlayerId,
            PlayerNetId = netId,
            ServerTick = ServerTick,
            ComponentNames = _names.EntriesFrom(0),
            Spawn = _entities.TryGetValue(netId, out var character) ? character.Transform?.ToNet() : null,
            WorldId = WorldId,
            HostPlayerId = HostPlayerId,
            LevelChangeId = LevelChangeId,
            OpenWorld = openWorld,
        };
    }

    /// <summary>The Room's host (M10 §11.1): set by the Level flow (B1); 0 until then.</summary>
    internal int HostPlayerId { get; private set; }

    /// <summary>The running Level change's id (M10 §11.1); 0 when none runs.</summary>
    internal uint LevelChangeId { get; private set; }

    private void ApplyLeave(LeaveCommand leave, long nowMs)
    {
        if (!leave.Silent)
        {
            leave.Player.Client?.Send(new RoomLeft { RequestId = leave.RequestId, Reason = LeaveReason.Left, Code = "" });
        }

        if (_members.TryGetValue(leave.Player.PlayerId, out var member))
        {
            RemoveMember(member, "left", releaseSeat: false, nowMs);
        }
    }

    private void ApplyResume(ResumedCommand resumed, long nowMs)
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
        ResumeGuests(member, resumed.Client);
        OnMemberResumedCritical(member, nowMs);
        OnMemberResumedOpenWorld(member, nowMs);
        SendKitState(member); // Flags and running World Transformations it may have missed (M16 §18.2).
        ResumeLevelFlow(member, nowMs); // It missed the LevelChange or its LevelStart while it was away (§11.1).
    }

    private void ExpireGraceWindows(long nowMs)
    {
        List<RoomMember>? expired = null;
        foreach (var member in _members.Values)
        {
            if (!member.IsGuestSeat && member.DisconnectedAtMs is { } since && nowMs - since >= _settings.ResumeGraceMs && member.Player.TryExpire())
            {
                (expired ??= []).Add(member);
            }
        }

        foreach (var member in expired ?? [])
        {
            RemoveMember(member, "graceExpired", releaseSeat: true, nowMs);
        }
    }

    private void SendSnapshots(long nowMs)
    {
        var profiler = TickProfiler;
        profiler.Enter(RoomTickPhase.Interest);
        SyncChunkIndex();
        foreach (var member in _members.Values)
        {
            if (member.IsGuestSeat || member.Client is not { } client || !ReferenceEquals(member.Player.Room, this))
            {
                // A guest seat shares its primary's Snapshot; disconnected, or already reserved
                // elsewhere: a late Snapshot would land in the new Room.
                continue;
            }

            profiler.Enter(RoomTickPhase.Interest);
            var interest = InterestOf(member);
            profiler.Enter(RoomTickPhase.Snapshots);
            var budget = BudgetOf(member, nowMs);
            var snapshot = SnapshotBuilder.Build(member, _entities, _names, ServerTick, nowMs, _members.Count, interest, budget);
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
                OnSnapshotSent(budget);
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
                OnMemberDisconnected(member, nowMs);
                DisconnectGuests(member, nowMs);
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

    private void RemoveMember(RoomMember member, string reason, bool releaseSeat, long nowMs)
    {
        RemoveGuestMembers(member, reason, nowMs); // A primary's guest seats leave first (M20 §11.3).
        if (member.PrimaryMember is { } primary)
        {
            primary.GuestMembers.Remove(member);
            _manager.ReleaseGuestSeat(member.Player);
        }

        OnMemberLeaving(member, nowMs);
        _members.Remove(member.Player.PlayerId);
        var owned = _entities.Values.Where(entity => entity.OwnerPlayerId == member.Player.PlayerId && !entity.IsLevelBound).Select(entity => entity.NetId).ToList();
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
