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
        if (OpenWorldLevelChangeRefusal(requesterPlayerId, level) is { } openWorld)
        {
            return openWorld; // M13 §11.1: TAE8958.
        }

        if (RefusalOfLevelChange(requesterPlayerId, level) is { } refusal)
        {
            AuthorityLog.LevelChangeRefused(_logger, ToyArtErrorCodes.LevelChangeRefused, Id, level, requesterPlayerId, refusal.Text);
            return EngineGameErrors.LevelChangeRefused.With("reason", refusal.Reason).With("level", level.Length > 128 ? level[..128] : level);
        }

        LevelFlow = LevelFlowPhase.Loading;
        AuthorityLog.LevelChangeStarted(_logger, Id, level, reason);
        QueueLevelLoad(level, reason, completion);
        return null;
    }

    /// <summary>A server-initiated Level change (<c>IGameRoom.ChangeLevelAsync</c>): completes when the new Level is loaded on the server; faults with TAE8932.</summary>
    /// <param name="level">The new Level key.</param>
    /// <param name="reason">Why the Level changes.</param>
    /// <returns>The change.</returns>
    internal Task ChangeLevelAsync(string level, LevelChangeReason reason)
    {
        ArgumentNullException.ThrowIfNull(level);
        if (OpenWorldLevelChangeRefusal(0, level) is not null)
        {
            return Task.FromException(ServerErrors.OpenWorldLevelChange(Level)); // M13 §11.1: TAE8958.
        }

        if (RefusalOfLevelChange(0, level) is { } refusal)
        {
            AuthorityLog.LevelChangeRefused(_logger, ToyArtErrorCodes.LevelChangeRefused, Id, level, 0, refusal.Text);
            return Task.FromException(ServerErrors.LevelChangeRefused(level, refusal.Text));
        }

        var completion = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        TryChangeLevel(0, level, reason, completion);
        return completion.Task;
    }

    /// <summary>
    /// Why a Level change may not start: a reason code (the <c>reason</c> parameter of the TAE8932 Game
    /// error: <c>notInRoom</c>, <c>serverOnly</c>, <c>notHost</c>, <c>invalidLevel</c>, <c>inProgress</c>) and
    /// a sentence for the log; null when it may.
    /// </summary>
    private (string Reason, string Text)? RefusalOfLevelChange(int requesterPlayerId, string level)
    {
        if (requesterPlayerId != 0)
        {
            if (!_members.ContainsKey(requesterPlayerId))
            {
                return ("notInRoom", "the Player is not in the Room");
            }

            if (_settings.LevelChange == Configuration.LevelChangePolicy.ServerOnly)
            {
                return ("serverOnly", "only Rule Handlers may change the Level (Realtime:LevelChange is ServerOnly)");
            }

            if (_settings.LevelChange == Configuration.LevelChangePolicy.Host && requesterPlayerId != HostPlayerId)
            {
                return ("notHost", "only the host may change the Level (Realtime:LevelChange is Host)");
            }
        }

        if (!RoomIds.IsLevelKey(level))
        {
            return ("invalidLevel", "not a Level key");
        }

        return _startPending || LevelFlow is LevelFlowPhase.Loading or LevelFlowPhase.Waiting ? ("inProgress", "a Level change is already running") : null;
    }

    partial void ApplyLevelLoaded(LevelLoadedCommand command, long nowMs)
    {
        if (_startPending)
        {
            if (command.Completion is null && command.Level == Level)
            {
                _startPending = false;
                OnLevelLoadedCritical(command, nowMs);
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

        if (command.IntoOpenWorld)
        {
            var error = Diagnostics.ServerErrors.LevelChangeIntoOpenWorld(command.Level);
            AuthorityLog.LevelChangeRefused(_logger, error.Code, Id, command.Level, 0, error.What);
            LevelFlow = LevelFlowPhase.Idle;
            command.Completion?.TrySetException(error);
            return;
        }

        RemoveAllGuestSeats(nowMs); // Guest seats end with the Level; clients seat them again after LevelStart (M20 §11.3).
        FlushPersistence(); // The final batch of the old Game World (§11.1 step 3).
        var reused = command.ReuseWorld && command.WorldId == WorldId && PersistenceWritable ? CaptureWorld() : null;
        DespawnLevel();
        Level = command.Level;
        OnLevelLoadedCritical(command, nowMs);
        SwitchWorld(command.Info, command.WorldId, reused?.World ?? command.World, reused is null && command.WorldLoadFailed, nowMs);
        if (reused is not null)
        {
            KeepUnsaved(reused);
        }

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
            member.ResetBaseline();
            PrepareSave(member, reused);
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
        StartLevelLoadWhenWritten(nowMs);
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
        if (!member.AwaitingLevelStart || !member.LevelReady || !member.SaveLoaded || member.Client is null)
        {
            return; // A dropped member starts when it resumes: LevelStart, its inventory and EditOps{full} must reach it.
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
        OnMemberLevelStartedCritical(member, nowMs);
    }

    /// <summary>A member resumed: it gets the running change again, or its <c>LevelStart</c> when it was ready before it dropped.</summary>
    private void ResumeLevelFlow(RoomMember member, long nowMs)
    {
        ResendLevelChange(member);
        if (LevelFlow == LevelFlowPhase.Started)
        {
            TryStartMember(member, nowMs);
        }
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

    /// <summary>Gameplay: a member started on the new Level (its inventory, the Room hooks; <c>Room.GameplayAccess.cs</c>).</summary>
    partial void OnMemberLevelStartedGameplay(RoomMember member, long nowMs);

    /// <summary>Persistence: <c>EditOps{full}</c> of the new Game World follows the member's <c>LevelStart</c> (<c>Room.Persistence.cs</c>).</summary>
    partial void OnMemberLevelStartedPersistence(RoomMember member, long nowMs);
}
