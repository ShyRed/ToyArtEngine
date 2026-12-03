using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Generation.Critical;
using ToyArtEngine.Server.OpenWorld;
using ToyArtEngine.Server.OpenWorld.Internal;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// Loading a Chunk slot (M13 contract §11.2, §14.3, invariant 4): one background task reads the
/// Chunk's stored state (its Edit Layer, revision and persistent Entities, the states of the Entities
/// homed in it included) and only then generates its Critical Data with the pinned Generator
/// Versions, so the revision is always read before the pins (an upgrade writes the pins and bumps the
/// revision in one transaction). Both parts arrive as Room commands. On the slot's arrival the Room
/// spawns the Chunk's Level networked Entities again (those not in memory and not removed by an op),
/// applies its ops, then the stored states. An upgrade that arrives while the slot is Loading is
/// applied after its Critical Data.
/// </summary>
internal sealed partial class Room
{
    /// <summary>Loads a slot's stored state, then its Critical Data, off the Room thread.</summary>
    private void StartSlotLoad(ChunkSlot slot)
    {
        var chunk = slot.Chunk;
        var load = slot.Load;
        var worldId = WorldId;
        var recipe = LevelInfo.Recipe;
        var request = recipe is null ? null : Request(worldId, chunk, recipe) with { Priority = slot.Priority, PinnedRecipe = Pin?.Recipe };
        var options = new ChunkLoadOptions([.. LevelEntitiesIn(chunk).Select(entry => entry.StableId)], ReserveSeqs: !EditLayerData.KnowsLastSeq(chunk));
        _ = Task.Run(async () =>
        {
            uint revision;
            try
            {
                var data = worldId.Length == 0 ? ChunkStoreData.Empty(chunk) : await Services.Worlds.LoadChunkAsync(worldId, chunk, options, CancellationToken.None).ConfigureAwait(false);
                revision = data.Revision;
                Post(new ChunkLoadedCommand(chunk, load, data.Ops, data.Info, data.Entities, null));
            }
            catch (Exception exception) when (exception is not OutOfMemoryException)
            {
                Post(new ChunkLoadedCommand(chunk, load, [], new EditChunkInfo(0, 0, 0), [], exception.Message));
                var failed = new CriticalLoadResult(null, ToyArtErrorCodes.ChunkLoadFailed, "the Chunk's stored state could not be read");
                Post(new ChunkCriticalReadyCommand(chunk, load, ChunkStoreData.FirstRevision, failed));
                return;
            }

            var critical = request is null
                ? new CriticalLoadResult(new CriticalChunkResult(chunk, "", [], 0, TimeSpan.Zero), null, null)
                : await RunCriticalAsync(request, CancellationToken.None).ConfigureAwait(false);
            Post(new ChunkCriticalReadyCommand(chunk, load, revision, critical));
        });
    }

    /// <summary>Loads a failed slot again: the part that failed is read or generated anew.</summary>
    private void RetrySlotLoad(ChunkSlot slot)
    {
        slot.Load = ++_nextSlotLoad;
        if (slot.StoreFailed)
        {
            slot.StoreFailed = false;
            slot.StoreLoaded = false;
        }

        slot.CriticalDone = false;
        slot.CriticalFailed = false;
        slot.FailureCode = null;
        slot.FailureMessage = "";
        SetState(slot, OpenWorldChunkState.Loading, CurrentTimeMs);
        StartSlotLoad(slot);
    }

    partial void ApplyChunkLoaded(ChunkLoadedCommand command, long nowMs)
    {
        if (!_slots.TryGetValue(command.Chunk, out var slot) || slot.Load != command.Load || slot.StoreLoaded)
        {
            return; // A load of a slot that was evicted (or replaced) since, or a retry that only regenerates.
        }

        if (command.ErrorMessage is { } message)
        {
            var error = ServerErrors.ChunkLoadFailed(command.Chunk.ToString(), message);
            OpenWorldLog.ChunkLoadFailed(_logger, error.Code, Id, command.Chunk.ToString(), message);
            slot.StoreFailed = true;
            slot.FailureCode ??= error.Code;
            slot.FailureMessage = error.What;
        }
        else
        {
            RespawnLevelEntities(command);
            ChunkEditLayers.Load(command.Chunk, command.Ops, command.Info);
            ApplyChunkEntities(command.Entities);
        }

        slot.StoreLoaded = true;
        FinishLoading(slot, nowMs);
    }

    /// <summary>
    /// The Chunk's Level networked Entities that are not in memory (their Chunk was evicted) spawn
    /// again from the Level document, unless an op of the Chunk removes them (§11.2, invariant 6);
    /// stored states and ops apply after them.
    /// </summary>
    private void RespawnLevelEntities(ChunkLoadedCommand command)
    {
        var entries = LevelEntitiesIn(command.Chunk);
        if (entries.Count == 0)
        {
            return;
        }

        var removed = new HashSet<string>(StringComparer.Ordinal);
        foreach (var op in command.Ops)
        {
            if (op.Kind == EditOpKind.Remove)
            {
                removed.Add(op.StableId);
            }
        }

        foreach (var entry in entries)
        {
            if (!removed.Contains(entry.StableId) && EntityByStableId(entry.StableId) is null)
            {
                SpawnNetworked(entry.StableId, entry.Prefab, entry.Position, entry.Rotation, entry.Settings, null, CurrentTimeMs);
            }
        }
    }

    partial void ApplyChunkCriticalReady(ChunkCriticalReadyCommand command, long nowMs)
    {
        if (!_slots.TryGetValue(command.Chunk, out var slot) || slot.Load != command.Load || slot.CriticalDone)
        {
            return;
        }

        slot.CriticalDone = true;
        slot.Revision = command.Revision;
        if (command.Result.Result is { } result)
        {
            var data = ChunkCriticalData(command.Chunk, command.Revision, result);
            if (ProtocolValidation.Validate(data) is { } problem)
            {
                var error = ServerErrors.InvalidCriticalData("(every critical step)", result.Recipe, $"its CriticalData breaks the wire limits: {problem}");
                CriticalRoomsLog.GenerationFailed(_logger, error.Code, Id, result.Recipe, command.Chunk.X, command.Chunk.Z, error.What);
                Fail(slot, error.Code, error.What, nowMs);
            }
            else
            {
                SetSlotCritical(slot, command.Revision, result, data);
            }
        }
        else if (!slot.StoreFailed)
        {
            Fail(slot, command.Result.ErrorCode ?? ToyArtErrorCodes.ChunkLoadFailed, command.Result.ErrorMessage ?? "", nowMs);
        }

        if (slot.PendingUpgrade is { } upgrade)
        {
            slot.PendingUpgrade = null;
            if (!slot.Failed && upgrade.Revision >= slot.Revision)
            {
                ApplyUpgradeToSlot(slot, upgrade); // The upgrade's data is the one stored for its revision.
            }
        }

        if (slot.StoreFailed)
        {
            Fail(slot, slot.FailureCode ?? ToyArtErrorCodes.ChunkLoadFailed, slot.FailureMessage, nowMs);
        }
        else if (!slot.Failed)
        {
            slot.Failures = 0;
        }

        FinishLoading(slot, nowMs);
    }

    /// <summary>Stores a slot's Critical Data at <paramref name="revision"/> (a load or an upgrade, §14.3).</summary>
    private static void SetSlotCritical(ChunkSlot slot, uint revision, CriticalChunkResult result, CriticalData data)
    {
        slot.Revision = revision;
        slot.Critical = result;
        slot.Message = data;
        slot.World = new RoomCriticalWorld(revision, slot.Chunk, result);
        slot.Terrain = ChunkTerrain.Find(result);
        slot.GeneratedHeightsMm = slot.Terrain is { } terrain ? ChunkTerrain.HeightsMm(terrain.Terrain) : null;
        slot.EditedHeightsMm = null;
    }

    /// <summary>Marks a slot failed and sets its retry time: 1 s, doubling per failure in a row, at most 60 s (M13 §18).</summary>
    private static void Fail(ChunkSlot slot, string code, string message, long nowMs)
    {
        slot.CriticalFailed = !slot.StoreFailed;
        if (slot.FailureCode is null)
        {
            slot.FailureCode = code;
            slot.FailureMessage = message;
        }

        slot.Failures++;
        var delay = Math.Min(MaxSlotRetryMs, FirstSlotRetryMs << Math.Min(slot.Failures - 1, 16));
        slot.RetryAtMs = nowMs + delay;
    }

    /// <summary>A slot whose two parts arrived becomes Idle; this Tick's activity check makes it Active when used.</summary>
    private void FinishLoading(ChunkSlot slot, long nowMs)
    {
        if (!slot.StoreLoaded || !slot.CriticalDone || slot.State != OpenWorldChunkState.Loading)
        {
            return;
        }

        _metrics.RecordOpenWorldChunkLoad(!slot.Failed);
        SetState(slot, OpenWorldChunkState.Idle, nowMs);
    }
}
