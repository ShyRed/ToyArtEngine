using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Gameplay.Internal.WorldEdits;
using ToyArtEngine.Server.OpenWorld.Internal;
using ToyArtEngine.Server.Persistence;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// The per-Chunk Edit Layers of an Open World Room (M13 contract §11.5, §13.5, ADR 0089):
/// <see cref="ChunkEditLayers"/> for the Chunk slots (load, evict, resync, terrain sums), and
/// compaction every <c>OpenWorld:CompactEvery</c> new ops of a Chunk. A compaction folds the layer
/// and hands it to the writer after a flush of everything unsaved; only when the writer confirms
/// does the Room swap the folded layer in and move <c>compactedThrough</c>. A failed write (TAE8957)
/// keeps the unfolded layer and retries after the flush interval. Without persistence the fold
/// applies at once. Rooms on Levels never compact (M13 invariant 2). Room thread only.
/// </summary>
internal sealed partial class Room
{
    private readonly Dictionary<ChunkKey, PendingCompaction> _compactions = [];
    private readonly Dictionary<ChunkKey, long> _compactionRetryAtMs = [];
    private ChunkEditLayersView? _chunkEditLayers;

    /// <summary>The Edit Layers of single Chunks, for the Chunk slots of an Open World Room (§11.5).</summary>
    internal IChunkEditLayers ChunkEditLayers => _chunkEditLayers ??= new ChunkEditLayersView(this);

    /// <summary>How many compactions the Room swapped in (tests, metrics).</summary>
    internal int Compactions { get; private set; }

    partial void ApplyChunkCompacted(ChunkCompactedCommand command, long nowMs)
    {
        if (!_compactions.Remove(command.Chunk, out var pending) || pending.CompactedThrough != command.CompactedThrough || pending.WorldId != WorldId)
        {
            return; // Evicted, superseded, or for a Game World the Room left.
        }

        if (command.ErrorMessage is { } reason)
        {
            var error = ServerErrors.EditCompactionFailed(command.Chunk.ToString(), reason);
            WorldEditsLog.CompactionFailed(_logger, error.Code, Id, error.What);
            _metrics.RecordOpenWorldCompaction(false);
            _compactionRetryAtMs[command.Chunk] = nowMs + _settings.FlushIntervalMs;
            return;
        }

        SwapIn(command.Chunk, pending.Folded, pending.CompactedThrough);
    }

    private void CompactWhenDue(long nowMs)
    {
        if (OpenWorldChunks is null || WorldLoading)
        {
            return;
        }

        List<ChunkKey>? due = null;
        foreach (var chunk in EditLayerData.Chunks)
        {
            if (EditLayerData.NewSinceCompaction(chunk) >= _settings.WorldEdits.CompactEvery && !_compactions.ContainsKey(chunk)
                && (!_compactionRetryAtMs.TryGetValue(chunk, out var retryAt) || nowMs >= retryAt))
            {
                (due ??= []).Add(chunk);
            }
        }

        foreach (var chunk in due ?? [])
        {
            Compact(chunk);
        }
    }

    private void Compact(ChunkKey chunk)
    {
        _compactionRetryAtMs.Remove(chunk);
        var through = EditLayerData.LastSeq(chunk);
        var folded = EditLayerCompaction.Fold(EditLayerData.OpsOf(chunk));
        if (!PersistenceWritable)
        {
            SwapIn(chunk, folded, through);
            return;
        }

        FlushPersistence(); // Every unsaved op first: the writer commits in order, the fold replaces them.
        var pending = new PendingCompaction(WorldId, through, folded);
        var batch = new PersistenceBatch(PersistenceBatch.NextId(), WorldId, [], [], [], [], (_, succeeded) =>
            Post(new ChunkCompactedCommand(chunk, through, succeeded ? null : "the persistence writer could not commit it")))
        {
            Compactions = [new ChunkCompaction(chunk, folded, through, through)],
        };
        _compactions[chunk] = pending;
        if (Writer?.TryEnqueue(batch) != true)
        {
            _compactions.Remove(chunk);
            var error = ServerErrors.EditCompactionFailed(chunk.ToString(), "the persistence writer did not take it");
            WorldEditsLog.CompactionFailed(_logger, error.Code, Id, error.What);
            _metrics.RecordOpenWorldCompaction(false);
            _compactionRetryAtMs[chunk] = CurrentTimeMs + _settings.FlushIntervalMs;
        }
    }

    private void SwapIn(ChunkKey chunk, IReadOnlyList<EditOperation> folded, uint through)
    {
        var before = EditLayerData.OpsOf(chunk).Count(op => op.Seq <= through);
        EditLayerData.ApplyCompaction(chunk, folded, through);
        _terrainSums.Remove(chunk);
        Compactions++;
        _metrics.RecordOpenWorldCompaction(true);
        WorldEditsLog.Compacted(_logger, Id, chunk, through, before, folded.Count);
    }

    /// <summary>
    /// The <c>ChunkEdits</c> reply of §13.5 for a client that applied ops through
    /// <paramref name="knownEditSeq"/>: incremental when the seq is one this layer vouches for (its
    /// compaction point, its last seq or the seq of one of its ops), else a reset. A seq the layer
    /// skipped (reserved after a restart, <see cref="OpenWorld.Internal.ChunkStoreData.ReservedSeqGap"/>)
    /// belongs to an op a crash lost, so that client starts over.
    /// </summary>
    private ChunkEditsReply ResyncChunk(ChunkKey chunk, uint knownEditSeq)
    {
        var ops = EditLayerData.OpsOf(chunk);
        var last = EditLayerData.LastSeq(chunk);
        var through = EditLayerData.CompactedThrough(chunk);
        if (knownEditSeq >= through && knownEditSeq <= last && (knownEditSeq == through || knownEditSeq == last || HasOpWithSeq(ops, knownEditSeq)))
        {
            return new ChunkEditsReply(false, knownEditSeq, last, through, [.. ops.Where(op => op.Seq > knownEditSeq)]);
        }

        return new ChunkEditsReply(true, 0, last, through, [.. ops]);
    }

    private static bool HasOpWithSeq(IReadOnlyList<EditOperation> ops, uint seq)
    {
        var low = 0;
        var high = ops.Count - 1;
        while (low <= high)
        {
            var middle = low + ((high - low) / 2);
            var found = ops[middle].Seq;
            if (found == seq)
            {
                return true;
            }

            if (found < seq)
            {
                low = middle + 1;
            }
            else
            {
                high = middle - 1;
            }
        }

        return false;
    }

    /// <summary>A compaction the writer has not confirmed yet.</summary>
    /// <param name="WorldId">The Game World it belongs to.</param>
    /// <param name="CompactedThrough">The last folded seq.</param>
    /// <param name="Folded">The folded ops.</param>
    private sealed record PendingCompaction(string WorldId, uint CompactedThrough, IReadOnlyList<EditOperation> Folded);

    /// <summary>
    /// <see cref="IChunkEditLayers"/> over the Room (Room thread only). The Chunk slots call it from the
    /// Tick, outside a Rule Handler's scope, so it does not use <c>SyncContext.CheckOnRoomThread</c>
    /// (which only recognises those scopes).
    /// </summary>
    /// <param name="room">The Room.</param>
    private sealed class ChunkEditLayersView(Room room) : IChunkEditLayers
    {
        public void Load(ChunkKey chunk, IReadOnlyList<EditOperation> ops, EditChunkInfo info)
        {
            ArgumentNullException.ThrowIfNull(ops);
            ArgumentNullException.ThrowIfNull(info);
            room.EditLayerData.LoadChunk(chunk, ops, info.LastSeq, info.CompactedThrough);
            room._terrainSums.Remove(chunk);
            foreach (var op in room.EditLayerData.OpsOf(chunk))
            {
                room.ApplyEditOp(op);
            }
        }

        public void Evict(ChunkKey chunk)
        {
            room.EditLayerData.EvictChunk(chunk);
            room._terrainSums.Remove(chunk);
            room._compactions.Remove(chunk);
            room._compactionRetryAtMs.Remove(chunk);
        }

        public ChunkEditsReply Resync(ChunkKey chunk, uint knownEditSeq)
        {
            return room.ResyncChunk(chunk, knownEditSeq);
        }

        public TerrainEditSum? TerrainEdits(ChunkKey chunk)
        {
            return room.TerrainEditsOf(chunk);
        }

        public uint LastSeq(ChunkKey chunk)
        {
            return room.EditLayerData.LastSeq(chunk);
        }
    }
}
