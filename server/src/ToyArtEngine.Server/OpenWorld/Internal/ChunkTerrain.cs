using System.Buffers.Binary;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Generation.Critical;

namespace ToyArtEngine.Server.OpenWorld.Internal;

/// <summary>
/// A Chunk's terrain on the server (M13 §11.5, §12.2): the generated heights in millimetres, the
/// heights with an Edit Layer's summed deltas, and the 17 × 17 Chunk Summary in the
/// <c>TerrainData</c> encoding (samples 0, 4, …, 64 of the edited heights, with paint).
/// </summary>
internal static class ChunkTerrain
{
    /// <summary>Samples per side of a Chunk Summary.</summary>
    public const int SummarySamples = 17;

    /// <summary>The first terrain output of <paramref name="result"/> that is complete, with its step; null without terrain.</summary>
    /// <param name="result">The Chunk's Critical Data.</param>
    /// <returns>The step and its terrain, or null.</returns>
    public static (CriticalStepResult Step, TerrainData Terrain)? Find(CriticalChunkResult result)
    {
        ArgumentNullException.ThrowIfNull(result);
        foreach (var step in result.Outputs)
        {
            if (step.Payload.Data is TerrainData terrain && terrain.Samples >= 2 && terrain.Heights.Length >= terrain.Samples * terrain.Samples * 2)
            {
                return (step, terrain);
            }
        }

        return null;
    }

    /// <summary>The generated heights in mm (samples², row-major: z rows, x columns).</summary>
    /// <param name="terrain">The terrain.</param>
    /// <returns>The heights.</returns>
    public static int[] HeightsMm(TerrainData terrain)
    {
        ArgumentNullException.ThrowIfNull(terrain);
        var count = terrain.Samples * terrain.Samples;
        var heights = new int[count];
        for (var i = 0; i < count; i++)
        {
            heights[i] = (int)(terrain.BaseMm + ((long)BinaryPrimitives.ReadUInt16LittleEndian(terrain.Heights.AsSpan(i * 2, 2)) * terrain.StepMm));
        }

        return heights;
    }

    /// <summary>The heights with the summed deltas added (a copy; the generated heights when there are none or the sample counts differ).</summary>
    /// <param name="generated">The generated heights in mm.</param>
    /// <param name="samples">Samples per side.</param>
    /// <param name="edits">The summed edits, or null.</param>
    /// <returns>The edited heights.</returns>
    public static int[] Edited(int[] generated, int samples, TerrainEditSum? edits)
    {
        ArgumentNullException.ThrowIfNull(generated);
        var heights = (int[])generated.Clone();
        if (edits is null || edits.Samples != samples || edits.HeightDeltasMm.Length < heights.Length)
        {
            return heights;
        }

        for (var i = 0; i < heights.Length; i++)
        {
            heights[i] = (int)Math.Clamp((long)heights[i] + edits.HeightDeltasMm[i], int.MinValue, int.MaxValue);
        }

        return heights;
    }

    /// <summary>
    /// The Chunk Summary terrain: samples 0, 4, …, 64 (of a 65-sample terrain; evenly spaced for other
    /// sizes) of the edited heights, each with its material (painted ones win), encoded like
    /// <c>terrain@1</c> encodes (uint16 steps over the minimum).
    /// </summary>
    /// <param name="terrain">The generated terrain.</param>
    /// <param name="edited">The edited heights in mm.</param>
    /// <param name="edits">The summed edits (paint), or null.</param>
    /// <returns>The 17 × 17 terrain.</returns>
    public static TerrainData Summary(TerrainData terrain, int[] edited, TerrainEditSum? edits)
    {
        ArgumentNullException.ThrowIfNull(terrain);
        ArgumentNullException.ThrowIfNull(edited);
        var samples = terrain.Samples;
        var names = new List<string>(terrain.MaterialNames);
        var heights = new int[SummarySamples * SummarySamples];
        var materials = new byte[SummarySamples * SummarySamples];
        for (var row = 0; row < SummarySamples; row++)
        {
            for (var column = 0; column < SummarySamples; column++)
            {
                var source = (SourceIndex(row, samples) * samples) + SourceIndex(column, samples);
                var target = (row * SummarySamples) + column;
                heights[target] = edited[source];
                materials[target] = MaterialOf(terrain, source, edits, names);
            }
        }

        var min = heights.Min();
        var max = heights.Max();
        var stepMm = (int)Math.Max(1, (((long)max - min) + 65534) / 65535);
        var bytes = new byte[heights.Length * 2];
        for (var i = 0; i < heights.Length; i++)
        {
            BinaryPrimitives.WriteUInt16LittleEndian(bytes.AsSpan(i * 2), (ushort)(((long)heights[i] - min) / stepMm));
        }

        return new TerrainData { Samples = SummarySamples, BaseMm = min, StepMm = stepMm, Heights = bytes, Materials = materials, MaterialNames = [.. names] };
    }

    /// <summary>Bilinear height in metres at Chunk-local metres (clamped into the Chunk), as <c>terrainHeightAt</c> samples.</summary>
    /// <param name="heightsMm">The heights in mm.</param>
    /// <param name="samples">Samples per side.</param>
    /// <param name="localX">Chunk-local x in metres.</param>
    /// <param name="localZ">Chunk-local z in metres.</param>
    /// <returns>The height in metres.</returns>
    public static double HeightAt(int[] heightsMm, int samples, double localX, double localZ)
    {
        ArgumentNullException.ThrowIfNull(heightsMm);
        var last = samples - 1;
        var spacing = 64.0 / last;
        var gx = Math.Clamp(localX / spacing, 0, last);
        var gz = Math.Clamp(localZ / spacing, 0, last);
        var x0 = Math.Min((int)Math.Floor(gx), last - 1);
        var z0 = Math.Min((int)Math.Floor(gz), last - 1);
        var fx = gx - x0;
        var fz = gz - z0;
        double At(int x, int z) => heightsMm[(z * samples) + x] / 1000.0;
        var near = At(x0, z0) + ((At(x0 + 1, z0) - At(x0, z0)) * fx);
        var far = At(x0, z0 + 1) + ((At(x0 + 1, z0 + 1) - At(x0, z0 + 1)) * fx);
        return near + ((far - near) * fz);
    }

    private static int SourceIndex(int summaryIndex, int samples) =>
        (int)(((long)summaryIndex * (samples - 1) + ((SummarySamples - 1) / 2)) / (SummarySamples - 1));

    private static byte MaterialOf(TerrainData terrain, int source, TerrainEditSum? edits, List<string> names)
    {
        if (edits is not null && edits.Samples == terrain.Samples && edits.Paint.TryGetValue(source, out var painted))
        {
            var index = names.IndexOf(painted);
            if (index < 0 && names.Count < 16)
            {
                names.Add(painted);
                index = names.Count - 1;
            }

            if (index >= 0)
            {
                return (byte)index;
            }
        }

        return source < terrain.Materials.Length ? terrain.Materials[source] : (byte)0;
    }
}
