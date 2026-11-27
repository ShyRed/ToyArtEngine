using System.Text;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Generation;
using Xunit;

namespace ToyArtEngine.Server.Tests.Generation;

/// <summary>
/// CORE-10: MurmurHash3 and DeriveSeed reproduce every vector and both error codes in the shared
/// <c>random_vectors.v1.json</c>, exactly like <c>murmur3_test.ts</c> and <c>derive_seed_test.ts</c>.
/// </summary>
public sealed class SeedDerivationTests
{
    [Fact]
    public void MurmurHash3MatchesPublishedVectors()
    {
        foreach (var vector in RandomVectors.Root.GetProperty("murmur3").EnumerateArray())
        {
            var bytes = Encoding.UTF8.GetBytes(vector.GetProperty("utf8").GetString()!);
            var seed = vector.GetProperty("seed").GetUInt32();

            Assert.Equal(RandomVectors.ReadUInt32(vector.GetProperty("hash")), MurmurHash3.Hash32(bytes, seed));
        }
    }

    [Fact]
    public void DeriveSeedMatchesEveryVector()
    {
        foreach (var vector in RandomVectors.Root.GetProperty("deriveSeed").EnumerateArray())
        {
            var seed = vector.GetProperty("seed").GetUInt32();
            var parts = RandomVectors.ReadParts(vector.GetProperty("parts"));

            Assert.Equal(vector.GetProperty("result").GetUInt32(), SeedDerivation.DeriveSeed(seed, parts));
        }
    }

    [Fact]
    public void DeriveSeedNestsHierarchically()
    {
        var expected = RandomVectors.Root.GetProperty("deriveSeedNested").GetProperty("result").GetUInt32();

        var chunk = SeedDerivation.DeriveSeed(42, "chunk", 3, -7);

        Assert.Equal(expected, SeedDerivation.DeriveSeed(chunk, "trees"));
    }

    [Fact]
    public void DeriveSeedHashesTheCanonicalEncoding()
    {
        var vector = RandomVectors.Root.GetProperty("encodedParts");
        var bytes = Convert.FromHexString(vector.GetProperty("bytesHex").GetString()!);
        var parts = RandomVectors.ReadParts(vector.GetProperty("parts"));

        foreach (var seed in new uint[] { 0, 42, uint.MaxValue })
        {
            Assert.Equal(MurmurHash3.Hash32(bytes, seed), SeedDerivation.DeriveSeed(seed, parts));
        }
    }

    [Fact]
    public void IntegerConversionsAgree()
    {
        Assert.Equal(SeedDerivation.DeriveSeed(1, 4294967295L), SeedDerivation.DeriveSeed(1, uint.MaxValue));
        Assert.Equal(SeedDerivation.DeriveSeed(1, -7L), SeedDerivation.DeriveSeed(1, -7));
        Assert.NotEqual(SeedDerivation.DeriveSeed(42, 1), SeedDerivation.DeriveSeed(42, "1"));
    }

    [Fact]
    public void LongStringsAreEncodedLikeShortOnes()
    {
        // Strings over the stack buffer take the pooled path; the encoding must not change.
        var text = new string('x', 1000) + "🧸";
        var utf8 = Encoding.UTF8.GetBytes(text);
        var padded = new byte[8 + ((utf8.Length + 3) / 4 * 4)];
        BitConverter.TryWriteBytes(padded.AsSpan(0, 4), 2u);
        BitConverter.TryWriteBytes(padded.AsSpan(4, 4), (uint)utf8.Length);
        utf8.CopyTo(padded, 8);

        Assert.Equal(MurmurHash3.Hash32(padded, 5), SeedDerivation.DeriveSeed(5, text));
    }

    [Fact]
    public void SharedErrorVectorsThrowTheirCodes()
    {
        foreach (var vector in RandomVectors.Root.GetProperty("errors").EnumerateArray())
        {
            var seed = vector.GetProperty("seed").GetUInt32();
            var code = vector.GetProperty("code").GetString();

            if (code == ToyArtErrorCodes.InvalidSeedPart)
            {
                // The vector's non-integer (1.5) cannot even become a C# SeedPart: the type system
                // rejects it. The runtime TAE1301 path is the unsafe-integer theory below.
                var number = vector.GetProperty("parts")[0];
                Assert.False(number.TryGetInt64(out _));
                continue;
            }

            var parts = RandomVectors.ReadParts(vector.GetProperty("parts"));
            var error = Assert.Throws<ToyArtException>(() => SeedDerivation.DeriveSeed(seed, parts));
            Assert.Equal(code, error.Code);
        }
    }

    [Theory]
    [InlineData(9007199254740992L)]
    [InlineData(-9007199254740992L)]
    [InlineData(long.MaxValue)]
    [InlineData(long.MinValue)]
    public void UnsafeIntegersThrowTae1301(long value)
    {
        var error = Assert.Throws<ToyArtException>(() => SeedDerivation.DeriveSeed(1, value));

        Assert.Equal(ToyArtErrorCodes.InvalidSeedPart, error.Code);
        Assert.Equal("docs/errors.md#tae1301", error.Docs);
    }

    [Fact]
    public void LoneSurrogatesThrowTae1302()
    {
        foreach (var text in new[] { "\uD800", "\uDC00", "ok\uD83E" })
        {
            var error = Assert.Throws<ToyArtException>(() => SeedDerivation.DeriveSeed(1, "fine", text));
            Assert.Equal(ToyArtErrorCodes.InvalidSeedString, error.Code);
        }
    }
}
