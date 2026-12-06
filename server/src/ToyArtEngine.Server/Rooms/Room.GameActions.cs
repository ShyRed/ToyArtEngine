using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Options;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Gameplay.Internal;
using GameError = ToyArtEngine.Server.Gameplay.GameError;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// The Room side of Game Actions and Rule Handlers (M10 contract §8, §9, ADR 0073): dispatch with the
/// engine's checks, handlers on the Room thread under a <see cref="RoomSynchronizationContext"/>,
/// timeouts, results, inventories and their <c>InventoryChanged</c> events, and Room hooks.
/// </summary>
internal sealed partial class Room
{
    private readonly Dictionary<int, PlayerGameplay> _gameplayPlayers = [];
    private RoomSynchronizationContext? _syncContext;
    private Dictionary<int, GameActionEntry>? _gameActions;
    private IServiceScope? _gameplayScope;
    private GameRoomView? _gameRoom;
    private IItemCatalog? _itemCatalog;
    private uint _levelStartedHooksRan;

    /// <summary>The action name logs and metrics use for a tag without a handler.</summary>
    private const string UnknownActionName = "unknown";

    /// <summary>The synchronization context Rule Handlers run under (created on first use).</summary>
    internal RoomSynchronizationContext SyncContext =>
        _syncContext ??= new RoomSynchronizationContext(Post, Services.Provider.GetService<IHostEnvironment>()?.IsDevelopment() == true);

    /// <summary>The Room as Rule Handlers and Entity message handlers see it.</summary>
    internal IGameRoom GameRoom => _gameRoom ??= new GameRoomView(this, Services.Provider.GetService<GameTables>() ?? new GameTables());

    /// <summary>The Room's settings (gameplay adapters).</summary>
    internal RoomSettings GameplaySettings => _settings;

    /// <summary>The server's Unix ms of the Tick being applied (the last one seen by a gameplay hook).</summary>
    internal long GameplayTimeMs { get; private set; }

    /// <summary>The services Rule Handlers are resolved from: one scope for the Room's life, disposed once it closed.</summary>
    private IServiceProvider GameplayServices => (_gameplayScope ??= Services.Provider.CreateScope()).ServiceProvider;

    private Dictionary<int, GameActionEntry> GameActions => _gameActions ??= GameActionTable.Build(Services.Gameplay, BuiltInActions.For(this));

    /// <summary>Marks the calling thread as the Room thread (Entity message handlers and other Room code that calls Game code).</summary>
    /// <returns>The scope; dispose it when done.</returns>
    internal RoomSynchronizationContext.Scope EnterRoomThread() => SyncContext.Enter();

    /// <summary>The gameplay state of a member (inventory, Game data), or null; the persistence side reads it for Player saves.</summary>
    /// <param name="playerId">The Player id.</param>
    /// <returns>The state.</returns>
    internal PlayerGameplay? GameplayOf(int playerId) => _gameplayPlayers.GetValueOrDefault(playerId);

    /// <summary>The Rule Handler views of every member, by Player id.</summary>
    /// <returns>The views.</returns>
    internal IReadOnlyList<IRoomPlayer> GameplayPlayers() =>
        [.. _gameplayPlayers.Values.OrderBy(state => state.Member.Player.PlayerId).Select(state => state.View)];

    partial void ApplyGameAction(GameActionCommand command, long nowMs)
    {
        GameplayTimeMs = nowMs;
        var message = command.Message;
        if (!_members.TryGetValue(command.Player.PlayerId, out var member) || !ReferenceEquals(member.Player, command.Player))
        {
            Refuse(command.Client, message, command.Player.PlayerId, UnknownActionName, EngineGameErrors.NotInRoom, "not in this Room");
            return;
        }

        var player = GameplayFor(member);
        if (!GameActions.TryGetValue(message.ActionTag, out var entry))
        {
            Refuse(command.Client, message, member.Player.PlayerId, UnknownActionName, EngineGameErrors.UnknownAction.With("tag", message.ActionTag), "no handler for the tag");
            return;
        }

        if (player.Pending.Count >= _settings.MaxPendingActionsPerPlayer)
        {
            Refuse(command.Client, message, member.Player.PlayerId, entry.Name, EngineGameErrors.TooManyPending.With("limit", _settings.MaxPendingActionsPerPlayer), "too many pending");
            return;
        }

        if (player.Limits.TryStart(entry.Tag, entry.Options, nowMs) is { } limited)
        {
            Refuse(command.Client, message, member.Player.PlayerId, entry.Name, EngineGameErrors.Refused.With("reason", limited), limited);
            return;
        }

        if (entry.Options.RequirePlacedCharacter && !(_entities.TryGetValue(member.NetId, out var character) && character.Transform is not null))
        {
            Refuse(command.Client, message, member.Player.PlayerId, entry.Name, EngineGameErrors.Refused.With("reason", "unplaced"), "unplaced");
            return;
        }

        var pending = new PendingGameAction(player, command.Client, entry, message.RequestId, nowMs);
        player.Pending.Add(pending);
        var context = new GameActionContext(GameRoom, player.View, ServerTick, nowMs, CriticalWorld, pending.Aborted);
        using (SyncContext.Enter())
        {
            _ = RunGameActionAsync(pending, context, message.Payload);
        }
    }

    partial void ApplyGameContinuation(GameContinuationCommand command, long nowMs)
    {
        GameplayTimeMs = nowMs;
        using (SyncContext.Enter())
        {
            try
            {
                command.Callback(command.State);
            }
            catch (Exception exception) when (exception is not OutOfMemoryException)
            {
                GameplayLog.RoomCallbackFailed(_logger, exception, ToyArtErrorCodes.GameActionFailed, "A continuation", Id);
            }
        }
    }

    partial void TickGameplay(long nowMs)
    {
        GameplayTimeMs = nowMs;
        using (SyncContext.Enter())
        {
            ExpireGameActions(nowMs);
        }

        foreach (var player in _gameplayPlayers.Values)
        {
            if (player.Member.Client is not null && player.SentInventoryRevision != player.Inventory.Revision)
            {
                SendInventory(player);
            }
        }

        SyncContext.FlushDeferred();
    }

    partial void OnMemberJoinedGameplay(RoomMember member, long nowMs)
    {
        GameplayTimeMs = nowMs;
        var player = GameplayFor(member);
        SendInventory(player);
        SendKitState(member); // M16 §18.2: both Flag scopes in full and the running World Transformations.
        if (LevelFlow == LevelFlowPhase.Idle)
        {
            NotifyLevelStarted(); // During a change the first LevelStart runs it (§17.6).
        }

        using (SyncContext.Enter())
        {
            foreach (var hook in GameplayServices.GetServices<IRoomHooks>())
            {
                _ = RunHookAsync(() => hook.OnPlayerJoinedAsync(GameRoom, player.View), "OnPlayerJoinedAsync");
            }
        }
    }

    /// <summary>
    /// Runs the Game's <c>IRoomHooks.OnLevelStartedAsync</c> once per Level activation (the Room's
    /// first Level, then each switch): on the first join while no change runs, and when the Level flow
    /// calls it after the first <c>LevelStart</c> of a change (§11.1).
    /// </summary>
    internal void NotifyLevelStarted()
    {
        if (_levelStartedHooksRan == LevelActivation)
        {
            return;
        }

        _levelStartedHooksRan = LevelActivation;
        using (SyncContext.Enter())
        {
            foreach (var hook in GameplayServices.GetServices<IRoomHooks>())
            {
                _ = RunHookAsync(() => hook.OnLevelStartedAsync(GameRoom), "OnLevelStartedAsync");
            }
        }
    }

    partial void OnMemberLeavingGameplay(RoomMember member, long nowMs)
    {
        GameplayTimeMs = nowMs;
        if (!_gameplayPlayers.TryGetValue(member.Player.PlayerId, out var player) || !ReferenceEquals(player.Member, member))
        {
            return;
        }

        using (SyncContext.Enter())
        {
            foreach (var pending in player.Pending)
            {
                pending.MarkDone();
                pending.Abort();
            }

            player.Pending.Clear();
            foreach (var hook in GameplayServices.GetServices<IRoomHooks>())
            {
                _ = RunHookAsync(() => hook.OnPlayerLeftAsync(GameRoom, player.View), "OnPlayerLeftAsync");
            }
        }

    }

    /// <summary>Disposes the Rule Handlers' scope (the closed Room's last Tick); Scoped handlers end with the Room.</summary>
    private void EndGameplayScope()
    {
        _gameplayScope?.Dispose();
        _gameplayScope = null;
    }

    /// <summary>Drops the leaving member's gameplay state, after the persistence side saved it (<see cref="OnMemberLeaving"/>).</summary>
    private void ForgetGameplay(RoomMember member)
    {
        if (_gameplayPlayers.TryGetValue(member.Player.PlayerId, out var player) && ReferenceEquals(player.Member, member))
        {
            _gameplayPlayers.Remove(member.Player.PlayerId);
        }
    }

    private PlayerGameplay GameplayFor(RoomMember member)
    {
        if (_gameplayPlayers.TryGetValue(member.Player.PlayerId, out var existing) && ReferenceEquals(existing.Member, member))
        {
            return existing;
        }

        _itemCatalog ??= Services.Provider.GetService<IItemCatalog>()
            ?? new DefaultItemCatalog(Options.Create(new ToyArtOptions { Inventory = { DefaultMaxStack = _settings.DefaultMaxStack } }));
        var check = SyncContext.CheckOnRoomThread;
        var inventory = new PlayerInventory(_settings.InventorySlots, _itemCatalog, check);
        member.PlayerData.ThreadCheck = check;
        if (member.JoinedSave is { } save)
        {
            inventory.Restore(save.Inventory);
            member.PlayerData.Load(save.Data); // Before the Room hooks run; the persistence join hook loads the same entries.
        }

        var player = new PlayerGameplay(member, inventory, member.PlayerData, state => new RoomPlayerView(this, state));
        _gameplayPlayers[member.Player.PlayerId] = player;
        return player;
    }

    private async Task RunGameActionAsync(PendingGameAction pending, GameActionContext context, byte[] payload)
    {
        try
        {
            await RunAndAnswerAsync(pending, context, payload).ConfigureAwait(true);
        }
        finally
        {
            pending.Dispose(); // The handler is over on every path (answered, timed out or its caller left).
        }
    }

    private async Task RunAndAnswerAsync(PendingGameAction pending, GameActionContext context, byte[] payload)
    {
        GameActionRun run;
        try
        {
            run = await pending.Entry.RunAsync(GameplayServices, context, payload, _settings.MaxPayloadDepth).ConfigureAwait(true);
        }
        catch (Exception exception) when (exception is not OutOfMemoryException)
        {
            if (!pending.Done)
            {
                GameplayLog.ActionFailed(_logger, exception, ToyArtErrorCodes.GameActionFailed, pending.Entry.Name, pending.RequestId, context.Player.PlayerId, Id);
                Finish(pending, ok: false, [], EngineGameErrors.Failed);
            }

            return;
        }

        if (pending.Done)
        {
            return; // Timed out or the caller left: a late completion is ignored.
        }

        if (run.Outcome is not { } outcome)
        {
            GameplayLog.ActionRefused(_logger, ToyArtErrorCodes.GamePayloadMalformed, pending.Entry.Name, pending.Entry.Tag, pending.RequestId, context.Player.PlayerId, Id, run.Problem);
            Finish(pending, ok: false, [], EngineGameErrors.PayloadMalformed);
            return;
        }

        // A handler that returned default(GameActionOutcome<T>) failed without saying why: TAE8923.
        var error = !outcome.Ok && outcome.Error is null ? EngineGameErrors.Failed : outcome.Error;
        Finish(pending, outcome.Ok, outcome.Payload, error);
    }

    private void Finish(PendingGameAction pending, bool ok, byte[] payload, GameError? error)
    {
        pending.MarkDone();
        pending.Player.Pending.Remove(pending);
        var result = Result(pending.RequestId, pending.Entry.Tag, ok, payload, error);
        if (ProtocolValidation.Validate(result) is { } problem)
        {
            GameplayLog.ActionResultInvalid(_logger, ToyArtErrorCodes.GameActionFailed, pending.Entry.Name, pending.RequestId, pending.Player.Member.Player.PlayerId, Id, problem);
            result = Result(pending.RequestId, pending.Entry.Tag, false, [], EngineGameErrors.Failed);
            ok = false;
            error = EngineGameErrors.Failed;
        }

        pending.Client.Send(result);
        var outcomeLabel = ok && error is null ? "ok" : (error ?? EngineGameErrors.Failed).Code;
        _metrics.RecordGameAction(pending.Entry.Name, outcomeLabel, GameplayTimeMs - pending.StartedMs);
    }

    private void ExpireGameActions(long nowMs)
    {
        foreach (var player in _gameplayPlayers.Values)
        {
            foreach (var pending in player.Pending.Where(pending => nowMs - pending.StartedMs >= _settings.GameActionTimeoutMs).ToList())
            {
                GameplayLog.ActionTimedOut(_logger, ToyArtErrorCodes.GameActionTimeout, pending.Entry.Name, pending.RequestId, player.Member.Player.PlayerId, Id, _settings.GameActionTimeoutMs);
                Finish(pending, ok: false, [], EngineGameErrors.Timeout);
                pending.Abort();
            }
        }
    }

    private void Refuse(IRoomClient client, GameAction message, int playerId, string action, GameError error, string reason)
    {
        GameplayLog.ActionRefused(_logger, error.Code, action, message.ActionTag, message.RequestId, playerId, Id, reason);
        client.Send(Result(message.RequestId, message.ActionTag, false, [], error));
        _metrics.RecordGameAction(action, error.Code, 0);
    }

    private void SendInventory(PlayerGameplay player)
    {
        var slots = player.Inventory.CopySlots().Select(slot => new InventorySlot { ItemId = slot.ItemId, Count = slot.Count }).ToArray();
        var payload = EngineActions.InventoryChanged.Payload.Encode(new InventoryChangedEvent { Revision = player.Inventory.Revision, Slots = slots });
        player.Member.Client?.Send(new GameEvent { ServerTick = ServerTick, EventTag = EngineActions.InventoryChanged.Tag, Payload = payload });
        player.SentInventoryRevision = player.Inventory.Revision;
    }

    private async Task RunHookAsync(Func<ValueTask> hook, string what)
    {
        try
        {
            await hook().ConfigureAwait(true);
        }
        catch (Exception exception) when (exception is not OutOfMemoryException)
        {
            GameplayLog.RoomCallbackFailed(_logger, exception, ToyArtErrorCodes.GameActionFailed, "IRoomHooks." + what, Id);
        }
    }

    private static GameActionResult Result(uint requestId, int tag, bool ok, byte[] payload, GameError? error) => new()
    {
        RequestId = requestId,
        ActionTag = tag,
        Ok = ok,
        Payload = payload,
        Error = error is null ? null : EngineGameErrors.ToWire(error),
    };
}
