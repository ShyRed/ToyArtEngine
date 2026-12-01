using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Persistence;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// The Room side of persistence (M10 contract §10, ADR 0075): the Game World of the current Level
/// (loaded off the Room thread), dirty tracking of persisted Entities, Player saves and Edit ops,
/// a <see cref="PersistenceBatch"/> every <c>FlushInterval</c>, Player saves on leave, and the
/// graceful shutdown's final batch. The Room thread never touches SQLite: loads run on the thread
/// pool and come back as finished tasks, writes go through the <see cref="IPersistenceWriter"/>.
/// </summary>
internal sealed partial class Room
{
    private WorldLoadState _worldState;
    private string _worldLevel = "";
    private Task<GameWorldData>? _worldLoad;
    private bool _worldWritable;
    private bool _flushWhenEmpty;
    private long _nextFlushMs = long.MinValue;
    private IPersistenceWriter? _writer;

    private enum WorldLoadState
    {
        NotLoaded,
        Loading,
        Ready,
    }

    /// <summary>True when the current Game World is loaded and its changes are written (persistence on, load succeeded).</summary>
    internal bool PersistenceWritable => _worldState == WorldLoadState.Ready && _worldWritable;

    /// <summary>True while the current Level's Game World is still loading (Edit Layer changes throw until it is loaded).</summary>
    internal bool WorldLoading => _worldState != WorldLoadState.Ready || _worldLevel != Level;

    private IPersistenceWriter? Writer => _writer ??= Services.Provider.GetService<IPersistenceWriter>();

    /// <summary>
    /// Makes <paramref name="world"/> the Room's Game World (M10 §5.3, §10.3): its Edit ops are applied
    /// to the Entity store, persisted states replace the Level ones, and every member gets the full
    /// Edit Layers. The Level flow calls this (Room thread, or before the first Tick) once the Level's
    /// networked Entities exist; without such a call the Room loads the Game World itself in its first
    /// Ticks. A failed load (<paramref name="loadFailed"/>) runs the World without writes, so nothing
    /// saved is overwritten.
    /// </summary>
    /// <param name="worldId">The Game World id ("" when persistence is off).</param>
    /// <param name="world">The loaded World, or null when nothing was loaded.</param>
    /// <param name="loadFailed">True when the load failed (TAE8938).</param>
    internal void AttachGameWorld(string worldId, GameWorldData? world, bool loadFailed)
    {
        ArgumentNullException.ThrowIfNull(worldId);
        _worldLevel = Level;
        _worldLoad = null;
        _worldState = WorldLoadState.Ready;
        WorldId = worldId;
        _worldWritable = worldId.Length > 0 && !loadFailed && _settings.PersistenceEnabled;
        _editLayer = new EditLayerState(_settings.MaxEditOpsPerChunk);
        _queuedEntityTicks.Clear();
        _unsavedRemovals.Clear();
        _retrySaves.Clear();
        if (world is not null)
        {
            EditLayerData.Load(world.EditOps);
            foreach (var op in world.EditOps)
            {
                ApplyEditOp(op);
            }

            ApplyPersistedStates(world.Entities);
            PersistenceLog.WorldLoaded(_logger, Id, worldId, world.EditOps.Count, world.Entities.Count);
        }

        foreach (var entity in _entities.Values)
        {
            if (entity.Persist && entity.StableId.Length > 0)
            {
                _queuedEntityTicks[entity.StableId] = ServerTick;
            }
        }

        foreach (var member in _members.Values)
        {
            member.EditOpsSynced = false;
            SendFullEditOps(member);
        }
    }

    /// <summary>Hands every dirty record to the writer now (the Level flow calls it before the Level changes).</summary>
    internal void FlushPersistence() => Flush(allSaves: false, forced: null, completion: null);

    /// <summary>
    /// <c>SaveNow</c> (M10 §8.6): queues this member's Player save and the Game World's dirty records;
    /// the task completes (on the thread pool) once the writer committed them.
    /// </summary>
    /// <param name="member">The member to save.</param>
    /// <returns>True when written; false when persistence is off, the World failed to load or the write failed.</returns>
    internal Task<bool> SaveNowAsync(RoomMember member)
    {
        ArgumentNullException.ThrowIfNull(member);
        var completion = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
        Flush(allSaves: false, forced: member, completion);
        return completion.Task;
    }

    /// <summary>
    /// Loads the member's Player save of the current Game World off the Room thread (a Level change,
    /// §10.3); the result comes back as a <see cref="PlayerSaveLoadedCommand"/>, and
    /// <see cref="RoomMember.SaveLoading"/> is true until it is applied.
    /// </summary>
    /// <param name="member">The member.</param>
    internal void LoadPlayerSave(RoomMember member)
    {
        ArgumentNullException.ThrowIfNull(member);
        var player = member.Player;
        var worldId = WorldId;
        if (worldId.Length == 0)
        {
            return;
        }

        member.SaveLoading = true;
        var saves = Services.Saves;
        _ = Task.Run(async () =>
        {
            try
            {
                var save = await saves.LoadAsync(player.AccountId, worldId, CancellationToken.None).ConfigureAwait(false);
                Post(new PlayerSaveLoadedCommand(player, worldId, save, Failed: false));
            }
#pragma warning disable CA1031 // Any load failure leaves the Player without a save (TAE8938), never the Room without an answer.
            catch (Exception exception)
#pragma warning restore CA1031
            {
                var error = ServerErrors.PersistenceLoadFailed($"The Player save of Account {player.AccountId}", exception.Message);
                PersistenceLog.LoadFailed(_logger, error.Code, $"The Player save of Account {player.AccountId}", Id, exception.Message, exception);
                Post(new PlayerSaveLoadedCommand(player, worldId, null, Failed: true));
            }
        });
    }

    partial void TickPersistence(long nowMs)
    {
        AdvanceWorldLoad();
        if (_worldState != WorldLoadState.Ready)
        {
            return;
        }

        foreach (var member in _members.Values)
        {
            if (!member.EditOpsSynced)
            {
                SendFullEditOps(member);
            }
        }

        if (!_worldWritable)
        {
            return;
        }

        if (_members.Count == 0 && _flushWhenEmpty)
        {
            // The last member left: write now, the Room may close before the next interval.
            _flushWhenEmpty = false;
            FlushPersistence();
        }
        else if (_nextFlushMs == long.MinValue)
        {
            _nextFlushMs = nowMs + _settings.FlushIntervalMs;
        }
        else if (nowMs >= _nextFlushMs)
        {
            FlushPersistence();
            _nextFlushMs = nowMs + _settings.FlushIntervalMs;
        }
    }

    partial void OnMemberJoinedPersistence(RoomMember member, long nowMs)
    {
        member.PlayerData.Load(member.JoinedSave?.Data);
        member.SavedInventory = member.JoinedSave?.Inventory ?? [];
        member.QueuedSave = CurrentSaveFingerprint(member);
        member.EditOpsSynced = false;
        if (!WorldLoading)
        {
            SendFullEditOps(member);
        }
    }

    partial void OnMemberLeavingPersistence(RoomMember member, long nowMs)
    {
        if (PersistenceWritable)
        {
            QueueDepartureSave(member);
            _flushWhenEmpty = true;
        }
    }

    partial void ApplyPlayerSaveLoaded(PlayerSaveLoadedCommand command, long nowMs)
    {
        if (!_members.TryGetValue(command.Player.PlayerId, out var member))
        {
            return;
        }

        member.SaveLoading = false;
        if (command.WorldId != WorldId)
        {
            return; // A save of a Game World the Room left meanwhile.
        }

        member.JoinedSave = command.Save;
        member.PlayerData.Load(command.Save?.Data);
        member.SavedInventory = command.Save?.Inventory ?? [];
        member.QueuedSave = CurrentSaveFingerprint(member);
    }

    partial void ApplyPersistenceCommitted(PersistenceCommittedCommand command, long nowMs)
    {
        if (!_inFlight.Remove(command.BatchId, out var flight))
        {
            return;
        }

        if (!command.Succeeded)
        {
            Revert(flight);
        }

        flight.Completion?.TrySetResult(command.Succeeded);
    }

    /// <summary>
    /// Graceful shutdown (M10 §10.7 step 2): the final batch of every dirty record plus every
    /// member's Player save goes to the writer first, then each member gets
    /// <c>Disconnect{serverShutdown}</c> (closing with 1001), then the Room stops ticking.
    /// </summary>
    partial void ApplyShutdown(ShutdownCommand command, long nowMs)
    {
        if (PersistenceWritable)
        {
            Flush(allSaves: true, forced: null, completion: null);
        }

        var error = ServerErrors.ShuttingDown();
        foreach (var member in _members.Values)
        {
            if (member.Client is { } client)
            {
                client.Disconnect(DisconnectReason.ServerShutdown, error);
                member.Client = null;
                member.DisconnectedAtMs = nowMs;
            }
        }

        MarkClosed();
        command.Done.TrySetResult();
    }

    /// <summary>Starts the Game World load of the current Level, or attaches a finished one (the fallback when the Level flow attached none).</summary>
    private void AdvanceWorldLoad()
    {
        if (_worldState == WorldLoadState.Loading && _worldLoad is { IsCompleted: true } load)
        {
            if (_worldLevel != Level)
            {
                _worldState = WorldLoadState.NotLoaded; // The Level changed while loading: load the new one.
            }
            else if (load.IsCompletedSuccessfully)
            {
                AttachGameWorld(_worldLevel, load.Result, loadFailed: false);
            }
            else
            {
                var problem = load.Exception?.GetBaseException() ?? new OperationCanceledException();
                var error = ServerErrors.PersistenceLoadFailed($"Game World \"{_worldLevel}\"", problem.Message);
                PersistenceLog.LoadFailed(_logger, error.Code, $"Game World \"{_worldLevel}\"", Id, problem.Message, problem);
                AttachGameWorld(_worldLevel, null, loadFailed: true);
            }
        }

        if (_worldState != WorldLoadState.Loading && _worldLevel != Level)
        {
            StartWorldLoad();
        }
    }

    private void StartWorldLoad()
    {
        if (!_settings.PersistenceEnabled)
        {
            AttachGameWorld("", null, loadFailed: false);
            return;
        }

        var level = Level;
        var worlds = Services.Worlds;
        _worldLevel = level;
        _worldState = WorldLoadState.Loading;
        WorldId = level;
        _worldLoad = Task.Run(() => worlds.LoadAsync(level, CancellationToken.None));
    }

    private void SendFullEditOps(RoomMember member)
    {
        if (member.Client is not { } client)
        {
            return;
        }

        var all = EditLayerData.All;
        var index = 0;
        do
        {
            var count = Math.Min(MaxEditOpsPerMessage, all.Count - index);
            var ops = new EditOp[count];
            for (var offset = 0; offset < count; offset++)
            {
                ops[offset] = ToWire(all[index + offset]);
            }

            client.Send(new EditOps { WorldId = WorldId, Full = index == 0, Ops = ops });
            index += count;
        }
        while (index < all.Count);

        member.EditOpsSynced = true;
    }

    private SaveFingerprint CurrentSaveFingerprint(RoomMember member)
    {
        IReadOnlyList<InventorySlotState>? slots = null;
        uint revision = 0;
        ReadSaveInventory(member, ref slots, ref revision);
        var transformTick = _entities.TryGetValue(member.NetId, out var character) ? character.TransformChangedTick : 0;
        return new SaveFingerprint(transformTick, revision, member.PlayerData.Version);
    }

    /// <summary>
    /// B2 (gameplay): the member's inventory slots and revision for its Player save. Without an
    /// implementation the save keeps the inventory it was loaded with (<see cref="RoomMember.SavedInventory"/>).
    /// </summary>
    /// <param name="member">The member.</param>
    /// <param name="slots">Set to the inventory's slots.</param>
    /// <param name="revision">Set to the inventory's revision.</param>
    partial void ReadSaveInventory(RoomMember member, ref IReadOnlyList<InventorySlotState>? slots, ref uint revision);
}
