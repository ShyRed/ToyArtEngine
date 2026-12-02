using System.Buffers.Binary;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Generation.Critical;
using ToyArtEngine.Server.Generation.Critical.BuiltIn;
using ToyArtEngine.Server.World;
using Xunit;

namespace ToyArtEngine.Server.Tests.Generation.Critical;

/// <summary>PROC-21, M12 contract §8.1: <c>terrain@1</c> heights, materials, seams, flattening and size.</summary>
public sealed class TerrainGeneratorTests
{
    private static readonly TerrainGenerator Generator = new();

    [Fact]
    public void ADefaultChunkIs65By65AndFitsIn16Kilobytes()
    {
        var payload = CriticalHarness.Run(Generator, 42, new ChunkKey(0, 0), "terrain");
        var terrain = payload.As<TerrainData>();

        Assert.Equal(65, terrain.Samples);
        Assert.Equal(65 * 65 * 2, terrain.Heights.Length);
        Assert.Equal(65 * 65, terrain.Materials.Length);
        Assert.Equal(["grass", "soil", "sand", "rock"], terrain.MaterialNames);
        Assert.True(payload.Bytes.Length <= 16384, $"a terrain Chunk is {payload.Bytes.Length} bytes");
        Assert.Empty(CriticalOutputValidator.Problems(payload.Data));
    }

    [Theory]
    [InlineData(0u)]
    [InlineData(1u)]
    [InlineData(42u)]
    [InlineData(4294967295u)]
    public void NeighbouringChunksShareTheirEdgeHeights(uint seed)
    {
        var centre = Heights(seed, new ChunkKey(-1, 3));
        var east = Heights(seed, new ChunkKey(0, 3));
        var north = Heights(seed, new ChunkKey(-1, 4));

        for (var i = 0; i < 65; i++)
        {
            Assert.Equal(centre[(i * 65) + 64], east[i * 65]);
            Assert.Equal(centre[(64 * 65) + i], north[i]);
        }
    }

    [Fact]
    public void HeightsStayBetweenBaseAndBasePlusAmplitude()
    {
        var heights = Heights(7, new ChunkKey(5, -2), """{ "baseHeight": -2, "amplitude": 10 }""");

        Assert.All(heights, height => Assert.InRange(height, -2000, 8000));
        Assert.True(heights.Max() - heights.Min() > 500, "the noise is flat");
    }

    [Fact]
    public void SandAndRockFollowHeightAndSlopeRules()
    {
        var all = CriticalHarness.Run(Generator, 3, new ChunkKey(0, 0), "terrain", """{ "sandBelow": 100, "amplitude": 0 }""").As<TerrainData>();
        var steep = CriticalHarness.Run(Generator, 3, new ChunkKey(0, 0), "terrain", """{ "rockSlope": 0, "amplitude": 20 }""").As<TerrainData>();
        var none = CriticalHarness.Run(Generator, 3, new ChunkKey(0, 0), "terrain").As<TerrainData>();

        Assert.All(all.Materials, material => Assert.Equal(2, material));
        Assert.True(steep.Materials.Count(material => material == 3) > 4000, "rockSlope 0 makes nearly everything rock");
        Assert.DoesNotContain((byte)2, none.Materials);
        Assert.Contains((byte)1, none.Materials);
    }

    [Fact]
    public void FlattenPutsWalkableCellsOnTheLayoutFloor()
    {
        var chunk = new ChunkKey(0, 0);
        var layoutPayload = CriticalHarness.Run(new LayoutGenerator(), 42, chunk, "layout", """{ "floorHeight": 1.5 }""");
        var layout = layoutPayload.As<LayoutData>();
        var earlier = new Dictionary<string, CriticalPayload>(StringComparer.Ordinal) { ["layout"] = layoutPayload };
        var heights = Decode(CriticalHarness.Run(Generator, 42, chunk, "terrain", """{ "flatten": "layout", "amplitude": 12 }""", earlier).As<TerrainData>());

        var checkedSamples = 0;
        for (var row = 0; row < 65; row++)
        {
            for (var column = 0; column < 65; column++)
            {
                if (LayoutCells.IsWalkable(LayoutCells.At(layout, column * 1000, row * 1000)))
                {
                    Assert.Equal(1500, heights[(row * 65) + column]);
                    checkedSamples++;
                }
            }
        }

        Assert.True(checkedSamples > 20, "the layout covers too few samples");
    }

    [Fact]
    public void FlattenWithoutALayoutStepIsTae8944()
    {
        var error = Assert.Throws<CriticalGenerationException>(() => CriticalHarness.Run(Generator, 1, new ChunkKey(0, 0), "terrain", """{ "flatten": "rooms" }"""));

        Assert.Equal(ToyArtErrorCodes.InvalidLevelRecipe, error.Code);
        Assert.Contains("not a layout step", error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void RangesUpTo65MetresAreStoredInMillimetreSteps()
    {
        var terrain = CriticalHarness.Run(Generator, 1, new ChunkKey(0, 0), "terrain", """{ "amplitude": 48, "baseHeight": -100, "samples": 129, "featureSize": 4 }""").As<TerrainData>();

        Assert.Equal(1, terrain.StepMm);
        Assert.True(terrain.BaseMm >= -100000);
    }

    private static int[] Heights(uint seed, ChunkKey chunk, string parameters = "{}") =>
        Decode(CriticalHarness.Run(Generator, seed, chunk, "terrain", parameters).As<TerrainData>());

    private static int[] Decode(TerrainData terrain)
    {
        var heights = new int[terrain.Samples * terrain.Samples];
        for (var i = 0; i < heights.Length; i++)
        {
            heights[i] = terrain.BaseMm + (BinaryPrimitives.ReadUInt16LittleEndian(terrain.Heights.AsSpan(i * 2)) * terrain.StepMm);
        }

        return heights;
    }
}
