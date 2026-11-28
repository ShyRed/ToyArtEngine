using System.Globalization;
using System.Text.Json;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.World;
using Xunit;

namespace ToyArtEngine.Server.Tests.World;

/// <summary>
/// WLD-08 exit criterion 7 on the C# side: <see cref="ChunkKey"/> reproduces every vector of the
/// shared <c>schemas/fixtures/chunk-keys.json</c> (negative coordinates, positions beyond 1e7 m,
/// <c>-0</c>, the range limit, packed ids, the text form), exactly like <c>chunk_key_test.ts</c>.
/// The test project links the fixture to <c>TestData/</c> in the output folder.
/// </summary>
public sealed class ChunkKeyTests
{
    private static readonly Lazy<JsonDocument> Fixture = new(() =>
        JsonDocument.Parse(File.ReadAllBytes(Path.Combine(AppContext.BaseDirectory, "TestData", "chunk-keys.json"))));

    private static JsonElement Root => Fixture.Value.RootElement;

    /// <summary>
    /// A fixture number: JSON numbers, or strings for values a Data Document cannot carry ("-0",
    /// "NaN", "Infinity", "-Infinity", integral values beyond 2^53 such as "1e300").
    /// </summary>
    private static double ReadNumber(JsonElement element) => element.ValueKind switch
    {
        JsonValueKind.Number => element.GetDouble(),
        JsonValueKind.String => element.GetString() switch
        {
            "-0" => -0.0,
            "NaN" => double.NaN,
            "Infinity" => double.PositiveInfinity,
            "-Infinity" => double.NegativeInfinity,
            var other => double.Parse(other!, NumberStyles.Float, CultureInfo.InvariantCulture),
        },
        _ => throw new InvalidDataException($"Unexpected fixture value {element}."),
    };

    private static ChunkKey ReadKey(JsonElement element) =>
        new(element.GetProperty("x").GetInt32(), element.GetProperty("z").GetInt32());

    private static void AssertCode(string code, Action action)
    {
        var error = Assert.Throws<ToyArtException>(action);
        Assert.Equal(code, error.Code);
    }

    [Fact]
    public void ConstantsMatchTheFixture()
    {
        Assert.Equal(ChunkKey.ChunkSizeM, Root.GetProperty("chunkSizeM").GetInt32());
        Assert.Equal(ChunkKey.Limit, Root.GetProperty("limit").GetInt32());
    }

    [Fact]
    public void FromPositionMapsEveryFixturePosition()
    {
        foreach (var vector in Root.GetProperty("positions").EnumerateArray())
        {
            var key = ChunkKey.FromPosition(ReadNumber(vector.GetProperty("x")), ReadNumber(vector.GetProperty("z")));
            Assert.Equal(ReadKey(vector.GetProperty("key")), key);
        }
    }

    [Fact]
    public void OutOfRangeAndNonFinitePositionsThrowTae7501()
    {
        foreach (var value in Root.GetProperty("outOfRange").EnumerateArray())
        {
            var number = ReadNumber(value);
            AssertCode(ChunkKey.OutOfRangeCode, () => ChunkKey.FromPosition(number, 0));
            AssertCode(ChunkKey.OutOfRangeCode, () => ChunkKey.FromPosition(0, number));
        }
    }

    [Fact]
    public void IdPacksKeysIntoTheFixtureIntegersAndBack()
    {
        foreach (var vector in Root.GetProperty("ids").EnumerateArray())
        {
            var key = ReadKey(vector.GetProperty("key"));
            var id = vector.GetProperty("id").GetInt64();
            Assert.Equal(id, key.Id);
            Assert.Equal(key, ChunkKey.FromId(id));
        }
    }

    [Fact]
    public void InvalidIdsThrowTae7501()
    {
        foreach (var value in Root.GetProperty("invalidIds").EnumerateArray())
        {
            if (!value.TryGetInt64(out var id))
            {
                continue; // a fractional id has no long form; TS covers it
            }

            AssertCode(ChunkKey.OutOfRangeCode, () => ChunkKey.FromId(id));
        }

        AssertCode(ChunkKey.OutOfRangeCode, () => _ = new ChunkKey(ChunkKey.Limit, 0).Id);
    }

    [Fact]
    public void TextFormParsesAndPrintsCanonically()
    {
        foreach (var vector in Root.GetProperty("strings").EnumerateArray())
        {
            var key = ChunkKey.Parse(vector.GetProperty("text").GetString()!);
            Assert.Equal(ReadKey(vector.GetProperty("key")), key);
            Assert.Equal(vector.GetProperty("canonical").GetString(), key.ToString());
        }

        Assert.Equal("-3,12", new ChunkKey(-3, 12).ToString());
    }

    [Fact]
    public void InvalidTextThrowsTae7502AndOutOfRangeTextTae7501()
    {
        foreach (var value in Root.GetProperty("invalidStrings").EnumerateArray())
        {
            var text = value.GetString()!;
            AssertCode(ChunkKey.InvalidTextCode, () => ChunkKey.Parse(text));
        }

        foreach (var value in Root.GetProperty("outOfRangeStrings").EnumerateArray())
        {
            var text = value.GetString()!;
            AssertCode(ChunkKey.OutOfRangeCode, () => ChunkKey.Parse(text));
        }
    }

    [Fact]
    public void NegativeZeroBecomesZero()
    {
        var key = ChunkKey.FromPosition(-0.0, -0.0);
        Assert.Equal(new ChunkKey(0, 0), key);
        Assert.Equal("0,0", key.ToString());
    }
}
