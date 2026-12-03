using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.OpenWorld.Internal;

/// <summary>
/// The per-Chunk Edit Layers of an Open World Room (M13 §11.5). Stream B implements it; stream A's
/// Chunk slots call it on the Room thread.
/// </summary>
internal interface IChunkEditLayers
{
    /// <summary>Takes a Chunk's stored ops when its slot finished loading.</summary>
    /// <param name="chunk">The Chunk.</param>
    /// <param name="ops">Its ops in seq order.</param>
    /// <param name="info">Its <c>edit_chunks</c> row.</param>
    void Load(ChunkKey chunk, IReadOnlyList<EditOperation> ops, EditChunkInfo info);

    /// <summary>Forgets a Chunk's layer after its records were handed to the writer.</summary>
    /// <param name="chunk">The Chunk.</param>
    void Evict(ChunkKey chunk);

    /// <summary>The <c>ChunkEdits</c> reply for a client that applied ops up to <paramref name="knownEditSeq"/> (§13.5).</summary>
    /// <param name="chunk">The Chunk.</param>
    /// <param name="knownEditSeq">The client's last applied seq (0 = none).</param>
    /// <returns>The incremental ops or a reset with the whole (compacted) layer.</returns>
    ChunkEditsReply Resync(ChunkKey chunk, uint knownEditSeq);

    /// <summary>The summed terrain deltas and paint of a Chunk, or null without terrain ops.</summary>
    /// <param name="chunk">The Chunk.</param>
    /// <returns>The sum, or null.</returns>
    TerrainEditSum? TerrainEdits(ChunkKey chunk);

    /// <summary>The Chunk's last sequence number (0 = no ops).</summary>
    /// <param name="chunk">The Chunk.</param>
    /// <returns>The last seq.</returns>
    uint LastSeq(ChunkKey chunk);
}

/// <summary>A Chunk's <c>edit_chunks</c> row as a slot loads it.</summary>
/// <param name="LastSeq">The last sequence number.</param>
/// <param name="CompactedThrough">The last folded sequence number.</param>
/// <param name="OpCount">Ops stored.</param>
internal sealed record EditChunkInfo(uint LastSeq, uint CompactedThrough, int OpCount);

/// <summary>A <c>ChunkEdits</c> reply before it is split into messages of at most 4096 ops.</summary>
/// <param name="Reset">Clear the client's layer first.</param>
/// <param name="FromSeq">The client's known seq echoed (0 on reset).</param>
/// <param name="LastSeq">The Chunk's last seq.</param>
/// <param name="CompactedThrough">The last folded seq.</param>
/// <param name="Ops">The ops, in seq order.</param>
internal sealed record ChunkEditsReply(bool Reset, uint FromSeq, uint LastSeq, uint CompactedThrough, IReadOnlyList<EditOperation> Ops);

/// <summary>A Chunk's summed terrain edits.</summary>
/// <param name="Samples">Samples per side (65).</param>
/// <param name="HeightDeltasMm">Summed delta per sample in mm (samples², row-major).</param>
/// <param name="Paint">The painted material name per sample index.</param>
internal sealed record TerrainEditSum(int Samples, int[] HeightDeltasMm, IReadOnlyDictionary<int, string> Paint);

/// <summary>
/// The Chunk slots of an Open World Room (M13 §11.5). Stream A implements it; stream B's brush and
/// Kit Piece checks read it. Room thread only.
/// </summary>
internal interface IOpenWorldChunks
{
    /// <summary>True when the Chunk's slot is Active.</summary>
    /// <param name="chunk">The Chunk.</param>
    /// <returns>Whether it is Active.</returns>
    bool IsActive(ChunkKey chunk);

    /// <summary>Generated heights of an Active Chunk in mm (samples², row-major), before edits.</summary>
    /// <param name="chunk">The Chunk.</param>
    /// <param name="samples">Samples per side.</param>
    /// <param name="heightsMm">The heights.</param>
    /// <param name="materialNames">The Chunk's material names (TerrainData.materialNames).</param>
    /// <returns>False when the Chunk is not loaded with Critical Data.</returns>
    bool TryGetGeneratedHeights(ChunkKey chunk, out int samples, out int[] heightsMm, out IReadOnlyList<string> materialNames);

    /// <summary>Pushes a Chunk's new ops to its subscribers in this Tick.</summary>
    /// <param name="chunk">The Chunk.</param>
    /// <param name="ops">The new ops, in seq order.</param>
    void Broadcast(ChunkKey chunk, IReadOnlyList<EditOperation> ops);
}
