using ToyArtEngine.Protocol;
using ToyArtEngine.Server.OpenWorld.Internal;

namespace ToyArtEngine.Server.Gameplay.Internal.WorldEdits;

/// <summary>
/// Sums a Chunk's <c>terrain</c> ops (M13 §11.5, §13.3): height deltas add per sample, the last
/// paint of a sample wins. Ops whose sample count differs from the first terrain op are skipped
/// (a Chunk's samples never change; such an op is corrupt).
/// </summary>
internal static class TerrainEditSums
{
    /// <summary>The sum of the <c>terrain</c> ops in <paramref name="ops"/>, or null when there are none.</summary>
    /// <param name="ops">One Chunk's ops in seq order.</param>
    /// <returns>The sum.</returns>
    public static TerrainEditSum? Sum(IEnumerable<EditOperation> ops)
    {
        ArgumentNullException.ThrowIfNull(ops);
        int[]? deltas = null;
        Dictionary<int, string>? paint = null;
        var samples = 0;
        foreach (var op in ops)
        {
            if (op.Kind != EditOpKind.Terrain || op.Terrain is not { } terrain || terrain.Samples < 2)
            {
                continue;
            }

            if (deltas is null)
            {
                samples = terrain.Samples;
                deltas = new int[samples * samples];
                paint = [];
            }
            else if (terrain.Samples != samples)
            {
                continue;
            }

            Add(deltas, paint!, terrain);
        }

        return deltas is null ? null : new TerrainEditSum(samples, deltas, paint!);
    }

    /// <summary>
    /// <paramref name="sum"/> plus one more op, as a new sum (the old one may still be read): O(samples²)
    /// instead of summing every op of the Chunk again.
    /// </summary>
    /// <param name="sum">The sum so far, or null when the Chunk had no terrain ops.</param>
    /// <param name="op">The op that was appended.</param>
    /// <returns>The new sum; <paramref name="sum"/> itself for a non-terrain or mismatched op.</returns>
    public static TerrainEditSum? Append(TerrainEditSum? sum, EditOperation op)
    {
        ArgumentNullException.ThrowIfNull(op);
        if (op.Kind != EditOpKind.Terrain || op.Terrain is not { } terrain || terrain.Samples < 2)
        {
            return sum;
        }

        if (sum is null)
        {
            return Sum([op]);
        }

        if (terrain.Samples != sum.Samples)
        {
            return sum;
        }

        var deltas = (int[])sum.HeightDeltasMm.Clone();
        var paint = new Dictionary<int, string>(sum.Paint);
        Add(deltas, paint, terrain);
        return new TerrainEditSum(sum.Samples, deltas, paint);
    }

    /// <summary>Adds one delta to a running sum.</summary>
    /// <param name="deltas">Summed heights by sample index.</param>
    /// <param name="paint">Painted material by sample index.</param>
    /// <param name="terrain">The delta.</param>
    public static void Add(int[] deltas, Dictionary<int, string> paint, TerrainEditDelta terrain)
    {
        ArgumentNullException.ThrowIfNull(deltas);
        ArgumentNullException.ThrowIfNull(paint);
        ArgumentNullException.ThrowIfNull(terrain);
        var count = Math.Min(terrain.HeightIndices.Length, terrain.HeightDeltasMm.Length);
        for (var i = 0; i < count; i++)
        {
            var index = terrain.HeightIndices[i];
            if ((uint)index < (uint)deltas.Length)
            {
                deltas[index] += terrain.HeightDeltasMm[i];
            }
        }

        if (terrain.Material.Length == 0)
        {
            return;
        }

        foreach (var index in terrain.MaterialIndices)
        {
            if ((uint)index < (uint)deltas.Length)
            {
                paint[index] = terrain.Material;
            }
        }
    }
}
