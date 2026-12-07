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
/// graceful shutdown's final batch. The Room thread never touches SQLite: the Level flow loads the
/// Game World and Player saves off the Room thread (<c>Room.LevelLoading.cs</c>), writes go through
/// the <see cref="IPersistenceWriter"/>.
/// </summary>
internal sealed partial class Room
{
    private bool _worldAttached;
    private string _worldLevel = "";
    private bool _worldWritable;
    private bool _flushWhenEmpty;
    private long _nextFlushMs = long.MinValue;
    private IPersistenceWriter? _writer;

    /// <summary>True when the current Game World is loaded and its changes are written (persistence on, load succeeded).</summary>
    internal bool PersistenceWritable => !WorldLoading && _worldWritable;

    /// <summary>True while the current Level's Game World is still loading (Edit Layer changes throw until it is loaded).</summary>
    internal bool WorldLoading => !_worldAttached || _worldLevel != Level;

    private IPersistenceWriter? Writer => _writer ??= Services.Provider.GetService<IPersistenceWriter>();

    /// <summary>
    /// Makes <paramref name="world"/> the Room's Game World (M10 §5.3, §10.3): its Edit ops are applied
    /// to the Entity store, persisted states replace the Level ones, and every member that plays the
    /// Level gets the full Edit Layers in this Tick's <see cref="TickPersistence"/> (members still
    /// loading a Level change get them after their <c>LevelStart</c>). The Level flow calls this (Room
    /// thread, or before the first Tick) once the Level's networked Entities exist. A failed load
    /// (<paramref name="loadFailed"/>) runs the World without writes, so nothing saved is overwritten.
    /// </summary>
    /// <param name="worldId">The Game World id ("" when persistence is off).</param>
    /// <param name="world">The loaded World, or null when nothing was loaded.</param>
    /// <param name="loadFailed">True when the load failed (TAE8938).</param>
    internal void AttachGameWorld(string worldId, GameWorldData? world, bool loadFailed)
    {
        ArgumentNullException.ThrowIfNull(worldId);
        _worldLevel = Level;
        _worldAttached = true;
        WorldId = worldId;
        _worldWritable = worldId.Length > 0 && !loadFailed && _settings.PersistenceEnabled;
        _editLayer = new EditLayerState(_settings.MaxEditOpsPerChunk);
        _queuedEntityTicks.Clear();
        _unsavedRemovals.Clear();
        ForgetDepartures(worldId); // Failed saves of departed Players (_retrySaves) carry their World and stay.
        AttachWorldFlags(worldId, world?.Flags); // M16 §18.4: the same Game World keeps its Flags in memory.
        ResetKitForWorld();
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
        if (member.IsGuestSeat)
        {
            return Task.FromResult(true); // A guest seat keeps no Player Save: nothing to write (ADR 0102).
        }

        if (member.SaveLoadFailed)
        {
            return Task.FromResult(false); // Its stored save could not be read: writing would overwrite it.
        }

        var completion = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
        Flush(allSaves: false, forced: member, completion);
        return completion.Task;
    }

    partial void TickPersistence(long nowMs)
    {
        if (WorldLoading)
        {
            return;
        }

        foreach (var member in _members.Values)
        {
            if (!member.EditOpsSynced && !member.AwaitingLevelStart)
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
        if (member.IsGuestSeat)
        {
            member.EditOpsSynced = true; // Its connection got EditOps{full} through the primary member.
            return;
        }

        member.PlayerData.Load(member.JoinedSave?.Data);
        member.SavedInventory = member.JoinedSave?.Inventory ?? [];
        member.QueuedSave = CurrentSaveFingerprint(member);
        member.EditOpsSynced = false;
        if (!WorldLoading && !member.AwaitingLevelStart)
        {
            SendFullEditOps(member); // A member joining during a Level change gets them after its LevelStart.
        }
    }

    partial void OnMemberLevelStartedPersistence(RoomMember member, long nowMs)
    {
        member.EditOpsSynced = false;
        if (!WorldLoading)
        {
            SendFullEditOps(member);
        }
    }

    partial void OnMemberLeavingPersistence(RoomMember member, long nowMs)
    {
        if (PersistenceWritable && !member.IsGuestSeat) // A guest seat keeps no Player Save (ADR 0102).
        {
            QueueDepartureSave(member);
            RememberDeparture(member);
            _flushWhenEmpty = true;
        }
    }

    partial void ApplyPlayerSaveLoaded(PlayerSaveLoadedCommand command, long nowMs)
    {
        if (!_members.TryGetValue(command.Player.PlayerId, out var member))
        {
            return;
        }

        if (command.WorldId != WorldId)
        {
            return; // A save of a Game World the Room left meanwhile.
        }

        member.JoinedSave = command.Save;
        member.SaveLoadFailed = command.Failed; // A failed load is not "no save": nothing is written over the stored one.
        member.PlayerData.Load(command.Save?.Data);
        member.SavedInventory = command.Save?.Inventory ?? [];
        member.QueuedSave = CurrentSaveFingerprint(member);
        SendFullPlayerFlags(member); // Its Player Flags come with the save (M16 §18.4).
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
            NoteEvictionBatchFailed(command.BatchId);
        }

        flight.Completion?.TrySetResult(command.Succeeded);
        StampWrittenDepartures();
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

    private void SendFullEditOps(RoomMember member)
    {
        if (member.Client is not { } client)
        {
            return;
        }

        if (HostsOpenWorld)
        {
            member.EditOpsSynced = true; // M13 §12.2: each Chunk's layer comes with its ChunkEdits reply.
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
