using ToyArtEngine.Server.Generation.Critical;
using ToyArtEngine.Server.OpenWorld;
using ToyArtEngine.Server.OpenWorld.Internal;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// Chunk slots (M13 contract §11.2, SRV-35): a slot loads its stored state and then its Critical Data
/// off the Room thread (<c>Room.OpenWorldSlotLoads.cs</c>); it is Active while a member is subscribed,
/// a Player Character is within <c>ActivationRadius</c> or an owned Entity is in it, else Idle; an
/// Idle slot is evicted after <c>ChunkEvictAfter</c> (<c>Room.OpenWorldEviction.cs</c>). A failed
/// slot stays as a tombstone that answers <c>unavailable</c> until its retry time, which doubles with
/// each failure in a row.
/// </summary>
internal sealed partial class Room
{
    /// <summary>The first retry delay of a failed slot; it doubles per failure in a row.</summary>
    internal const long FirstSlotRetryMs = 1_000;

    /// <summary>The longest retry delay of a failed slot.</summary>
    internal const long MaxSlotRetryMs = 60_000;

    private readonly HashSet<ChunkKey> _usedChunks = [];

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
        PublishSlots();
    }

    /// <summary>
    /// The slot of <paramref name="chunk"/>, created and loading when there is none; a failed slot
    /// whose retry time passed loads again.
    /// </summary>
    private ChunkSlot EnsureSlot(ChunkKey chunk, CriticalPriority priority)
    {
        if (_slots.TryGetValue(chunk, out var slot))
        {
            if (slot.Failed && slot.State != OpenWorldChunkState.Loading && CurrentTimeMs >= slot.RetryAtMs)
            {
                slot.Priority = priority;
                RetrySlotLoad(slot);
            }

            return slot;
        }

        slot = new ChunkSlot(chunk, ++_nextSlotLoad) { Priority = priority };
        _slots[chunk] = slot;
        _slotsChanged = true;
        _metrics.RecordOpenWorldChunks("loading", 1);
        StartSlotLoad(slot);
        return slot;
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

    /// <summary>
    /// Active: subscribed, within <c>ActivationRadius</c> of a Player Character, or holding an owned
    /// Entity; else Idle. Each Entity marks the keys around its own Chunk, so the cost grows with
    /// Entities plus slots, not their product.
    /// </summary>
    private void UpdateSlotStates(long nowMs)
    {
        var used = _usedChunks;
        used.Clear();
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
            for (var dx = -reach; dx <= reach; dx++)
            {
                for (var dz = -reach; dz <= reach; dz++)
                {
                    if (ChunkIndex.IdOf(transform.ChunkX + dx, transform.ChunkZ + dz) != ChunkIndex.None)
                    {
                        used.Add(new ChunkKey(transform.ChunkX + dx, transform.ChunkZ + dz));
                    }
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
        _slotsChanged = true;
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
