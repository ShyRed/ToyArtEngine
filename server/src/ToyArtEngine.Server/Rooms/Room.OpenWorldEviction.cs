using ToyArtEngine.Server.OpenWorld;
using ToyArtEngine.Server.OpenWorld.Internal;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// Evicting Chunk slots (M13 contract §11.2, invariant 6): an Idle slot is due after
/// <c>ChunkEvictAfter</c>. A due slot stays resident until every record of its Chunk is written: a
/// clean one waits only for the batches already in flight, a dirty one (changed Entities, unsaved
/// ops) for the next periodic flush, so evictions never force a flush of their own. Once every batch
/// it waits for committed, its Entities leave memory (non-persistent ones are gone) and its Edit
/// Layer and Critical Data are dropped. A failed write cancels the eviction (the records are dirty
/// again and the Entities still in memory); it is tried again with the next flush. A slot used again
/// meanwhile is simply kept. Loads never wait for evictions: a resident slot is never read from
/// storage again.
/// </summary>
internal sealed partial class Room
{
    private uint _evictionIndexTick = uint.MaxValue;

    private void EvictIdleSlots(long nowMs)
    {
        var after = _settings.OpenWorld.ChunkEvictAfterMs;
        List<ChunkSlot>? evict = null;
        foreach (var slot in _slots.Values)
        {
            if (slot.State != OpenWorldChunkState.Idle || nowMs - slot.IdleSinceMs < after)
            {
                CancelEviction(slot); // Used again (or Loading after a retry): it stays.
                continue;
            }

            if (slot.Eviction == SlotEviction.None)
            {
                if (!PersistenceWritable)
                {
                    (evict ??= []).Add(slot); // Nothing is written (no Game World, or it is read-only).
                    continue;
                }

                slot.Eviction = HasUnwrittenRecords(slot) ? SlotEviction.AwaitingFlush : SlotEviction.AwaitingCommit;
                if (slot.Eviction == SlotEviction.AwaitingCommit)
                {
                    slot.EvictionBatches.UnionWith(_inFlight.Keys); // Earlier batches may hold its records.
                }
            }

            if (slot.Eviction == SlotEviction.AwaitingCommit && ReadyToEvict(slot))
            {
                (evict ??= []).Add(slot);
            }
        }

        if (evict is null)
        {
            return;
        }

        SyncChunkIndexOnce();
        foreach (var slot in evict)
        {
            OpenWorldLog.ChunkEvicted(_logger, Id, slot.Chunk.X, slot.Chunk.Z, nowMs - slot.IdleSinceMs);
            _metrics.RecordOpenWorldEviction();
            RemoveSlot(slot);
        }
    }

    /// <summary>True once every batch the eviction waits for committed and nothing of the Chunk changed since; false (and back to waiting) otherwise.</summary>
    private bool ReadyToEvict(ChunkSlot slot)
    {
        slot.EvictionBatches.RemoveWhere(batch => !_inFlight.ContainsKey(batch));
        if (slot.EvictionWriteFailed)
        {
            slot.EvictionWriteFailed = false;
            slot.EvictionBatches.Clear();
            slot.Eviction = SlotEviction.AwaitingFlush; // The failed records are dirty again: the next flush retries them.
            return false;
        }

        if (slot.EvictionBatches.Count > 0)
        {
            return false;
        }

        if (HasUnwrittenRecords(slot))
        {
            slot.Eviction = SlotEviction.AwaitingFlush; // Changed while its batches were written.
            return false;
        }

        return true;
    }

    /// <summary>After every flush: the slots waiting for one now wait for the batches in flight (the new one included).</summary>
    private void NoteEvictionFlush()
    {
        foreach (var slot in _slots.Values)
        {
            if (slot.Eviction == SlotEviction.AwaitingFlush)
            {
                slot.Eviction = SlotEviction.AwaitingCommit;
                slot.EvictionBatches.UnionWith(_inFlight.Keys);
            }
        }
    }

    /// <summary>A failed batch cancels every eviction waiting for it (M13 §11.2: the slot stays until its records are written).</summary>
    private void NoteEvictionBatchFailed(long batchId)
    {
        foreach (var slot in _slots.Values)
        {
            if (slot.Eviction == SlotEviction.AwaitingCommit && slot.EvictionBatches.Contains(batchId))
            {
                slot.EvictionWriteFailed = true;
            }
        }
    }

    private static void CancelEviction(ChunkSlot slot)
    {
        if (slot.Eviction == SlotEviction.None)
        {
            return;
        }

        slot.Eviction = SlotEviction.None;
        slot.EvictionBatches.Clear();
        slot.EvictionWriteFailed = false;
    }

    /// <summary>True while the Chunk has an unsaved op, an unconfirmed compaction or a changed persistent Entity that eviction would drop.</summary>
    private bool HasUnwrittenRecords(ChunkSlot slot)
    {
        if (!slot.StoreLoaded || slot.StoreFailed)
        {
            return false; // Nothing of the Chunk was loaded.
        }

        if (EditLayerData.HasUnsaved(slot.Chunk) || _compactions.ContainsKey(slot.Chunk))
        {
            return true;
        }

        var chunkId = ChunkIndex.IdOf(slot.Chunk.X, slot.Chunk.Z);
        if (chunkId == ChunkIndex.None)
        {
            return false;
        }

        SyncChunkIndexOnce();
        foreach (var netId in _chunkIndex.In(chunkId))
        {
            if (_entities.TryGetValue(netId, out var entity) && Evictable(entity, slot.Chunk) && entity.Persist && entity.StableId.Length > 0
                && (!_queuedEntityTicks.TryGetValue(entity.StableId, out var queued) || LastChangeTick(entity) > queued))
            {
                return true;
            }
        }

        return false;
    }

    /// <summary>Drops a slot: its Entities leave memory (non-persistent ones are gone), its Edit Layer and Critical Data go.</summary>
    private void RemoveSlot(ChunkSlot slot)
    {
        var chunk = slot.Chunk;
        var chunkId = ChunkIndex.IdOf(chunk.X, chunk.Z);
        uint[] inChunk = chunkId == ChunkIndex.None ? [] : [.. _chunkIndex.In(chunkId)];
        foreach (var netId in inChunk)
        {
            if (!_entities.TryGetValue(netId, out var entity) || !Evictable(entity, chunk))
            {
                continue;
            }

            if (entity.StableId.Length == 0 || !DespawnNetworked(entity.StableId))
            {
                _entities.Remove(entity.NetId);
            }

            _queuedEntityTicks.Remove(entity.StableId);
        }

        if (slot.StoreLoaded && !slot.StoreFailed)
        {
            ChunkEditLayers.Evict(chunk);
        }

        foreach (var member in _members.Values)
        {
            member.Subscriptions.Remove(chunk);
        }

        _metrics.RecordOpenWorldChunks(StateTag(slot.State), -1);
        _slots.Remove(chunk);
        _slotsChanged = true;
    }

    /// <summary>Brings the Chunk index up to date at most once per Tick (eviction checks and removals read it).</summary>
    private void SyncChunkIndexOnce()
    {
        if (_evictionIndexTick != ServerTick)
        {
            SyncChunkIndex();
            _evictionIndexTick = ServerTick;
        }
    }

    /// <summary>An unowned Entity other than a Player Character standing in <paramref name="chunk"/>: it leaves memory with the slot.</summary>
    private static bool Evictable(ServerEntity entity, ChunkKey chunk) =>
        InChunk(entity, chunk) && !entity.IsPlayerCharacter && entity.OwnerPlayerId == 0;
}
