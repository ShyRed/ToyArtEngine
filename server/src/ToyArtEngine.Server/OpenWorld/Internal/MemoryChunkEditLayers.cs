using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.OpenWorld.Internal;

/// <summary>
/// The per-Chunk Edit Layers a Room uses until stream B's implementation is wired (M13 §11.5): it
/// keeps each loaded Chunk's ops as loaded, answers resyncs per §13.5 and sums terrain deltas. It
/// never compacts and never writes; new ops reach it through <see cref="Append"/> only.
/// </summary>
internal sealed class MemoryChunkEditLayers : IChunkEditLayers
{
    private readonly Dictionary<ChunkKey, (List<EditOperation> Ops, uint LastSeq, uint CompactedThrough)> _chunks = [];

    /// <summary>The Chunks with a loaded layer.</summary>
    public IReadOnlyCollection<ChunkKey> Loaded => _chunks.Keys;

    /// <inheritdoc/>
    public void Load(ChunkKey chunk, IReadOnlyList<EditOperation> ops, EditChunkInfo info)
    {
        ArgumentNullException.ThrowIfNull(ops);
        ArgumentNullException.ThrowIfNull(info);
        var list = ops.OrderBy(op => op.Seq).ToList();
        _chunks[chunk] = (list, Math.Max(info.LastSeq, list.Count == 0 ? 0 : list[^1].Seq), info.CompactedThrough);
    }

    /// <inheritdoc/>
    public void Evict(ChunkKey chunk) => _chunks.Remove(chunk);

    /// <summary>Appends a new op to a loaded Chunk (tests and server code before stream B's edits).</summary>
    /// <param name="op">The op; its seq must follow the Chunk's last seq.</param>
    public void Append(EditOperation op)
    {
        ArgumentNullException.ThrowIfNull(op);
        var (ops, _, compacted) = _chunks.TryGetValue(op.Chunk, out var layer) ? layer : ([], 0u, 0u);
        ops.Add(op);
        _chunks[op.Chunk] = (ops, op.Seq, compacted);
    }

    /// <inheritdoc/>
    public ChunkEditsReply Resync(ChunkKey chunk, uint knownEditSeq)
    {
        if (!_chunks.TryGetValue(chunk, out var layer))
        {
            return new ChunkEditsReply(knownEditSeq != 0, 0, 0, 0, []);
        }

        if (knownEditSeq >= layer.CompactedThrough && knownEditSeq <= layer.LastSeq)
        {
            return new ChunkEditsReply(false, knownEditSeq, layer.LastSeq, layer.CompactedThrough, [.. layer.Ops.Where(op => op.Seq > knownEditSeq)]);
        }

        return new ChunkEditsReply(true, 0, layer.LastSeq, layer.CompactedThrough, [.. layer.Ops]);
    }

    /// <inheritdoc/>
    public TerrainEditSum? TerrainEdits(ChunkKey chunk)
    {
        if (!_chunks.TryGetValue(chunk, out var layer))
        {
            return null;
        }

        TerrainEditSum? sum = null;
        foreach (var op in layer.Ops)
        {
            if (op.Terrain is not { } delta || delta.Samples < 2)
            {
                continue;
            }

            sum ??= new TerrainEditSum(delta.Samples, new int[delta.Samples * delta.Samples], new Dictionary<int, string>());
            if (sum.Samples != delta.Samples)
            {
                continue;
            }

            for (var i = 0; i < Math.Min(delta.HeightIndices.Length, delta.HeightDeltasMm.Length); i++)
            {
                if (delta.HeightIndices[i] >= 0 && delta.HeightIndices[i] < sum.HeightDeltasMm.Length)
                {
                    sum.HeightDeltasMm[delta.HeightIndices[i]] += delta.HeightDeltasMm[i];
                }
            }

            foreach (var index in delta.MaterialIndices)
            {
                ((Dictionary<int, string>)sum.Paint)[index] = delta.Material;
            }
        }

        return sum;
    }

    /// <inheritdoc/>
    public uint LastSeq(ChunkKey chunk) => _chunks.TryGetValue(chunk, out var layer) ? layer.LastSeq : 0;
}
