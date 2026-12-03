using ToyArtEngine.Server.OpenWorld;
using ToyArtEngine.Server.OpenWorld.Internal;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// Evicting Chunk slots (M13 contract §11.2, invariant 6): an Idle slot is evicted after
/// <c>ChunkEvictAfter</c>: every dirty record goes to the writer first, then its Entities leave memory
/// (non-persistent ones are gone), its Edit Layer and Critical Data are dropped. A slot evicted while
/// its records are being written loads again only after the writer stored them, so a reactivated
/// Chunk reads what it was.
/// </summary>
internal sealed partial class Room
{
    private readonly HashSet<long> _evictionWrites = [];

    private void EvictIdleSlots(long nowMs)
    {
        var after = _settings.OpenWorld.ChunkEvictAfterMs;
        List<ChunkSlot>? due = null;
        foreach (var slot in _slots.Values)
        {
            if (slot.State == OpenWorldChunkState.Idle && nowMs - slot.IdleSinceMs >= after)
            {
                (due ??= []).Add(slot);
            }
        }

        if (due is null)
        {
            return;
        }

        FlushBeforeEviction();
        foreach (var slot in due)
        {
            OpenWorldLog.ChunkEvicted(_logger, Id, slot.Chunk.X, slot.Chunk.Z, nowMs - slot.IdleSinceMs);
            _metrics.RecordOpenWorldEviction();
            RemoveSlot(slot);
        }
    }

    /// <summary>Hands every dirty record to the writer and remembers the batches: a slot loads again only once they are written.</summary>
    private void FlushBeforeEviction()
    {
        if (!PersistenceWritable)
        {
            return;
        }

        FlushPersistence();
        _evictionWrites.UnionWith(_inFlight.Keys);
    }

    /// <summary>Drops a slot: its Entities leave memory (non-persistent ones are gone), its Edit Layer and Critical Data go.</summary>
    private void RemoveSlot(ChunkSlot slot)
    {
        var chunk = slot.Chunk;
        foreach (var entity in _entities.Values.Where(entity => InChunk(entity, chunk) && !entity.IsPlayerCharacter && entity.OwnerPlayerId == 0).ToList())
        {
            if (entity.StableId.Length == 0 || !DespawnNetworked(entity.StableId))
            {
                _entities.Remove(entity.NetId);
            }

            _queuedEntityTicks.Remove(entity.StableId);
        }

        if (slot.StoreLoaded && !slot.Failed)
        {
            ChunkEditLayers.Evict(chunk);
        }

        foreach (var member in _members.Values)
        {
            member.Subscriptions.Remove(chunk);
        }

        _metrics.RecordOpenWorldChunks(StateTag(slot.State), -1);
        _slots.Remove(chunk);
    }

    private bool EvictionWritesPending()
    {
        _evictionWrites.RemoveWhere(batch => !_inFlight.ContainsKey(batch));
        return _evictionWrites.Count > 0;
    }

    private void StartPendingLoads()
    {
        if (EvictionWritesPending())
        {
            return;
        }

        foreach (var slot in _slots.Values)
        {
            if (slot.StartPending)
            {
                StartSlotLoad(slot);
            }
        }
    }
}
