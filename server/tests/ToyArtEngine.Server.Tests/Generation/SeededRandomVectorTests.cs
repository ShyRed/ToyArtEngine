using System.Text.Json;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Generation;
using Xunit;

namespace ToyArtEngine.Server.Tests.Generation;

/// <summary>
/// CORE-10 exit criterion "PRNG vectors in dotnet test": SeededRandom reproduces every array in the
/// shared <c>random_vectors.v1.json</c>, bit for bit, exactly like <c>seeded_random_test.ts</c>.
/// </summary>
public sealed class SeededRandomVectorTests
{
    private static JsonElement Vectors => RandomVectors.Root;

    private static T[] Draw<T>(int count, Func<T> next) => [.. Enumerable.Range(0, count).Select(_ => next())];

    private static uint[] ReadUInt32s(JsonElement array) => RandomVectors.ReadArray(array, RandomVectors.ReadUInt32);

    private static void AssertRandomArgumentsError(Action action)
    {
        var error = Assert.Throws<ToyArtException>(action);
        Assert.Equal(ToyArtErrorCodes.InvalidRandomArguments, error.Code);
    }

    [Fact]
    public void VectorFileIsVersion1()
    {
        Assert.Equal(1, Vectors.GetProperty("version").GetInt32());
    }

    [Fact]
    public void XoshiroReproducesPublishedOutputsForState1234()
    {
        var vector = Vectors.GetProperty("xoshiroState1234");
        var state = ReadUInt32s(vector.GetProperty("state"));
        var expected = ReadUInt32s(vector.GetProperty("nextUint32"));

        var random = SeededRandom.FromState(state[0], state[1], state[2], state[3]);

        Assert.Equal(0u, random.Seed);
        Assert.Equal(expected, Draw(expected.Length, random.NextUInt32));
    }

    [Fact]
    public void SeedingGivesSharedStateAndSequence()
    {
        foreach (var vector in Vectors.GetProperty("seeds").EnumerateArray())
        {
            var seed = vector.GetProperty("seed").GetUInt32();
            var state = ReadUInt32s(vector.GetProperty("state"));
            var expected = ReadUInt32s(vector.GetProperty("nextUint32"));

            var random = new SeededRandom(seed);

            Assert.Equal(seed, random.Seed);
            Assert.Equal((state[0], state[1], state[2], state[3]), random.GetState());
            Assert.Equal(expected, Draw(expected.Length, random.NextUInt32));
        }
    }

    [Fact]
    public void NextFloatMatchesVectors()
    {
        var vector = Vectors.GetProperty("float");
        var expected = RandomVectors.ReadArray(vector.GetProperty("values"), v => v.GetDouble());

        var random = new SeededRandom(vector.GetProperty("seed").GetUInt32());

        Assert.Equal(expected, Draw(expected.Length, random.NextFloat));
    }

    [Fact]
    public void RangeMatchesVectors()
    {
        var vector = Vectors.GetProperty("range");
        var min = vector.GetProperty("min").GetDouble();
        var max = vector.GetProperty("max").GetDouble();
        var expected = RandomVectors.ReadArray(vector.GetProperty("values"), v => v.GetDouble());

        var random = new SeededRandom(vector.GetProperty("seed").GetUInt32());

        Assert.Equal(expected, Draw(expected.Length, () => random.Range(min, max)));
    }

    [Fact]
    public void IntMatchesVectorsIncludingFullInt32Range()
    {
        foreach (var vector in Vectors.GetProperty("int").EnumerateArray())
        {
            var min = vector.GetProperty("min").GetInt32();
            var max = vector.GetProperty("max").GetInt32();
            var expected = RandomVectors.ReadArray(vector.GetProperty("values"), v => v.GetInt32());

            var random = new SeededRandom(vector.GetProperty("seed").GetUInt32());

            Assert.Equal(expected, Draw(expected.Length, () => random.Int(min, max)));
        }
    }

    [Fact]
    public void ChanceMatchesVectors()
    {
        var vector = Vectors.GetProperty("chance");
        var probability = vector.GetProperty("p").GetDouble();
        var expected = RandomVectors.ReadArray(vector.GetProperty("values"), v => v.GetBoolean());

        var random = new SeededRandom(vector.GetProperty("seed").GetUInt32());

        Assert.Equal(expected, Draw(expected.Length, () => random.Chance(probability)));
    }

    [Fact]
    public void WeightedIndexMatchesVectors()
    {
        var vector = Vectors.GetProperty("weightedIndex");
        var weights = RandomVectors.ReadArray(vector.GetProperty("weights"), v => v.GetDouble());
        var expected = RandomVectors.ReadArray(vector.GetProperty("values"), v => v.GetInt32());

        var random = new SeededRandom(vector.GetProperty("seed").GetUInt32());

        Assert.Equal(expected, Draw(expected.Length, () => random.WeightedIndex(weights)));
    }

    [Fact]
    public void ShuffleMatchesVectors()
    {
        var vector = Vectors.GetProperty("shuffle");
        var items = RandomVectors.ReadArray(vector.GetProperty("input"), v => v.GetInt32());
        var expected = RandomVectors.ReadArray(vector.GetProperty("output"), v => v.GetInt32());

        new SeededRandom(vector.GetProperty("seed").GetUInt32()).Shuffle(items.AsSpan());

        Assert.Equal(expected, items);
    }

    [Fact]
    public void PickMatchesVectors()
    {
        var vector = Vectors.GetProperty("pick");
        var items = RandomVectors.ReadArray(vector.GetProperty("items"), v => v.GetString()!);
        var expected = RandomVectors.ReadArray(vector.GetProperty("values"), v => v.GetString()!);

        var random = new SeededRandom(vector.GetProperty("seed").GetUInt32());

        Assert.Equal(expected, Draw(expected.Length, () => random.Pick(items)));
    }

    [Fact]
    public void DeriveUsesParentSeedNotPosition()
    {
        var vector = Vectors.GetProperty("derive");
        var seed = vector.GetProperty("seed").GetUInt32();
        var parts = RandomVectors.ReadParts(vector.GetProperty("parts"));
        var expected = ReadUInt32s(vector.GetProperty("nextUint32"));
        var parent = new SeededRandom(seed);
        for (var i = 0; i < vector.GetProperty("advanceParentBy").GetInt32(); i++)
        {
            parent.NextUInt32();
        }

        var child = parent.Derive(parts);

        Assert.Equal(vector.GetProperty("derivedSeed").GetUInt32(), child.Seed);
        Assert.Equal(expected, Draw(expected.Length, child.NextUInt32));
        Assert.Equal(child.Seed, new SeededRandom(seed).Derive(parts).Seed);
    }

    [Fact]
    public void GetStateAndFromStateResumeSequenceExactly()
    {
        var random = new SeededRandom(42);
        random.NextUInt32();
        var (s0, s1, s2, s3) = random.GetState();
        var expected = Draw(5, random.NextUInt32);

        var resumed = SeededRandom.FromState(s0, s1, s2, s3);

        Assert.Equal(expected, Draw(5, resumed.NextUInt32));
    }

    [Fact]
    public void AllZeroStateIsRejected()
    {
        AssertRandomArgumentsError(() => SeededRandom.FromState(0, 0, 0, 0));
    }

    [Fact]
    public void InvalidArgumentsThrowTae1303()
    {
        var random = new SeededRandom(1);

        AssertRandomArgumentsError(() => random.Int(2, 1));
        AssertRandomArgumentsError(() => random.Pick(Array.Empty<string>()));
        AssertRandomArgumentsError(() => random.WeightedIndex([]));
        AssertRandomArgumentsError(() => random.WeightedIndex([0, 0]));
        AssertRandomArgumentsError(() => random.WeightedIndex([1, -1]));
        AssertRandomArgumentsError(() => random.WeightedIndex([1, double.NaN]));
        AssertRandomArgumentsError(() => random.WeightedIndex([1, double.PositiveInfinity]));
        AssertRandomArgumentsError(() => random.WeightedIndex([double.MaxValue, double.MaxValue]));
    }

    [Fact]
    public void IntStaysInsideBoundsAndCoversThem()
    {
        var random = new SeededRandom(7);
        var seen = new HashSet<int>();
        for (var i = 0; i < 2000; i++)
        {
            var value = random.Int(-3, 3);
            Assert.InRange(value, -3, 3);
            seen.Add(value);
        }

        Assert.Equal(7, seen.Count);
        Assert.Equal(5, random.Int(5, 5));
    }

    [Fact]
    public void WeightedIndexNeverReturnsZeroWeightIndex()
    {
        var random = new SeededRandom(11);
        double[] weights = [0, 2, 0, 1, 0];
        for (var i = 0; i < 2000; i++)
        {
            var index = random.WeightedIndex(weights);
            Assert.True(index is 1 or 3, $"index {index}");
        }
    }
}
