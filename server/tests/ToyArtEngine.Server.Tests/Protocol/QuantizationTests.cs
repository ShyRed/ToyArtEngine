using System.Text.Json;
using ToyArtEngine.Protocol;
using Xunit;

namespace ToyArtEngine.Server.Tests.Protocol;

/// <summary>
/// NET-10 on the C# side: <see cref="Quantization"/> reproduces every vector of the shared
/// <c>schemas/fixtures/net-quantization.json</c>, exactly like <c>quantize_test.ts</c>.
/// </summary>
public sealed class QuantizationTests
{
    private const double Tolerance = 1e-9;

    private static readonly Lazy<JsonDocument> Fixture = new(() =>
        JsonDocument.Parse(File.ReadAllBytes(Path.Combine(AppContext.BaseDirectory, "TestData", "net-quantization.json"))));

    private static JsonElement Root => Fixture.Value.RootElement;

    private static double[] Numbers(JsonElement element) =>
        element.EnumerateArray().Select(item => item.GetDouble()).ToArray();

    private static void AssertClose(double[] expected, double[] actual, string name)
    {
        for (int i = 0; i < expected.Length; i++)
        {
            Assert.True(Math.Abs(expected[i] - actual[i]) <= Tolerance, $"{name}[{i}]: {actual[i]} vs {expected[i]}");
        }
    }

    [Fact]
    public void Constants()
    {
        Assert.Equal(0.001, Quantization.PositionUnitMeters);
        Assert.Equal(10, Quantization.RotationBits);
    }

    [Fact]
    public void PositionsMatchTheSharedVectors()
    {
        foreach (var vector in Root.GetProperty("positions").EnumerateArray())
        {
            string name = vector.GetProperty("name").GetString()!;
            double size = vector.GetProperty("chunkSizeMeters").GetDouble();
            var p = Numbers(vector.GetProperty("position"));
            var expected = vector.GetProperty("quantized");

            var transform = Quantization.QuantizePosition(p[0], p[1], p[2], size);

            Assert.Equal(expected.GetProperty("chunkX").GetInt32(), transform.ChunkX);
            Assert.Equal(expected.GetProperty("chunkZ").GetInt32(), transform.ChunkZ);
            Assert.Equal(expected.GetProperty("x").GetInt32(), transform.X);
            Assert.Equal(expected.GetProperty("y").GetInt32(), transform.Y);
            Assert.Equal(expected.GetProperty("z").GetInt32(), transform.Z);
            var back = Quantization.DequantizePosition(transform, size);
            AssertClose(Numbers(vector.GetProperty("dequantized")), [back.X, back.Y, back.Z], name);
        }
    }

    [Fact]
    public void RotationsMatchTheSharedVectors()
    {
        foreach (var vector in Root.GetProperty("rotations").EnumerateArray())
        {
            string name = vector.GetProperty("name").GetString()!;
            var r = Numbers(vector.GetProperty("rotation"));

            uint packed = Quantization.QuantizeRotation(r[0], r[1], r[2], r[3]);

            Assert.Equal(vector.GetProperty("packed").GetUInt32(), packed);
            var back = Quantization.DequantizeRotation(packed);
            AssertClose(Numbers(vector.GetProperty("dequantized")), [back.X, back.Y, back.Z, back.W], name);
        }
    }

    [Fact]
    public void VelocitiesMatchTheSharedVectors()
    {
        foreach (var vector in Root.GetProperty("velocities").EnumerateArray())
        {
            string name = vector.GetProperty("name").GetString()!;
            var v = Numbers(vector.GetProperty("velocity"));
            var expected = vector.GetProperty("quantized");

            var quantized = Quantization.QuantizeVelocity(v[0], v[1], v[2]);

            Assert.Equal(expected.GetProperty("x").GetInt32(), quantized.X);
            Assert.Equal(expected.GetProperty("y").GetInt32(), quantized.Y);
            Assert.Equal(expected.GetProperty("z").GetInt32(), quantized.Z);
            var back = Quantization.DequantizeVelocity(quantized);
            AssertClose(Numbers(vector.GetProperty("dequantized")), [back.X, back.Y, back.Z], name);
        }
    }
}
