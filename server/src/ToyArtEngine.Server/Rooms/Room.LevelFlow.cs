using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Persistence;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Rooms;

/// <summary>Where a Room's Level flow is (M10 contract §11.1).</summary>
internal enum LevelFlowPhase
{
    /// <summary>No Level change runs.</summary>
    Idle,

    /// <summary>Step 2: the new Level and Game World load off the Room thread.</summary>
    Loading,

    /// <summary>Step 4: waiting until every connected member is ready, or the timeout.</summary>
    Waiting,

    /// <summary>Play started; members that report late start when they do.</summary>
    Started,
}

/// <summary>
/// The Room's Level and its changes (M10 contract §5.3, §11.1, NET-28): the first Level loads before
/// the first Tick that needs it; a change validates, loads off the Room thread, switches (despawn,
/// new networked Entities, <c>LevelChange</c> to every member), waits for <c>LevelReady</c> from every
/// connected member or <c>LevelReadyTimeout</c>, then sends each ready member its spawn in
/// <c>LevelStart</c>. One change runs at a time; <c>Realtime:LevelChange</c> decides who may ask.
/// </summary>
internal sealed partial class Room
{
    private readonly Queue<RoomCommand> _deferred = new();
    private bool _startPending;
    private uint _changeCounter;
    private long _waitingSinceMs;
    private LevelChangeReason _changeReason;

    /// <summary>Where the Level flow is (tick thread and tests only).</summary>
    internal LevelFlowPhase LevelFlow { get; private set; }

    /// <summary>The Game World loaded for the current Level (null when persistence is off or the load failed).</summary>
    internal GameWorldData? LoadedWorld { get; private set; }

    /// <summary>True when the current Game World failed to load (TAE8938): nothing may be written for it.</summary>
    internal bool WorldLoadFailed { get; private set; }

    /// <summary>
    /// Loads the first Level and Game World (the Room manager calls this when it opens the Room, on the
    /// creating connection's task). A load that completes synchronously applies at once; otherwise
    /// every command waits until the <see cref="LevelLoadedCommand"/> arrives.
    /// </summary>
    /// <param name="nowMs">The server time.</param>
    internal void Start(long nowMs)
    {
        var info = Services.Levels.Get(Level);
        var worldId = WorldIdOf(info);
        var load = LoadWorldAsync(worldId);
        if (load.IsCompleted)
        {
            var (world, failed) = load.Result;
            SwitchWorld(info, worldId, world, failed, nowMs);
            return;
        }

        _startPending = true;
        var level = Level;
        _ = load.ContinueWith(
            done => Post(new LevelLoadedCommand(level, LevelChangeReason.Change, info, worldId, done.Result.World, done.Result.Failed, null)),
            CancellationToken.None,
            TaskContinuationOptions.ExecuteSynchronously,
            TaskScheduler.Default);
    }

    /// <summary>
    /// Starts a Level change (the built-in <c>ChangeLevel</c> action calls this with the caller; Rule
    /// Handlers through <see cref="ChangeLevelAsync"/> with 0). Checks <c>Realtime:LevelChange</c>,
    /// the key and that no change runs; then loads off the Room thread (§11.1 steps 1–2).
    /// </summary>
    /// <param name="requesterPlayerId">The asking Player, or 0 for the server.</param>
    /// <param name="level">The new Level key.</param>
    /// <param name="reason">Why the Level changes.</param>
    /// <param name="completion">Completed when the Room switched to the new Level, or null.</param>
    /// <returns>Null when started, else the TAE8932 error to answer.</returns>
    internal Gameplay.GameError? TryChangeLevel(int requesterPlayerId, string level, LevelChangeReason reason, TaskCompletionSource? completion)
    {
        ArgumentNullException.ThrowIfNull(level);
        if (RefusalOfLevelChange(requesterPlayerId, level) is { } refusal)
        {
            AuthorityLog.LevelChangeRefused(_logger, ToyArtErrorCodes.LevelChangeRefused, Id, level, requesterPlayerId, refusal);
            return EngineGameErrors.LevelChangeRefused.With("level", level.Length > 128 ? level[..128] : level);
        }

        LevelFlow = LevelFlowPhase.Loading;
        AuthorityLog.LevelChangeStarted(_logger, Id, level, reason);
        _ = Task.Run(async () =>
        {
            LevelInfo info;
            try
            {
                info = Services.Levels.Get(level);
            }
            catch (Exception exception) when (exception is not OutOfMemoryException)
            {
                AuthorityLog.LevelUnreadable(_logger, ToyArtErrorCodes.LevelUnreadable, ServerErrors.LevelUnreadable(level, exception.Message).What);
                info = LevelInfo.Code(level);
            }

            var worldId = WorldIdOf(info);
            var (world, failed) = await LoadWorldAsync(worldId).ConfigureAwait(false);
            Post(new LevelLoadedCommand(level, reason, info, worldId, world, failed, completion));
        });
        return null;
    }

    /// <summary>A server-initiated Level change (<c>IGameRoom.ChangeLevelAsync</c>): completes when the new Level is loaded on the server; faults with TAE8932.</summary>
    /// <param name="level">The new Level key.</param>
    /// <param name="reason">Why the Level changes.</param>
    /// <returns>The change.</returns>
    internal Task ChangeLevelAsync(string level, LevelChangeReason reason)
    {
        ArgumentNullException.ThrowIfNull(level);
        if (RefusalOfLevelChange(0, level) is { } refusal)
        {
            AuthorityLog.LevelChangeRefused(_logger, ToyArtErrorCodes.LevelChangeRefused, Id, level, 0, refusal);
            return Task.FromException(ServerErrors.LevelChangeRefused(level, refusal));
        }

        var completion = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        TryChangeLevel(0, level, reason, completion);
        return completion.Task;
    }

    private string? RefusalOfLevelChange(int requesterPlayerId, string level)
    {
        if (requesterPlayerId != 0)
        {
            if (!_members.ContainsKey(requesterPlayerId))
            {
                return "the Player is not in the Room";
            }

            if (_settings.LevelChange == Configuration.LevelChangePolicy.ServerOnly)
            {
                return "only Rule Handlers may change the Level (Realtime:LevelChange is ServerOnly)";
            }

            if (_settings.LevelChange == Configuration.LevelChangePolicy.Host && requesterPlayerId != HostPlayerId)
            {
                return "only the host may change the Level (Realtime:LevelChange is Host)";
            }
        }

        if (!RoomIds.IsLevelKey(level))
        {
            return "not a Level key";
        }

        return _startPending || LevelFlow is LevelFlowPhase.Loading or LevelFlowPhase.Waiting ? "a Level change is already running" : null;
    }

    partial void ApplyLevelLoaded(LevelLoadedCommand command, long nowMs)
    {
        if (_startPending)
        {
            if (command.Completion is null && command.Level == Level)
            {
                _startPending = false;
                SwitchWorld(command.Info, command.WorldId, command.World, command.WorldLoadFailed, nowMs);
                while (_deferred.TryDequeue(out var deferred))
                {
                    Apply(deferred, nowMs);
                }
            }

            return;
        }

        if (LevelFlow != LevelFlowPhase.Loading)
        {
            return;
        }

        BeforeLevelSwitchPersistence(nowMs);
        DespawnLevel();
        Level = command.Level;
        SwitchWorld(command.Info, command.WorldId, command.World, command.WorldLoadFailed, nowMs);
        _changeCounter = _changeCounter == uint.MaxValue ? 1 : _changeCounter + 1;
        LevelChangeId = _changeCounter;
        LevelFlow = LevelFlowPhase.Waiting;
        _waitingSinceMs = nowMs;
        _changeReason = command.Reason;
        foreach (var member in _members.Values)
        {
            member.AwaitingLevelStart = true;
            member.LevelReady = false;
            member.Synced = false; // Owned updates sent for the old Level are dropped until one names the new Level.
            member.JoinedSave = null;
            member.ResetBaseline();
            LoadSaveIfNeeded(member);
            ResendLevelChange(member);
        }

        command.Completion?.TrySetResult();
        AuthorityLog.LevelSwitched(_logger, Id, LevelChangeId, Level, LevelInfo.NetworkedEntities.Count);
    }

    partial void ApplyLevelReady(LevelReadyCommand command, long nowMs)
    {
        if (!_members.TryGetValue(command.Player.PlayerId, out var member) || !member.AwaitingLevelStart
            || LevelChangeId == 0 || command.ChangeId != LevelChangeId || command.Level != Level)
        {
            return; // Stale or unknown: ignored.
        }

        member.LevelReady = true;
        if (LevelFlow == LevelFlowPhase.Started)
        {
            TryStartMember(member, nowMs);
        }
    }

    /// <summary>A Player save the Room loaded for the current Game World: it places the member at <c>LevelStart</c>.</summary>
    private void OnPlayerSaveLoadedAuthority(PlayerSaveLoadedCommand command, long nowMs)
    {
        if (!_members.TryGetValue(command.Player.PlayerId, out var member) || member.SaveLoaded || command.WorldId != WorldId)
        {
            return;
        }

        member.JoinedSave = command.Save;
        member.SaveLoaded = true;
        if (LevelFlow == LevelFlowPhase.Started)
        {
            TryStartMember(member, nowMs);
        }
    }

    /// <summary>Step 4: start everyone ready once all connected members are, or at the timeout (TAE8941 names the rest).</summary>
    private void TickLevelFlow(long nowMs)
    {
        if (LevelFlow == LevelFlowPhase.Waiting)
        {
            var allReady = _members.Values.All(member => !member.AwaitingLevelStart || member.Client is null || (member.LevelReady && member.SaveLoaded));
            var timedOut = nowMs - _waitingSinceMs >= _settings.LevelReadyTimeoutMs;
            if (allReady || timedOut)
            {
                LevelFlow = LevelFlowPhase.Started;
                var loading = _members.Values.Where(member => member.AwaitingLevelStart && !(member.LevelReady && member.SaveLoaded)).Select(member => member.Player.PlayerId).Order().ToList();
                if (loading.Count > 0)
                {
                    var timeout = ServerErrors.LevelReadyTimeout(Level, loading);
                    AuthorityLog.LevelReadyTimeout(_logger, timeout.Code, Id, timeout.What);
                }

                foreach (var member in _members.Values.ToList())
                {
                    TryStartMember(member, nowMs);
                }
            }
        }

        if (LevelFlow == LevelFlowPhase.Started && !_members.Values.Any(member => member.AwaitingLevelStart))
        {
            LevelFlow = LevelFlowPhase.Idle;
            LevelChangeId = 0;
        }
    }

    private void TryStartMember(RoomMember member, long nowMs)
    {
        if (!member.AwaitingLevelStart || !member.LevelReady || !member.SaveLoaded)
        {
            return;
        }

        member.AwaitingLevelStart = false;
        member.LevelReady = false;
        PlaceCharacter(member, nowMs);
        member.Client?.Send(new LevelStart
        {
            ChangeId = LevelChangeId,
            Level = Level,
            WorldId = WorldId,
            Spawn = _entities.TryGetValue(member.NetId, out var character) ? character.Transform?.ToNet() : null,
            ServerTick = ServerTick,
        });
        member.ResetBaseline();
        OnMemberLevelStartedGameplay(member, nowMs);
        OnMemberLevelStartedPersistence(member, nowMs);
    }

    /// <summary>Sends the running change's <c>LevelChange</c> to a member that still has to load it (after a switch or a resume).</summary>
    private void ResendLevelChange(RoomMember member)
    {
        if (!member.AwaitingLevelStart || LevelChangeId == 0)
        {
            return;
        }

        member.Client?.Send(new LevelChange
        {
            ChangeId = LevelChangeId,
            Level = Level,
            Reason = _changeReason,
            ReadyTimeoutMs = (int)Math.Min(int.MaxValue, _settings.LevelReadyTimeoutMs),
        });
    }

    /// <summary>Starts loading the member's Player save of the current Game World off the Room thread when persistence is on.</summary>
    private void LoadSaveIfNeeded(RoomMember member)
    {
        if (!_settings.PersistenceEnabled || WorldId.Length == 0 || WorldLoadFailed || member.JoinedSave?.WorldId == WorldId)
        {
            member.SaveLoaded = true;
            return;
        }

        member.SaveLoaded = false;
        var player = member.Player;
        var worldId = WorldId;
        _ = Task.Run(async () =>
        {
            PlayerSave? save = null;
            var failed = false;
            try
            {
                save = await Services.Saves.LoadAsync(player.AccountId, worldId, CancellationToken.None).ConfigureAwait(false);
            }
            catch (Exception exception) when (exception is not OutOfMemoryException)
            {
                failed = true;
                AuthorityLog.LoadFailed(_logger, exception, ToyArtErrorCodes.PersistenceLoadFailed, Id, ServerErrors.PersistenceLoadFailed("The Player save of " + player.AccountId, exception.Message).What);
            }

            Post(new PlayerSaveLoadedCommand(player, worldId, save, failed));
        });
    }

    private void SwitchWorld(LevelInfo info, string worldId, GameWorldData? world, bool failed, long nowMs)
    {
        LevelInfo = info;
        WorldId = worldId;
        WorldLoadFailed = failed;
        LoadedWorld = failed ? null : world;
        SpawnLevelEntities(info, LoadedWorld, nowMs);
        OnGameWorldLoaded(LoadedWorld, failed, nowMs);
    }

    /// <summary>
    /// The Game World id of a Level (§10.1): its key when <c>Persistence:Scope</c> is <c>Level</c> and
    /// the server reads it from a document; "" for a code Level, which keeps M09's behaviour (invariant 8).
    /// </summary>
    private string WorldIdOf(LevelInfo info) => _settings.PersistenceEnabled && info.FromDocument ? info.Key : "";

    private async Task<(GameWorldData? World, bool Failed)> LoadWorldAsync(string worldId)
    {
        if (worldId.Length == 0)
        {
            return (null, false);
        }

        try
        {
            return (await Services.Worlds.LoadAsync(worldId, CancellationToken.None).ConfigureAwait(false), false);
        }
        catch (Exception exception) when (exception is not OutOfMemoryException)
        {
            AuthorityLog.LoadFailed(_logger, exception, ToyArtErrorCodes.PersistenceLoadFailed, Id, ServerErrors.PersistenceLoadFailed("The Game World " + worldId, exception.Message).What);
            return (null, true);
        }
    }

    private bool DeferWhileStarting(RoomCommand command)
    {
        if (!_startPending || command is LevelLoadedCommand)
        {
            return false;
        }

        _deferred.Enqueue(command);
        return true;
    }

    /// <summary>B3: the Game World of the new Level is in (<see cref="LoadedWorld"/>, <see cref="WorldLoadFailed"/>); Edit Layers start from its ops.</summary>
    partial void OnGameWorldLoaded(GameWorldData? world, bool failed, long nowMs);

    /// <summary>B3: a Level change is about to switch: queue the final batch of the old Game World (§11.1 step 3).</summary>
    partial void BeforeLevelSwitchPersistence(long nowMs);

    /// <summary>B2: a member started on the new Level (inventory, Room hooks).</summary>
    partial void OnMemberLevelStartedGameplay(RoomMember member, long nowMs);

    /// <summary>B3: a member started on the new Level: <c>EditOps{full}</c> follows its <c>LevelStart</c>.</summary>
    partial void OnMemberLevelStartedPersistence(RoomMember member, long nowMs);
}
