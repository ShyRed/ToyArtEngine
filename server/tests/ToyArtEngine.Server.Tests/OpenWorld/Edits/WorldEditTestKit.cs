using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Gameplay.Internal.WorldEdits;
using ToyArtEngine.Server.OpenWorld.Internal;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Tests.OpenWorld.Edits;

/// <summary>
/// A stand-in for stream A's Chunk slots (<see cref="IOpenWorldChunks"/>): Chunks made Active with
/// generated heights from a function of the global sample, so neighbours agree on shared border
/// samples, and every broadcast recorded.
/// </summary>
internal sealed class FakeOpenWorldChunks : IOpenWorldChunks
{
    /// <summary>Samples per side.</summary>
    public const int Samples = 65;

    private readonly Dictionary<ChunkKey, int[]> _heights = [];

    /// <summary>The generated material names of every Chunk.</summary>
    public List<string> MaterialNames { get; } = ["grass", "soil", "sand", "rock"];

    /// <summary>Every broadcast, in order.</summary>
    public List<(ChunkKey Chunk, IReadOnlyList<EditOperation> Ops)> Broadcasts { get; } = [];

    /// <summary>Makes <paramref name="chunk"/> Active; heights in mm from <paramref name="height"/>(global x, global z) (default 0).</summary>
    public FakeOpenWorldChunks Activate(ChunkKey chunk, Func<long, long, int>? height = null)
    {
        var heights = new int[Samples * Samples];
        for (var z = 0; z < Samples; z++)
        {
            for (var x = 0; x < Samples; x++)
            {
                heights[(z * Samples) + x] = height?.Invoke(((long)chunk.X * (Samples - 1)) + x, ((long)chunk.Z * (Samples - 1)) + z) ?? 0;
            }
        }

        _heights[chunk] = heights;
        return this;
    }

    /// <summary>Activates every Chunk of a square around (0, 0).</summary>
    public FakeOpenWorldChunks ActivateAround(int radius, Func<long, long, int>? height = null)
    {
        for (var x = -radius; x <= radius; x++)
        {
            for (var z = -radius; z <= radius; z++)
            {
                Activate(new ChunkKey(x, z), height);
            }
        }

        return this;
    }

    /// <summary>Makes a Chunk Idle (no longer editable).</summary>
    public void Deactivate(ChunkKey chunk) => _heights.Remove(chunk);

    /// <inheritdoc/>
    public bool IsActive(ChunkKey chunk) => _heights.ContainsKey(chunk);

    /// <inheritdoc/>
    public bool TryGetGeneratedHeights(ChunkKey chunk, out int samples, out int[] heightsMm, out IReadOnlyList<string> materialNames)
    {
        materialNames = MaterialNames;
        samples = Samples;
        return _heights.TryGetValue(chunk, out heightsMm!);
    }

    /// <inheritdoc/>
    public void Broadcast(ChunkKey chunk, IReadOnlyList<EditOperation> ops) => Broadcasts.Add((chunk, [.. ops]));
}

/// <summary>Builders for brush tests.</summary>
internal static class BrushKit
{
    /// <summary>The index of local sample (x, z).</summary>
    public static int Index(int x, int z) => (z * FakeOpenWorldChunks.Samples) + x;

    /// <summary>A stroke centred on World (x, z) metres.</summary>
    public static BrushStroke Stroke(TerrainBrushMode mode, double x, double z, double radius, int strength, int targetMm = 0, string material = "") =>
        new(mode, (long)Math.Round(x * 1000), (long)Math.Round(z * 1000), (int)Math.Round(radius * 1000), strength, targetMm, material);

    /// <summary>Runs a stroke against <paramref name="chunks"/> with no earlier edits.</summary>
    public static IReadOnlyList<(ChunkKey Chunk, TerrainEditDelta Delta)> Run(FakeOpenWorldChunks chunks, BrushStroke stroke, int maxRadiusMm = 32_000) =>
        TerrainBrushMath.Run(stroke, maxRadiusMm, chunk =>
            chunks.TryGetGeneratedHeights(chunk, out var samples, out var heights, out var names) ? new BrushChunk(samples, heights, null, names) : null);

    /// <summary>The delta of one sample in a Chunk's part (0 when absent).</summary>
    public static int DeltaAt(TerrainEditDelta delta, int index)
    {
        var position = Array.IndexOf(delta.HeightIndices, index);
        return position < 0 ? 0 : delta.HeightDeltasMm[position];
    }
}
