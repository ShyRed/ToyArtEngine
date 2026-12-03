using System.Globalization;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Gameplay.Internal.WorldEdits;

/// <summary>A terrain brush in integer units (M13 §3.4, §13.3): global millimetres and per mille.</summary>
/// <param name="Mode">raise, lower, smooth, flatten or paint.</param>
/// <param name="CenterXMm">The centre's World x in mm.</param>
/// <param name="CenterZMm">The centre's World z in mm.</param>
/// <param name="RadiusMm">The radius in mm.</param>
/// <param name="Strength">raise/lower: the height change at the centre in mm; smooth/flatten: 0..1000 per mille.</param>
/// <param name="TargetMm">flatten: the absolute target height in mm.</param>
/// <param name="Material">paint: the material name.</param>
internal readonly record struct BrushStroke(TerrainBrushMode Mode, long CenterXMm, long CenterZMm, int RadiusMm, int Strength, int TargetMm, string Material);

/// <summary>One loaded Chunk's terrain as the brush reads it: generated heights plus the summed Edit Layer.</summary>
/// <param name="Samples">Samples per side (65).</param>
/// <param name="GeneratedMm">Generated heights in mm (samples², row-major along z).</param>
/// <param name="Edits">The summed terrain edits so far, or null when it has none.</param>
/// <param name="MaterialNames">The Chunk's generated material names.</param>
internal sealed record BrushChunk(int Samples, int[] GeneratedMm, OpenWorld.Internal.TerrainEditSum? Edits, IReadOnlyList<string> MaterialNames)
{
    /// <summary>The current height of a sample in mm: generated plus summed deltas.</summary>
    /// <param name="index">The sample index.</param>
    /// <returns>The height.</returns>
    public long HeightMm(int index) => GeneratedMm[index] + (long)(Edits?.HeightDeltasMm[index] ?? 0);
}

/// <summary>
/// The terrain brush (M13 contract §13.3, EDT-10, ADR 0089): for every sample within the radius,
/// across every Chunk the brush touches, the falloff <c>w = (1 − (d/r)²)²</c> scales the mode's change
/// of the current height (generated + summed deltas), rounded half away from zero. Border samples
/// belong to every Chunk that shares them and get the same delta in each, so seams stay closed. Any
/// invalid part fails the whole brush and nothing is returned. Pure: the Room applies the result.
/// </summary>
internal static class TerrainBrushMath
{
    /// <summary>The largest summed delta of one sample, in mm (±100 m, TUNED).</summary>
    public const int MaxSummedDeltaMm = 100_000;

    /// <summary>The most material names one Chunk may use (generated plus painted).</summary>
    public const int MaxMaterialNames = 16;

    /// <summary>The longest material name (<c>TerrainEditDelta.material</c>).</summary>
    public const int MaxMaterialLength = 32;

    /// <summary>The side of a Chunk in mm.</summary>
    private const long ChunkMm = ChunkKey.ChunkSizeM * 1000L;

    /// <summary>Computes one delta per touched Chunk.</summary>
    /// <param name="stroke">The brush.</param>
    /// <param name="maxRadiusMm">The largest radius (<c>OpenWorld:MaxBrushRadius</c>) in mm.</param>
    /// <param name="chunks">Looks up a loaded Chunk; null when it is not Active with Critical Data.</param>
    /// <param name="inWorld">
    /// False for a Chunk outside the Game World (a bounded Open World's bounds): its share of a border
    /// sample is skipped instead of required, so the outermost samples can be edited. Null: every Chunk.
    /// </param>
    /// <returns>The deltas by Chunk, in Chunk order (x, then z); empty when nothing changes.</returns>
    /// <exception cref="ToyArtException">TAE8953 when a touched Chunk is not loaded; TAE8954 when the brush is invalid.</exception>
    public static IReadOnlyList<(ChunkKey Chunk, TerrainEditDelta Delta)> Run(
        BrushStroke stroke, int maxRadiusMm, Func<ChunkKey, BrushChunk?> chunks, Func<ChunkKey, bool>? inWorld = null)
    {
        ArgumentNullException.ThrowIfNull(chunks);
        Validate(stroke, maxRadiusMm);
        var home = new ChunkKey((int)Math.Floor(stroke.CenterXMm / (double)ChunkMm), (int)Math.Floor(stroke.CenterZMm / (double)ChunkMm));
        if (inWorld is not null && !inWorld(home))
        {
            // A centre on the world's outer edge: the in-world Chunk that shares the edge is home.
            home = new[] { new ChunkKey(home.X - 1, home.Z), new ChunkKey(home.X, home.Z - 1), new ChunkKey(home.X - 1, home.Z - 1) }
                .FirstOrDefault(candidate => inWorld(candidate) && chunks(candidate) is not null, home);
        }

        var homeChunk = chunks(home) ?? throw ServerErrors.ChunkNotLoaded(home.ToString());
        var grid = new SampleGrid(homeChunk.Samples, chunks);
        var deltas = new SortedDictionary<ChunkKey, ChunkDeltaBuilder>(ChunkOrder.Instance);
        var spacing = grid.SpacingMm;
        var radius = (double)stroke.RadiusMm;
        var minX = (long)Math.Ceiling((stroke.CenterXMm - radius) / spacing);
        var maxX = (long)Math.Floor((stroke.CenterXMm + radius) / spacing);
        var minZ = (long)Math.Ceiling((stroke.CenterZMm - radius) / spacing);
        var maxZ = (long)Math.Floor((stroke.CenterZMm + radius) / spacing);
        for (var gz = minZ; gz <= maxZ; gz++)
        {
            for (var gx = minX; gx <= maxX; gx++)
            {
                var dx = (gx * spacing) - stroke.CenterXMm;
                var dz = (gz * spacing) - stroke.CenterZMm;
                var ratio = Math.Sqrt((dx * dx) + (dz * dz)) / radius;
                if (ratio >= 1)
                {
                    continue;
                }

                var falloff = (1 - (ratio * ratio)) * (1 - (ratio * ratio));
                var owners = grid.Owners(gx, gz);
                if (inWorld is not null)
                {
                    owners = [.. owners.Where(owner => inWorld(owner.Chunk))];
                    if (owners.Count == 0)
                    {
                        continue;
                    }
                }

                foreach (var owner in owners)
                {
                    if (grid.Chunk(owner.Chunk) is null)
                    {
                        throw ServerErrors.ChunkNotLoaded(owner.Chunk.ToString());
                    }
                }

                var height = grid.HeightMm(gx, gz) ?? throw ServerErrors.ChunkNotLoaded(owners[0].Chunk.ToString());
                var delta = stroke.Mode == TerrainBrushMode.Paint ? 0 : RoundAwayFromZero(Change(stroke, grid, gx, gz, height) * falloff);
                var paint = stroke.Mode == TerrainBrushMode.Paint && falloff >= 0.5;
                if (delta == 0 && !paint)
                {
                    continue;
                }

                foreach (var owner in owners)
                {
                    if (!deltas.TryGetValue(owner.Chunk, out var builder))
                    {
                        builder = new ChunkDeltaBuilder(owner.Chunk, grid.Chunk(owner.Chunk)!);
                        deltas[owner.Chunk] = builder;
                    }

                    builder.Add(owner.Index, delta, paint);
                }
            }
        }

        var result = new List<(ChunkKey Chunk, TerrainEditDelta Delta)>(deltas.Count);
        foreach (var builder in deltas.Values)
        {
            if (builder.Build(stroke.Material) is { } built)
            {
                result.Add((builder.Chunk, built));
            }
        }

        return result;
    }

    /// <summary>A value rounded half away from zero to whole mm.</summary>
    /// <param name="value">The value.</param>
    /// <returns>The rounded value.</returns>
    public static int RoundAwayFromZero(double value) => (int)Math.Round(value, MidpointRounding.AwayFromZero);

    /// <summary>The unscaled change of a sample (before the falloff) in mm.</summary>
    private static double Change(BrushStroke stroke, SampleGrid grid, long gx, long gz, long height) => stroke.Mode switch
    {
        TerrainBrushMode.Raise => stroke.Strength,
        TerrainBrushMode.Lower => -stroke.Strength,
        TerrainBrushMode.Flatten => (stroke.TargetMm - height) * (stroke.Strength / 1000.0),
        TerrainBrushMode.Smooth => (grid.NeighbourMeanMm(gx, gz, height) - height) * (stroke.Strength / 1000.0),
        _ => 0,
    };

    private static void Validate(BrushStroke stroke, int maxRadiusMm)
    {
        if (stroke.RadiusMm <= 0 || stroke.RadiusMm > maxRadiusMm)
        {
            throw ServerErrors.InvalidEdit(string.Create(CultureInfo.InvariantCulture, $"the radius {stroke.RadiusMm} mm is not within 1..{maxRadiusMm} mm (OpenWorld:MaxBrushRadius)"));
        }

        var maxStrength = stroke.Mode is TerrainBrushMode.Smooth or TerrainBrushMode.Flatten ? 1000 : 10_000;
        if (stroke.Strength < 0 || stroke.Strength > maxStrength)
        {
            throw ServerErrors.InvalidEdit(string.Create(CultureInfo.InvariantCulture, $"the strength {stroke.Strength} is not within 0..{maxStrength}"));
        }

        if (!Enum.IsDefined(stroke.Mode))
        {
            throw ServerErrors.InvalidEdit(string.Create(CultureInfo.InvariantCulture, $"the brush mode {(int)stroke.Mode} is unknown"));
        }

        if (stroke.Mode == TerrainBrushMode.Paint && (string.IsNullOrEmpty(stroke.Material) || stroke.Material.Length > MaxMaterialLength))
        {
            throw ServerErrors.InvalidEdit($"a paint brush needs a material name of 1..{MaxMaterialLength} characters");
        }
    }

    /// <summary>Collects one Chunk's part of the brush and checks its limits.</summary>
    /// <param name="chunk">The Chunk.</param>
    /// <param name="terrain">Its terrain.</param>
    private sealed class ChunkDeltaBuilder(ChunkKey chunk, BrushChunk terrain)
    {
        private readonly SortedDictionary<int, int> _heights = [];
        private readonly SortedSet<int> _paint = [];

        public ChunkKey Chunk { get; } = chunk;

        public void Add(int index, int delta, bool paint)
        {
            if (delta != 0)
            {
                var summed = (long)(terrain.Edits?.HeightDeltasMm[index] ?? 0) + delta;
                if (Math.Abs(summed) > MaxSummedDeltaMm)
                {
                    throw ServerErrors.InvalidEdit(string.Create(
                        CultureInfo.InvariantCulture, $"sample {index} of Chunk {Chunk} would be {summed} mm from the generated height (at most ±{MaxSummedDeltaMm} mm)"));
                }

                _heights[index] = delta;
            }

            if (paint)
            {
                _paint.Add(index);
            }
        }

        public TerrainEditDelta? Build(string material)
        {
            if (_heights.Count == 0 && _paint.Count == 0)
            {
                return null;
            }

            if (_paint.Count > 0)
            {
                var names = new HashSet<string>(terrain.MaterialNames, StringComparer.Ordinal);
                names.UnionWith(terrain.Edits?.Paint.Values ?? []);
                if (!names.Contains(material) && names.Count >= MaxMaterialNames)
                {
                    throw ServerErrors.InvalidEdit($"Chunk {Chunk} already uses {MaxMaterialNames} materials, so \"{material}\" cannot be painted");
                }
            }

            return new TerrainEditDelta
            {
                Samples = terrain.Samples,
                HeightIndices = [.. _heights.Keys],
                HeightDeltasMm = [.. _heights.Values],
                MaterialIndices = [.. _paint],
                Material = _paint.Count > 0 ? material : "",
            };
        }
    }
}
