using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Persistence;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// Loading the Level and Game World of a Level change (M10 contract §11.1 step 2) without stale data:
/// a change to the Game World the Room already runs (a restart) reuses its in-memory Edit Layers,
/// persisted states and Player saves, which are newer than the database until the final batch is
/// committed; a change to another Game World waits until no batch the Room queued for that World is
/// in flight (a quick return to a World just left), at most <c>LevelReadyTimeout</c>.
/// </summary>
internal sealed partial class Room
{
    private PendingLevelLoad? _pendingLoad;

    /// <summary>Queues the load of a Level change; it starts once the writes it depends on are committed.</summary>
    private void QueueLevelLoad(string level, LevelChangeReason reason, TaskCompletionSource? completion)
    {
        _pendingLoad = new PendingLevelLoad(level, reason, completion, CurrentTimeMs);
        StartLevelLoadWhenWritten(CurrentTimeMs);
    }

    /// <summary>Starts the queued load when no in-flight batch writes the target Game World (or the wait timed out).</summary>
    private void StartLevelLoadWhenWritten(long nowMs)
    {
        if (_pendingLoad is not { } pending)
        {
            return;
        }

        var writing = pending.Level != Level && _inFlight.Values.Any(flight => Writes(flight.Batch, pending.Level));
        if (writing && nowMs - pending.SinceMs < _settings.LevelReadyTimeoutMs)
        {
            return;
        }

        _pendingLoad = null;
        StartLevelLoad(pending);
    }

    private static bool Writes(PersistenceBatch batch, string worldId) =>
        batch.WorldId == worldId || batch.Saves.Any(save => save.WorldId == worldId);

    private void StartLevelLoad(PendingLevelLoad pending)
    {
        var (level, reason, completion, _) = pending;
        var currentWorld = PersistenceWritable ? WorldId : "";
        var currentOps = EditLayerData.All;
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

            if (!HostsOpenWorld && (info.OpenWorld is not null || info.OpenWorldProblems.Count > 0))
            {
                Post(new LevelLoadedCommand(level, reason, info, "", null, false, completion, IntoOpenWorld: true)); // ADR 0086: one Room per Open World.
                return;
            }

            var worldId = WorldIdOf(info);
            var reuse = worldId.Length > 0 && worldId == currentWorld;
            var critical = LoadCriticalAsync(info, worldId); // M12 §10.1: before the first Tick of the Level.
            var (world, failed) = reuse ? (null, false) : await LoadWorldAsync(worldId).ConfigureAwait(false);
            var prefabsFrom = reuse ? new GameWorldData(worldId, currentOps, []) : world;
            Post(new LevelLoadedCommand(level, reason, WithEditPrefabs(info, prefabsFrom), worldId, world, failed, completion, reuse, await critical.ConfigureAwait(false)));
        });
    }

    /// <summary>
    /// The running Game World as it is in memory (before the switch despawns it): its Edit ops and
    /// persisted states, each placed member's live Player save, and what the final batch did not take.
    /// </summary>
    private ReusedWorld CaptureWorld()
    {
        var names = _names.EntriesFrom(0);
        var states = new List<PersistedEntity>();
        foreach (var entity in _entities.Values)
        {
            if (entity.Persist && entity.StableId.Length > 0 && entity.Transform is { } transform)
            {
                states.Add(ToPersisted(entity, transform, names));
            }
        }

        var saves = new Dictionary<int, PlayerSave>();
        foreach (var member in _members.Values)
        {
            if (BuildSave(member, force: true) is { } save)
            {
                saves[member.Player.PlayerId] = save.Save;
            }
        }

        return new ReusedWorld(new GameWorldData(WorldId, EditLayerData.All, states), saves, EditLayerData.TakeUnsaved(), [.. _unsavedRemovals]);
    }

    /// <summary>After the switch: what the final batch could not take stays unsaved in the reused World.</summary>
    private void KeepUnsaved(ReusedWorld reused)
    {
        EditLayerData.ReturnUnsaved(reused.UnsavedOps);
        _unsavedRemovals.AddRange(reused.UnsavedRemovals);
    }

    /// <summary>
    /// The Player save a member starts the new Level with. A reused World keeps the live state: the
    /// member's captured save (its live position, inventory and data), and no database load, which
    /// could return an older save than the one just queued.
    /// </summary>
    private void PrepareSave(RoomMember member, ReusedWorld? reused)
    {
        if (reused is null)
        {
            member.JoinedSave = null;
            LoadSaveIfNeeded(member);
            return;
        }

        if (reused.Saves.TryGetValue(member.Player.PlayerId, out var save))
        {
            member.JoinedSave = save;
            member.SaveLoaded = true;
        }
        else if (member.SaveLoaded)
        {
            member.JoinedSave = null; // Unplaced (or its save failed to load): the live state stays, nothing is read.
        }
    }

    /// <summary>A Level change waiting for its load to start.</summary>
    /// <param name="Level">The new Level key.</param>
    /// <param name="Reason">Why the Level changes.</param>
    /// <param name="Completion">Completed when the Room switched.</param>
    /// <param name="SinceMs">When the change was asked for.</param>
    private sealed record PendingLevelLoad(string Level, LevelChangeReason Reason, TaskCompletionSource? Completion, long SinceMs);

    /// <summary>The in-memory Game World a same-World change keeps.</summary>
    /// <param name="World">Its Edit ops and persisted states.</param>
    /// <param name="Saves">The live Player saves by Player id.</param>
    /// <param name="UnsavedOps">Ops no batch took (a refused final batch).</param>
    /// <param name="UnsavedRemovals">Removals no batch took.</param>
    private sealed record ReusedWorld(GameWorldData World, Dictionary<int, PlayerSave> Saves, IReadOnlyList<EditOperation> UnsavedOps, string[] UnsavedRemovals);
}
