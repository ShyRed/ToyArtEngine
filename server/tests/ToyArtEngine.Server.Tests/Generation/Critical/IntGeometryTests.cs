using ToyArtEngine.Server.Generation.Critical;
using Xunit;

namespace ToyArtEngine.Server.Tests.Generation.Critical;

/// <summary>M12 contract §4.5: integer square root, bilinear height sampling and yaw without atan.</summary>
public sealed class IntGeometryTests
{
    [Fact]
    public void IsqrtIsTheFloorOfTheSquareRoot()
    {
        for (long value = 0; value < 20_000; value++)
        {
            var root = IntGeometry.Isqrt(value);
            Assert.True(root * root <= value && (root + 1) * (root + 1) > value, $"Isqrt({value}) = {root}");
        }

        Assert.Equal(3_037_000_499, IntGeometry.Isqrt(long.MaxValue));
        Assert.Equal(1_000_000_000, IntGeometry.Isqrt(1_000_000_000_000_000_000));
        Assert.Equal(999_999_999, IntGeometry.Isqrt(999_999_999_999_999_999));
        Assert.Throws<ArgumentOutOfRangeException>(() => IntGeometry.Isqrt(-1));
    }

    [Fact]
    public void DistanceSquaredIsTheSumOfSquares() =>
        Assert.Equal(25, IntGeometry.DistanceSquared(1, 1, 4, 5));

    [Fact]
    public void SampleHeightIsExactOnSamplesAndBilinearBetween()
    {
        // 3 × 3 samples over a 2000 mm Chunk: samples every 1000 mm.
        int[] heights = [0, 100, 200, 1000, 1100, 1200, 2000, 2100, -2200];

        Assert.Equal(0, IntGeometry.SampleHeightMm(heights, 3, 2000, 0, 0));
        Assert.Equal(1100, IntGeometry.SampleHeightMm(heights, 3, 2000, 1000, 1000));
        Assert.Equal(-2200, IntGeometry.SampleHeightMm(heights, 3, 2000, 2000, 2000));
        Assert.Equal(50, IntGeometry.SampleHeightMm(heights, 3, 2000, 500, 0));
        Assert.Equal(550, IntGeometry.SampleHeightMm(heights, 3, 2000, 500, 500));
        Assert.Equal(-50, IntGeometry.SampleHeightMm([0, -100, 0, 0], 2, 1000, 500, 0));
        Assert.Equal(-1, IntGeometry.SampleHeightMm([0, -1, 0, -1], 2, 2, 1, 0)); // -0.5 rounds away from zero
    }

    [Fact]
    public void SampleHeightClampsOutsideTheChunk()
    {
        int[] heights = [10, 20, 30, 40];

        Assert.Equal(10, IntGeometry.SampleHeightMm(heights, 2, 1000, -500, -1));
        Assert.Equal(40, IntGeometry.SampleHeightMm(heights, 2, 1000, 5000, 5000));
        Assert.Throws<ArgumentException>(() => IntGeometry.SampleHeightMm(heights, 3, 1000, 0, 0));
    }

    [Theory]
    [InlineData(0, 1, 0)]
    [InlineData(1, 0, 90_000)]
    [InlineData(0, -1, 180_000)]
    [InlineData(-1, 0, 270_000)]
    [InlineData(1, 1, 45_000)]
    [InlineData(-5, -5, 225_000)]
    [InlineData(0, 0, 0)]
    public void YawFacesPlusZAtZeroAndPlusXAtNinety(long dx, long dz, int yaw) =>
        Assert.Equal(yaw, IntGeometry.YawFromDirection(dx, dz));

    [Fact]
    public void YawIsWithinTwoMillidegreesOfAtan2()
    {
        var random = new ToyArtEngine.Server.Generation.SeededRandom(7);
        for (var i = 0; i < 5000; i++)
        {
            long dx = random.Int(-1_000_000, 1_000_000);
            long dz = random.Int(-1_000_000, 1_000_000);
            if (dx == 0 && dz == 0)
            {
                continue;
            }

            var expected = Math.Atan2(dx, dz) * 180_000 / Math.PI;
            if (expected < 0)
            {
                expected += 360_000;
            }

            var yaw = IntGeometry.YawFromDirection(dx, dz);
            var error = Math.Abs(yaw - expected);
            error = Math.Min(error, 360_000 - error);
            Assert.True(error <= 2, $"yaw({dx}, {dz}) = {yaw}, expected {expected}");
            Assert.InRange(yaw, 0, 359_999);
        }
    }

    [Fact]
    public void YawHandlesExtremeComponents()
    {
        Assert.Equal(45_000, IntGeometry.YawFromDirection(long.MaxValue, long.MaxValue));
        Assert.Equal(225_000, IntGeometry.YawFromDirection(long.MinValue, long.MinValue));
    }
}
