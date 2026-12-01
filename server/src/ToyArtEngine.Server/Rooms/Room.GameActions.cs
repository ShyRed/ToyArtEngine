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
    private (string Level, uint ChangeId)? _levelStartedHooksRan;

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

    /// <summary>The services Rule Handlers are resolved from: one scope per Room while it has members.</summary>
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

    /// <summary>The host (§11.1): <see cref="HostPlayerId"/> when that member is here, else the creator's Player, else the earliest member.</summary>
    /// <returns>The host's Player id, or 0 when the Room is empty.</returns>
    internal int CurrentHostPlayerId()
    {
        if (_settings.SinglePlayer && _members.Count == 1)
        {
            return _members.Keys.Single();
        }

        if (HostPlayerId != 0 && _members.ContainsKey(HostPlayerId))
        {
            return HostPlayerId;
        }

        var host = _members.Values.FirstOrDefault(member => member.Player.AccountId == CreatedBy)
            ?? _members.Values.OrderBy(member => member.JoinedAtMs).ThenBy(member => member.Player.PlayerId).FirstOrDefault();
        return host?.Player.PlayerId ?? 0;
    }

    /// <summary>Sends a Game event to one member, or to every connected member when <paramref name="playerId"/> is null.</summary>
    /// <param name="tag">The event tag.</param>
    /// <param name="payload">The encoded payload.</param>
    /// <param name="playerId">The receiving Player, or null.</param>
    internal void SendGameEvent(int tag, byte[] payload, int? playerId)
    {
        var message = new GameEvent { ServerTick = ServerTick, EventTag = tag, Payload = payload };
        if (ProtocolValidation.Validate(message) is { } problem)
        {
            throw new ArgumentException($"The Game event with tag {tag} breaks the wire limits: {problem}", nameof(payload));
        }

        foreach (var member in _members.Values)
        {
            if (playerId is null || member.Player.PlayerId == playerId)
            {
                member.Client?.Send(message);
            }
        }
    }

    /// <summary>
    /// Starts a Level change (§11.1) through the Level flow; null and <paramref name="loaded"/> when it
    /// started, else the refusal (TAE8932: invalid key, change in progress, Level flow unavailable).
    /// </summary>
    /// <param name="level">The new Level key.</param>
    /// <param name="reason">Why the Level changes.</param>
    /// <param name="loaded">Completes when the new Level is loaded on the server.</param>
    /// <returns>Null when started, else the refusal.</returns>
    internal GameError? TryStartLevelChange(string level, LevelChangeReason reason, out Task loaded)
    {
        loaded = Task.CompletedTask;
        if (!RoomIds.IsLevelKey(level))
        {
            return EngineGameErrors.LevelChangeRefused.With("reason", "invalidLevel");
        }

        var completion = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        GameError? refused = null;
        var started = false;
        BeginLevelChange(level, reason, completion, ref refused, ref started);
        if (!started)
        {
            return refused ?? EngineGameErrors.LevelChangeRefused.With("reason", "unavailable");
        }

        loaded = completion.Task;
        return null;
    }

    /// <summary>Queues a <c>SaveNow</c> of a member through the persistence side; null when nothing is saved.</summary>
    /// <param name="playerId">The Player.</param>
    /// <returns>The ticket completed at the commit, or null.</returns>
    internal SaveNowTicket? QueueSaveNow(int playerId)
    {
        if (!_members.TryGetValue(playerId, out var member) || Services.Provider.GetService<IPlayerSaveRequests>() is not { } requests)
        {
            return null;
        }

        var ticket = new SaveNowTicket();
        return requests.TryQueue(this, member, ticket) ? ticket : null;
    }

    /// <summary>Moves ownership as a Rule Handler decides (§8.2 <c>SetOwner</c>), through the ownership side when it handles it.</summary>
    /// <param name="netId">The Entity.</param>
    /// <param name="ownerPlayerId">The new Owner (0 = the server).</param>
    internal void SetOwnerByRule(uint netId, int ownerPlayerId)
    {
        if (!_entities.TryGetValue(netId, out var entity) || entity.OwnerPlayerId == ownerPlayerId)
        {
            return;
        }

        var handled = false;
        SetOwnerFromRule(entity, ownerPlayerId, GameplayTimeMs, ref handled);
        if (!handled)
        {
            entity.OwnerPlayerId = ownerPlayerId;
            entity.HeldByPlayerId = 0;
            entity.OwnerChangedTick = ServerTick;
            entity.LastOwnerChangeMs = GameplayTimeMs;
        }
    }

    /// <summary>The Game World's Edit Layers from the persistence side, or <see cref="UnavailableEditLayers"/>.</summary>
    /// <returns>The Edit Layers.</returns>
    internal IEditLayers EditLayers()
    {
        IEditLayers? edits = null;
        ProvideEditLayers(ref edits);
        return edits ?? UnavailableEditLayers.Instance;
    }

    /// <summary>B1 (<c>Room.LevelFlow.cs</c>): starts a Level change; sets <paramref name="started"/>, or <paramref name="refused"/> (TAE8932).</summary>
    partial void BeginLevelChange(string level, LevelChangeReason reason, TaskCompletionSource loaded, ref GameError? refused, ref bool started);

    /// <summary>B1 (<c>Room.Ownership.cs</c>): moves ownership for a Rule Handler (messages, held state); sets <paramref name="handled"/>.</summary>
    partial void SetOwnerFromRule(ServerEntity entity, int ownerPlayerId, long nowMs, ref bool handled);

    /// <summary>B3 (<c>Room.Persistence.cs</c>): the Game World's Edit Layers.</summary>
    partial void ProvideEditLayers(ref IEditLayers? edits);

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
        var context = new GameActionContext(GameRoom, player.View, ServerTick, nowMs, pending.Aborted);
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
        NotifyLevelStarted();
        using (SyncContext.Enter())
        {
            foreach (var hook in GameplayServices.GetServices<IRoomHooks>())
            {
                _ = RunHookAsync(() => hook.OnPlayerJoinedAsync(GameRoom, player.View), "OnPlayerJoinedAsync");
            }
        }
    }

    /// <summary>
    /// Runs the Game's <c>IRoomHooks.OnLevelStartedAsync</c> once per Level and Level change id: on the
    /// first join, and when the Level flow calls it after <c>LevelStart</c> (§11.1).
    /// </summary>
    internal void NotifyLevelStarted()
    {
        if (_levelStartedHooksRan == (Level, LevelChangeId))
        {
            return;
        }

        _levelStartedHooksRan = (Level, LevelChangeId);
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
        if (!_gameplayPlayers.Remove(member.Player.PlayerId, out var player))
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

        if (_members.Count <= 1)
        {
            // The last member leaves: scoped handlers end with it (a later member gets a new scope).
            _gameplayScope?.Dispose();
            _gameplayScope = null;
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
        var data = new PlayerDataStore(check);
        if (member.JoinedSave is { } save)
        {
            inventory.Restore(save.Inventory);
            data.Restore(save.Data);
        }

        var player = new PlayerGameplay(member, inventory, data, state => new RoomPlayerView(this, state));
        _gameplayPlayers[member.Player.PlayerId] = player;
        return player;
    }

    private async Task RunGameActionAsync(PendingGameAction pending, GameActionContext context, byte[] payload)
    {
        GameActionRun run;
        try
        {
            run = await pending.Entry.RunAsync(GameplayServices, context, payload, PayloadCodec<object>.DefaultMaxDepth).ConfigureAwait(true);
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

        Finish(pending, outcome.Ok, outcome.Payload, outcome.Error);
        pending.Dispose();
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
            error = EngineGameErrors.Failed;
        }

        pending.Client.Send(result);
        _metrics.RecordGameAction(pending.Entry.Name, ok && error is null ? "ok" : error!.Code, GameplayTimeMs - pending.StartedMs);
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
