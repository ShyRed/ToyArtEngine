using System.Buffers.Binary;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Generation.Critical.BuiltIn;

/// <summary>
/// <c>terrain@1</c> (PROC-21, M12 contract §8.1): heights and materials of one Chunk from fractal
/// value noise on a world-space lattice, so neighbouring Chunks share their edge heights.
/// Optionally flattened under the walkable cells of an earlier layout step.
/// </summary>
internal sealed class TerrainGenerator : ICriticalGenerator
{
    /// <summary>The material names, in index order.</summary>
    public static readonly IReadOnlyList<string> MaterialNames = ["grass", "soil", "sand", "rock"];

    private const string Id = "terrain@1";
    private const byte Soil = 1;
    private const byte Sand = 2;
    private const byte Rock = 3;
    private const int ChunkMm = ChunkKey.ChunkSizeM * 1000;

    /// <inheritdoc/>
    public string Name => "terrain";

    /// <inheritdoc/>
    public int Version => 1;

    /// <inheritdoc/>
    public string Doc => "Heights and materials of one Chunk from seamless fractal noise, optionally flattened under a layout.";

    /// <inheritdoc/>
    public int DataTag => 200;

    /// <inheritdoc/>
    public IReadOnlyList<CriticalParamSpec> Params { get; } =
    [
        new("samples", CriticalParamKind.Integer, "Samples per side; the spacing is 64 m / (samples − 1).", JsonValueText.Of(65), 2, 129),
        new("baseHeight", CriticalParamKind.Number, "Height of noise value 0.", JsonValueText.Of(0), -100, 100, "m"),
        new("amplitude", CriticalParamKind.Number, "Height of noise value 1 above baseHeight.", JsonValueText.Of(4), 0, 48, "m"),
        new("featureSize", CriticalParamKind.Number, "Lattice cell size of the first octave.", JsonValueText.Of(32), 4, 512, "m"),
        new("octaves", CriticalParamKind.Integer, "Fractal octaves.", JsonValueText.Of(3), 1, 6),
        new("roughness", CriticalParamKind.Number, "Amplitude factor per octave.", new JsonValueText("0.5"), 0.1, 0.9),
        new("sandBelow", CriticalParamKind.Number, "Samples below this height get sand (−1000: none in range).", JsonValueText.Of(-1000), -1000, 100, "m"),
        new("rockSlope", CriticalParamKind.Number, "Samples whose steepest neighbour rise per run exceeds this get rock.", JsonValueText.Of(60), 0, 1000, "%"),
        new("flatten", CriticalParamKind.String, "An earlier layout step: samples under its walkable cells get its floor height.", JsonValueText.Of("")),
        new("flattenBlend", CriticalParamKind.Number, "Distance over which heights blend back from the flattened area.", JsonValueText.Of(2), 0, 16, "m"),
    ];

    /// <inheritdoc/>
    public CriticalPayload Generate(CriticalGenerationContext context)
    {
        ArgumentNullException.ThrowIfNull(context);
        var p = context.Params;
        var samples = p.Integer("samples");
        var layout = BuiltInInputs.Earlier<LayoutData>(context, Id, "flatten", "a layout step");
        var heights = Heights(context, samples, layout);
        var materials = Materials(context, heights, samples);
        return CriticalPayload.From(Encode(heights, materials, samples));
    }

    /// <summary>Noise heights in mm, flattened under the layout when one is given.</summary>
    private static int[] Heights(CriticalGenerationContext context, int samples, LayoutData? layout)
    {
        var p = context.Params;
        var baseMm = p.Scaled("baseHeight", 1000);
        var amplitudeMm = p.Scaled("amplitude", 1000);
        var featureMm = (int)p.Scaled("featureSize", 1000);
        var octaves = p.Integer("octaves");
        var roughnessPermille = (int)p.Scaled("roughness", 1000);
        var blendMm = p.Scaled("flattenBlend", 1000);
        var noiseSeed = SeedHierarchy.GeneratorSeed(context.WorldSeed, "terrain");
        var originX = (long)context.Chunk.X * ChunkMm;
        var originZ = (long)context.Chunk.Z * ChunkMm;
        var heights = new int[samples * samples];
        for (var row = 0; row < samples; row++)
        {
            context.Cancellation.ThrowIfCancellationRequested();
            var zMm = SampleOffset(row, samples);
            for (var column = 0; column < samples; column++)
            {
                var xMm = SampleOffset(column, samples);
                var noise = BuiltInMath.Fractal(noiseSeed, originX + xMm, originZ + zMm, featureMm, octaves, roughnessPermille);
                var height = baseMm + ((noise * amplitudeMm) >> 16);
                if (layout is not null)
                {
                    height = Flatten(layout, height, xMm, zMm, blendMm);
                }

                heights[(row * samples) + column] = (int)height;
            }
        }

        return heights;
    }

    /// <summary>The floor under walkable cells, blended linearly back to the noise within blendMm.</summary>
    private static long Flatten(LayoutData layout, long height, long xMm, long zMm, long blendMm)
    {
        var distanceSquared = LayoutCells.NearestSquared(layout, xMm, zMm, blendMm, LayoutCells.IsWalkable);
        if (distanceSquared == long.MaxValue)
        {
            return height;
        }

        if (distanceSquared == 0)
        {
            return layout.FloorMm;
        }

        var distance = BuiltInMath.Isqrt(distanceSquared);
        return layout.FloorMm + ((height - layout.FloorMm) * distance / blendMm);
    }

    /// <summary>Grass by default, soil from a second lattice, then sand by height and rock by slope (rock wins).</summary>
    private static byte[] Materials(CriticalGenerationContext context, int[] heights, int samples)
    {
        var p = context.Params;
        var featureMm = (int)p.Scaled("featureSize", 1000);
        var sandBelowMm = p.Scaled("sandBelow", 1000);
        var rockPermille = p.Scaled("rockSlope", 10);
        var soilSeed = SeedHierarchy.GeneratorSeed(SeedHierarchy.GeneratorSeed(context.WorldSeed, "terrain"), "soil");
        var originX = (long)context.Chunk.X * ChunkMm;
        var originZ = (long)context.Chunk.Z * ChunkMm;

        // rise / run > permille / 1000 with run = 64000 / (samples − 1) mm, kept in integers.
        var rockLimit = rockPermille * ChunkMm;
        var materials = new byte[samples * samples];
        for (var row = 0; row < samples; row++)
        {
            var zMm = SampleOffset(row, samples);
            for (var column = 0; column < samples; column++)
            {
                var index = (row * samples) + column;
                var xMm = SampleOffset(column, samples);
                byte material = 0;
                if (BuiltInMath.ValueNoise(soilSeed, originX + xMm, originZ + zMm, featureMm) * 10L > 7L * BuiltInMath.One)
                {
                    material = Soil;
                }

                if (heights[index] < sandBelowMm)
                {
                    material = Sand;
                }

                if (SteepestRise(heights, samples, row, column) * 1000L * (samples - 1) > rockLimit)
                {
                    material = Rock;
                }

                materials[index] = material;
            }
        }

        return materials;
    }

    /// <summary>The largest height difference to a 4-neighbour, in mm.</summary>
    private static long SteepestRise(int[] heights, int samples, int row, int column)
    {
        var height = heights[(row * samples) + column];
        long steepest = 0;
        if (column > 0)
        {
            steepest = Math.Max(steepest, Math.Abs((long)height - heights[(row * samples) + column - 1]));
        }

        if (column < samples - 1)
        {
            steepest = Math.Max(steepest, Math.Abs((long)height - heights[(row * samples) + column + 1]));
        }

        if (row > 0)
        {
            steepest = Math.Max(steepest, Math.Abs((long)height - heights[((row - 1) * samples) + column]));
        }

        if (row < samples - 1)
        {
            steepest = Math.Max(steepest, Math.Abs((long)height - heights[((row + 1) * samples) + column]));
        }

        return steepest;
    }

    /// <summary>Heights as uint16 steps over the minimum (lossless when the range fits 65535 mm).</summary>
    private static TerrainData Encode(int[] heights, byte[] materials, int samples)
    {
        var min = heights.Min();
        var max = heights.Max();
        var stepMm = (int)Math.Max(1, BuiltInMath.CeilDiv((long)max - min, 65535));
        var bytes = new byte[heights.Length * 2];
        for (var i = 0; i < heights.Length; i++)
        {
            BinaryPrimitives.WriteUInt16LittleEndian(bytes.AsSpan(i * 2), (ushort)(((long)heights[i] - min) / stepMm));
        }

        return new TerrainData
        {
            Samples = samples,
            BaseMm = min,
            StepMm = stepMm,
            Heights = bytes,
            Materials = materials,
            MaterialNames = [.. MaterialNames],
        };
    }

    /// <summary>Chunk-local millimetres of sample <paramref name="index"/>; exact at both edges.</summary>
    private static long SampleOffset(int index, int samples) => (long)index * ChunkMm / (samples - 1);
}
