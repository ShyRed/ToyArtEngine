using System.Buffers.Binary;
using ToyArtEngine.Server.Generation;
using ToyArtEngine.Server.Generation.Critical;
using Xunit;

namespace ToyArtEngine.Server.Tests.Generation.Critical;

/// <summary>M12 contract §4.5, §18.2: integer value noise is deterministic, in range and seamless across Chunk edges.</summary>
public sealed class IntNoiseTests
{
    private const int ChunkMm = 64_000;
    private const int Samples = 65;

    [Fact]
    public void LatticeValuesAreDeterministicAndInRange()
    {
        for (long x = -50; x < 50; x++)
        {
            var value = IntNoise.Lattice(42, x, -x * 3);
            Assert.InRange(value, 0, 65_535);
            Assert.Equal(value, IntNoise.Lattice(42, x, -x * 3));
        }

        Assert.NotEqual(IntNoise.Lattice(1, 5, 5), IntNoise.Lattice(2, 5, 5));
        Assert.NotEqual(IntNoise.Lattice(1, 5, 6), IntNoise.Lattice(1, 6, 5));
    }

    [Theory]
    [InlineData(0u, 0L, 0L)]
    [InlineData(42u, -1L, 1L)]
    [InlineData(0x9E3779B9u, long.MinValue, long.MaxValue)]
    [InlineData(7u, 123_456_789_012L, -98_765L)]
    public void LatticeMatchesTheByteHash(uint seed, long x, long z)
    {
        var bytes = new byte[16];
        BinaryPrimitives.WriteInt64LittleEndian(bytes, x);
        BinaryPrimitives.WriteInt64LittleEndian(bytes.AsSpan(8), z);

        Assert.Equal((int)(MurmurHash3.Hash32(bytes, seed) >> 16), IntNoise.Lattice(seed, x, z));
    }

    [Fact]
    public void ValueEqualsTheLatticeOnLatticePointsAndStaysInRange()
    {
        Assert.Equal(IntNoise.Lattice(9, 3, -2), IntNoise.Value(9, 3 * 4000, -2 * 4000, 4000).Raw);
        Assert.Equal(IntNoise.Lattice(9, -1, -1), IntNoise.Value(9, -4000, -4000, 4000).Raw);
        for (long x = -10_000; x < 10_000; x += 37)
        {
            Assert.InRange(IntNoise.Value(9, x, x / 2, 4000).Raw, 0, 65_535);
        }
    }

    [Fact]
    public void ValueChangesSmoothlyAcrossCellBorders()
    {
        for (long x = -12_000; x < 12_000; x++)
        {
            var step = Math.Abs(IntNoise.Value(3, x + 1, 777, 4000).Raw - IntNoise.Value(3, x, 777, 4000).Raw);
            Assert.True(step <= 64, $"jump of {step} at x = {x}");
        }
    }

    [Fact]
    public void FractalStaysBelowOneAndRejectsBadArguments()
    {
        for (long x = -40_000; x < 40_000; x += 113)
        {
            Assert.InRange(IntNoise.Fractal(5, x, -x, 16_000, 4, 500).Raw, 0, 65_535);
        }

        Assert.Throws<ArgumentOutOfRangeException>(() => IntNoise.Fractal(5, 0, 0, 0, 4, 500));
        Assert.Throws<ArgumentOutOfRangeException>(() => IntNoise.Fractal(5, 0, 0, 1000, 0, 500));
        Assert.Throws<ArgumentOutOfRangeException>(() => IntNoise.Fractal(5, 0, 0, 1000, 4, 1001));
    }

    [Fact]
    public void NeighbouringChunksHaveEqualEdgeHeightsFor50Seeds()
    {
        for (uint worldSeed = 0; worldSeed < 50; worldSeed++)
        {
            var noiseSeed = SeedHierarchy.GeneratorSeed(worldSeed * 2_654_435_761u, "terrain");
            var origin = Heights(noiseSeed, 0, 0);
            var east = Heights(noiseSeed, 1, 0);
            var south = Heights(noiseSeed, 0, 1);
            var west = Heights(noiseSeed, -1, 0);
            for (var i = 0; i < Samples; i++)
            {
                Assert.Equal(origin[(i * Samples) + Samples - 1], east[i * Samples]);
                Assert.Equal(origin[((Samples - 1) * Samples) + i], south[i]);
                Assert.Equal(west[(i * Samples) + Samples - 1], origin[i * Samples]);
            }

            // Between samples too: the bilinear sample on the shared edge agrees from both sides.
            for (var zMm = 0; zMm <= ChunkMm; zMm += 777)
            {
                Assert.Equal(
                    IntGeometry.SampleHeightMm(origin, Samples, ChunkMm, ChunkMm, zMm),
                    IntGeometry.SampleHeightMm(east, Samples, ChunkMm, 0, zMm));
            }
        }
    }

    /// <summary>A terrain-like Chunk: 65 × 65 heights in mm from World-space fractal noise.</summary>
    private static int[] Heights(uint seed, int chunkX, int chunkZ)
    {
        var heights = new int[Samples * Samples];
        var spacing = ChunkMm / (Samples - 1);
        for (var row = 0; row < Samples; row++)
        {
            for (var column = 0; column < Samples; column++)
            {
                long x = ((long)chunkX * ChunkMm) + (column * spacing);
                long z = ((long)chunkZ * ChunkMm) + (row * spacing);
                var noise = IntNoise.Fractal(seed, x, z, 24_000, 3, 500);
                heights[(row * Samples) + column] = (noise * Fixed16.FromInt(6)).ToMilli();
            }
        }

        return heights;
    }
}
