using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Persistence;

/// <summary>
/// The per-Chunk side of the Edit Layers (M13 contract §11.5, §13.5): each Chunk's last sequence
/// number (which a compaction may have folded away), the last folded sequence number, the new ops
/// since the last compaction, loading and evicting single Chunks (Open World Chunk slots), and
/// swapping in a folded layer.
/// </summary>
internal sealed partial class EditLayerState
{
    private static readonly IReadOnlyList<EditOperation> NoOps = [];

    private readonly Dictionary<ChunkKey, uint> _lastSeqs = [];
    private readonly Dictionary<ChunkKey, uint> _compactedThrough = [];
    private readonly Dictionary<ChunkKey, int> _newSinceCompaction = [];
    private readonly Dictionary<ChunkKey, HashSet<string>> _placedByChunk = [];

    /// <summary>Every Chunk that holds ops, in x, then z order.</summary>
    public IEnumerable<ChunkKey> Chunks => _chunks.Keys;

    /// <summary>The ops of one Chunk in seq order.</summary>
    /// <param name="chunk">The Chunk.</param>
    /// <returns>The ops (empty when it has none).</returns>
    public IReadOnlyList<EditOperation> OpsOf(ChunkKey chunk) => _chunks.TryGetValue(chunk, out var ops) ? ops : NoOps;

    /// <summary>The Chunk's last sequence number (0 = none); a folded op keeps counting.</summary>
    /// <param name="chunk">The Chunk.</param>
    /// <returns>The last seq.</returns>
    public uint LastSeq(ChunkKey chunk) => _lastSeqs.GetValueOrDefault(chunk);

    /// <summary>The Chunk's last folded sequence number (0 = never compacted).</summary>
    /// <param name="chunk">The Chunk.</param>
    /// <returns>The seq.</returns>
    public uint CompactedThrough(ChunkKey chunk) => _compactedThrough.GetValueOrDefault(chunk);

    /// <summary>New ops in the Chunk since its last compaction (or since it was loaded, counting the loaded unfolded ones).</summary>
    /// <param name="chunk">The Chunk.</param>
    /// <returns>The count.</returns>
    public int NewSinceCompaction(ChunkKey chunk) => _newSinceCompaction.GetValueOrDefault(chunk);

    /// <summary>Throws TAE8940 unless <paramref name="count"/> more ops fit into the Chunk.</summary>
    /// <param name="chunk">The Chunk.</param>
    /// <param name="count">The ops to add.</param>
    /// <exception cref="ToyArtException">TAE8940.</exception>
    public void RequireRoom(ChunkKey chunk, int count)
    {
        if (OpsOf(chunk).Count + count > maxOpsPerChunk)
        {
            throw ServerErrors.EditLayerLimit(chunk.ToString(), maxOpsPerChunk);
        }
    }

    /// <summary>Appends a terrain or Kit Piece op (Stable ID "") with the Chunk's next seq; unsaved until taken.</summary>
    /// <param name="chunk">The Chunk.</param>
    /// <param name="terrain">The terrain delta (kind <c>terrain</c>), or null.</param>
    /// <param name="kitPiece">The Kit Piece cell (kind <c>kitPiece</c>), or null.</param>
    /// <param name="components">Reserved entries stored with the op (<see cref="EditOpPayloads.ChargedEntry"/>), or null.</param>
    /// <returns>The op.</returns>
    /// <exception cref="ToyArtException">TAE8940 when the Chunk is full.</exception>
    public EditOperation AppendWorldEdit(ChunkKey chunk, TerrainEditDelta? terrain, KitPieceEdit? kitPiece, IReadOnlyDictionary<string, byte[]>? components = null)
    {
        RequireRoom(chunk, 1);
        var kind = terrain is not null ? EditOpKind.Terrain : EditOpKind.KitPiece;
        var op = new EditOperation(chunk, LastSeq(chunk) + 1, kind, "", "", null, null, components ?? new Dictionary<string, byte[]>())
        {
            Terrain = terrain,
            KitPiece = kitPiece,
        };
        Add(op);
        _unsaved.Add(op);
        CountNewOp(chunk);
        return op;
    }

    /// <summary>Takes one Chunk's stored layer (an Open World slot load): it replaces what the state held for the Chunk; the ops count as saved.</summary>
    /// <param name="chunk">The Chunk.</param>
    /// <param name="ops">Its ops in seq order.</param>
    /// <param name="lastSeq">Its stored last seq (at least its last op's).</param>
    /// <param name="compactedThrough">Its stored last folded seq.</param>
    public void LoadChunk(ChunkKey chunk, IReadOnlyList<EditOperation> ops, uint lastSeq, uint compactedThrough)
    {
        ArgumentNullException.ThrowIfNull(ops);
        EvictChunk(chunk);
        foreach (var op in ops.Where(op => op.Chunk == chunk))
        {
            Add(op);
        }

        _lastSeqs[chunk] = Math.Max(lastSeq, LastSeq(chunk));
        _compactedThrough[chunk] = compactedThrough;
        _newSinceCompaction[chunk] = OpsOf(chunk).Count(op => op.Seq > compactedThrough);
    }

    /// <summary>
    /// Forgets one Chunk's ops (its slot was evicted after its records were written); unsaved ops stay
    /// queued. Its last seq and the home Chunks of its Stable IDs are kept: a later op of the Chunk or
    /// of one of its Entities never reuses a seq or lands in another Chunk, even before the Chunk loads
    /// again (M13 §11.2).
    /// </summary>
    /// <param name="chunk">The Chunk.</param>
    public void EvictChunk(ChunkKey chunk)
    {
        _chunks.Remove(chunk);
        _compactedThrough.Remove(chunk);
        _newSinceCompaction.Remove(chunk);
        _all = null;
        if (_placedByChunk.Remove(chunk, out var placed))
        {
            foreach (var id in placed)
            {
                _placed.Remove(id);
            }
        }
    }

    /// <summary>True when an op of <paramref name="chunk"/> waits for the writer.</summary>
    /// <param name="chunk">The Chunk.</param>
    /// <returns>Whether the Chunk has unsaved ops.</returns>
    public bool HasUnsaved(ChunkKey chunk)
    {
        foreach (var op in _unsaved)
        {
            if (op.Chunk == chunk)
            {
                return true;
            }
        }

        return false;
    }

    /// <summary>True when the state remembers a last seq of <paramref name="chunk"/> (it held ops of it since it was created).</summary>
    /// <param name="chunk">The Chunk.</param>
    /// <returns>Whether the last seq is known.</returns>
    public bool KnowsLastSeq(ChunkKey chunk) => _lastSeqs.ContainsKey(chunk);

    /// <summary>
    /// Swaps a folded layer in (M13 §13.5): the Chunk's ops up to <paramref name="compactedThrough"/>
    /// become <paramref name="folded"/>, later ops stay; unsaved ops the fold covers leave the queue
    /// (the folded rows hold them). Placed Stable IDs are rebuilt from the new layer.
    /// </summary>
    /// <param name="chunk">The Chunk.</param>
    /// <param name="folded">The folded ops (every seq at most <paramref name="compactedThrough"/>).</param>
    /// <param name="compactedThrough">The last folded seq.</param>
    public void ApplyCompaction(ChunkKey chunk, IReadOnlyList<EditOperation> folded, uint compactedThrough)
    {
        ArgumentNullException.ThrowIfNull(folded);
        var later = OpsOf(chunk).Where(op => op.Seq > compactedThrough).ToList();
        var lastSeq = LastSeq(chunk);
        EvictChunk(chunk); // Homes stay: every later op of a folded Entity still files under its first Chunk.
        foreach (var op in folded.Concat(later))
        {
            Add(op);
        }

        _lastSeqs[chunk] = Math.Max(lastSeq, LastSeq(chunk));
        _compactedThrough[chunk] = compactedThrough;
        _newSinceCompaction[chunk] = later.Count;
        _unsaved.RemoveAll(op => op.Chunk == chunk && op.Seq <= compactedThrough);
    }

    private void NoteSeq(EditOperation op)
    {
        if (op.Seq > LastSeq(op.Chunk))
        {
            _lastSeqs[op.Chunk] = op.Seq;
        }
    }

    private void NotePlaced(string stableId, ChunkKey chunk)
    {
        if (_placed.TryGetValue(stableId, out var previous) && _placedByChunk.TryGetValue(previous, out var old))
        {
            old.Remove(stableId);
        }

        _placed[stableId] = chunk;
        if (!_placedByChunk.TryGetValue(chunk, out var ids))
        {
            ids = new HashSet<string>(StringComparer.Ordinal);
            _placedByChunk[chunk] = ids;
        }

        ids.Add(stableId);
    }

    private void NoteRemoved(string stableId)
    {
        if (_placed.Remove(stableId, out var chunk) && _placedByChunk.TryGetValue(chunk, out var ids))
        {
            ids.Remove(stableId);
        }
    }

    private void CountNewOp(ChunkKey chunk) => _newSinceCompaction[chunk] = NewSinceCompaction(chunk) + 1;
}
