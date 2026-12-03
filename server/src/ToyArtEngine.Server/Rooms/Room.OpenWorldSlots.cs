using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Generation.Critical;
using ToyArtEngine.Server.OpenWorld;
using ToyArtEngine.Server.OpenWorld.Internal;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// Chunk slots (M13 contract §11.2, SRV-35): a slot loads its stored state through
/// <c>IWorldStore.LoadChunkAsync</c> and its Critical Data through the generation service (pinned
/// Recipe, §11.6) off the Room thread, both arriving as Room commands; it is Active while a member is
/// subscribed, a Player Character is within <c>ActivationRadius</c> or an owned Entity is in it, else
/// Idle; an Idle slot is evicted after <c>ChunkEvictAfter</c> (<c>Room.OpenWorldEviction.cs</c>).
/// </summary>
internal sealed partial class Room
{
    partial void TickOpenWorld(long nowMs)
    {
        if (!HostsOpenWorld || WorldLoading || OpenWorldSetting is null)
        {
            return;
        }

        KeepNearPlayersLoaded();
        DropDistantRequests();
        UpdateSlotStates(nowMs);
        ServeChunkQueues(nowMs);
        EvictIdleSlots(nowMs);
        StartPendingLoads();
        PublishSlots();
    }

    /// <summary>The slot of <paramref name="chunk"/>, created and loading when there is none.</summary>
    private ChunkSlot EnsureSlot(ChunkKey chunk, CriticalPriority priority)
    {
        if (_slots.TryGetValue(chunk, out var slot))
        {
            if (slot.StartPending && priority == CriticalPriority.Now)
            {
                slot.Priority = CriticalPriority.Now;
            }

            return slot;
        }

        slot = new ChunkSlot(chunk, ++_nextSlotLoad) { Priority = priority };
        _slots[chunk] = slot;
        _metrics.RecordOpenWorldChunks("loading", 1);
        if (EvictionWritesPending())
        {
            slot.StartPending = true;
        }
        else
        {
            StartSlotLoad(slot);
        }

        return slot;
    }

    /// <summary>Loads a slot's stored state and Critical Data off the Room thread (invariant 4).</summary>
    private void StartSlotLoad(ChunkSlot slot)
    {
        slot.StartPending = false;
        var chunk = slot.Chunk;
        var load = slot.Load;
        var worldId = WorldId;
        var recipe = LevelInfo.Recipe;
        var request = recipe is null ? null : Request(worldId, chunk, recipe) with { Priority = slot.Priority, PinnedRecipe = Pin?.Recipe };
        _ = Task.Run(async () =>
        {
            var critical = request is null
                ? Task.FromResult(new CriticalLoadResult(new CriticalChunkResult(chunk, "", [], 0, TimeSpan.Zero), null, null))
                : RunCriticalAsync(request, CancellationToken.None);
            var revision = ChunkStoreData.FirstRevision;
            try
            {
                var data = worldId.Length == 0 ? ChunkStoreData.Empty(chunk) : await Services.Worlds.LoadChunkAsync(worldId, chunk, CancellationToken.None).ConfigureAwait(false);
                revision = data.Revision;
                Post(new ChunkLoadedCommand(chunk, load, data.Ops, data.Info, data.Entities, null));
            }
            catch (Exception exception) when (exception is not OutOfMemoryException)
            {
                Post(new ChunkLoadedCommand(chunk, load, [], new EditChunkInfo(0, 0, 0), [], exception.Message));
            }

            Post(new ChunkCriticalReadyCommand(chunk, load, revision, await critical.ConfigureAwait(false)));
        });
    }

    partial void ApplyChunkLoaded(ChunkLoadedCommand command, long nowMs)
    {
        if (!_slots.TryGetValue(command.Chunk, out var slot) || slot.Load != command.Load || slot.StoreLoaded)
        {
            return; // A load of a slot that was evicted (or replaced) since.
        }

        if (command.ErrorMessage is { } message)
        {
            var error = ServerErrors.ChunkLoadFailed(command.Chunk.ToString(), message);
            OpenWorldLog.ChunkLoadFailed(_logger, error.Code, Id, command.Chunk.ToString(), message);
            slot.FailureCode ??= error.Code;
            slot.FailureMessage = error.What;
        }
        else
        {
            ChunkEditLayers.Load(command.Chunk, command.Ops, command.Info);
            ApplyChunkEntities(command.Entities);
        }

        slot.StoreLoaded = true;
        FinishLoading(slot, nowMs);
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
                Fail(slot, error.Code, error.What);
            }
            else
            {
                SetSlotCritical(slot, command.Revision, result, data);
            }
        }
        else
        {
            Fail(slot, command.Result.ErrorCode ?? ToyArtErrorCodes.ChunkLoadFailed, command.Result.ErrorMessage ?? "");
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

    private static void Fail(ChunkSlot slot, string code, string message)
    {
        slot.CriticalFailed = true;
        if (slot.FailureCode is null)
        {
            slot.FailureCode = code;
            slot.FailureMessage = message;
        }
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

    /// <summary>Slots for every Chunk within <c>ActivationRadius</c> of a placed Player Character.</summary>
    private void KeepNearPlayersLoaded()
    {
        var radius = _settings.OpenWorld.ActivationRadius;
        foreach (var member in _members.Values)
        {
            if (!_entities.TryGetValue(member.NetId, out var character) || character.Transform is not { } transform)
            {
                continue;
            }

            for (var dx = -radius; dx <= radius; dx++)
            {
                for (var dz = -radius; dz <= radius; dz++)
                {
                    if (ChunkIndex.IdOf(transform.ChunkX + dx, transform.ChunkZ + dz) != ChunkIndex.None)
                    {
                        var chunk = new ChunkKey(transform.ChunkX + dx, transform.ChunkZ + dz);
                        if (OpenWorldSetting?.Bounds?.Contains(chunk) != false)
                        {
                            EnsureSlot(chunk, dx == 0 && dz == 0 ? CriticalPriority.Now : CriticalPriority.Ahead);
                        }
                    }
                }
            }
        }
    }

    /// <summary>Active: subscribed, within <c>ActivationRadius</c> of a Player Character, or holding an owned Entity; else Idle.</summary>
    private void UpdateSlotStates(long nowMs)
    {
        var used = new HashSet<ChunkKey>();
        foreach (var member in _members.Values)
        {
            used.UnionWith(member.Subscriptions);
        }

        var radius = _settings.OpenWorld.ActivationRadius;
        foreach (var entity in _entities.Values)
        {
            if (entity.Transform is not { } transform || (entity.OwnerPlayerId == 0 && !entity.IsPlayerCharacter))
            {
                continue;
            }

            var reach = entity.IsPlayerCharacter ? radius : 0;
            foreach (var slot in _slots.Values)
            {
                if (Math.Abs((long)slot.Chunk.X - transform.ChunkX) <= reach && Math.Abs((long)slot.Chunk.Z - transform.ChunkZ) <= reach)
                {
                    used.Add(slot.Chunk);
                }
            }
        }

        foreach (var slot in _slots.Values)
        {
            if (slot.State != OpenWorldChunkState.Loading)
            {
                SetState(slot, used.Contains(slot.Chunk) && !slot.Failed ? OpenWorldChunkState.Active : OpenWorldChunkState.Idle, nowMs);
            }
        }
    }

    private void SetState(ChunkSlot slot, OpenWorldChunkState state, long nowMs)
    {
        if (slot.State == state)
        {
            return;
        }

        _metrics.RecordOpenWorldChunks(StateTag(slot.State), -1);
        _metrics.RecordOpenWorldChunks(StateTag(state), 1);
        slot.State = state;
        _slotChanges++;
        if (state == OpenWorldChunkState.Idle)
        {
            slot.IdleSinceMs = nowMs;
        }
    }

    private static bool InChunk(ServerEntity entity, ChunkKey chunk) =>
        entity.Transform is { } transform && transform.ChunkX == chunk.X && transform.ChunkZ == chunk.Z;

    private static string StateTag(OpenWorldChunkState state) => state switch
    {
        OpenWorldChunkState.Loading => "loading",
        OpenWorldChunkState.Active => "active",
        _ => "idle",
    };
}
