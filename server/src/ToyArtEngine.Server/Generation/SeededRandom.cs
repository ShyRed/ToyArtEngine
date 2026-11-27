using System.Diagnostics.CodeAnalysis;
using System.Globalization;
using System.Numerics;

namespace ToyArtEngine.Server.Generation;

/// <summary>xoshiro128** PRNG; bit-identical to @toyart/core SeededRandom (shared vectors).</summary>
/// <remarks>
/// Seeding: <c>x += 0x9E3779B9; s[i] = fmix32(x)</c> four times. Every method consumes the same
/// number of raw outputs as its TS counterpart, so a Seed gives the same results in both languages.
/// Critical Generators should stick to <c>+ − * /</c> and <see cref="Math.Sqrt(double)"/> on the
/// results, because other math functions are not bit-identical across runtimes.
/// </remarks>
public sealed class SeededRandom
{
    private const double TwoPow32 = 4294967296.0;
    private const long TwoPow32Integer = 1L << 32;
    private const uint SeedIncrement = 0x9e3779b9;

    private uint _s0;
    private uint _s1;
    private uint _s2;
    private uint _s3;

    /// <summary>Creates a generator from a Seed.</summary>
    /// <param name="seed">The Seed.</param>
    public SeededRandom(uint seed)
    {
        Seed = seed;
        unchecked
        {
            var x = seed;
            x += SeedIncrement;
            _s0 = MurmurHash3.FMix32(x);
            x += SeedIncrement;
            _s1 = MurmurHash3.FMix32(x);
            x += SeedIncrement;
            _s2 = MurmurHash3.FMix32(x);
            x += SeedIncrement;
            _s3 = MurmurHash3.FMix32(x);
        }
    }

    /// <summary>The Seed this generator was created from (0 for <see cref="FromState"/>).</summary>
    public uint Seed { get; }

    /// <summary>Resumes from saved state words (<see cref="GetState"/>).</summary>
    /// <param name="s0">State word 0.</param>
    /// <param name="s1">State word 1.</param>
    /// <param name="s2">State word 2.</param>
    /// <param name="s3">State word 3.</param>
    /// <returns>A generator that continues the saved sequence; its <see cref="Seed"/> is 0.</returns>
    /// <exception cref="Diagnostics.ToyArtException"><c>TAE1303</c> when all four words are zero.</exception>
    public static SeededRandom FromState(uint s0, uint s1, uint s2, uint s3)
    {
        if ((s0 | s1 | s2 | s3) == 0)
        {
            throw GenerationErrors.InvalidRandomArguments("FromState", "the state words must not all be zero");
        }

        return new SeededRandom(0) { _s0 = s0, _s1 = s1, _s2 = s2, _s3 = s3 };
    }

    /// <summary>The four state words, for Saves.</summary>
    /// <returns>The current state.</returns>
    public (uint S0, uint S1, uint S2, uint S3) GetState() => (_s0, _s1, _s2, _s3);

    /// <summary>Next raw <see cref="uint"/>.</summary>
    /// <returns>A uniformly distributed 32-bit value.</returns>
    public uint NextUInt32()
    {
        unchecked
        {
            var result = BitOperations.RotateLeft(_s1 * 5, 7) * 9;
            var t = _s1 << 9;
            _s2 ^= _s0;
            _s3 ^= _s1;
            _s1 ^= _s2;
            _s0 ^= _s3;
            _s2 ^= t;
            _s3 = BitOperations.RotateLeft(_s3, 11);
            return result;
        }
    }

    /// <summary>[0, 1): NextUInt32() / 4294967296.0.</summary>
    /// <returns>A double in [0, 1); the division is exact.</returns>
    public double NextFloat() => NextUInt32() / TwoPow32;

    /// <summary>[min, max): min + NextFloat() * (max - min). Never fused into an FMA.</summary>
    /// <param name="min">Inclusive lower bound.</param>
    /// <param name="max">Exclusive upper bound.</param>
    /// <returns>A double in [min, max).</returns>
    public double Range(double min, double max)
    {
        // Two separately rounded operations, like JS. RyuJIT never contracts a * b + c into an FMA
        // on its own; this method must not be "optimized" with Math.FusedMultiplyAdd.
        var scaled = NextFloat() * (max - min);
        return min + scaled;
    }

    /// <summary>[min, max] inclusive, unbiased; long arithmetic internally.</summary>
    /// <param name="min">Inclusive lower bound.</param>
    /// <param name="max">Inclusive upper bound.</param>
    /// <returns>An integer in [min, max].</returns>
    /// <exception cref="Diagnostics.ToyArtException"><c>TAE1303</c> when <paramref name="min"/> &gt; <paramref name="max"/>.</exception>
    [SuppressMessage("Naming", "CA1720:Identifier contains type name", Justification = "Mirrors int() in the TS API (M01 contract section 9.3).")]
    public int Int(int min, int max)
    {
        if (min > max)
        {
            throw GenerationErrors.InvalidRandomArguments(
                "Int",
                string.Create(CultureInfo.InvariantCulture, $"min {min} is greater than max {max}"));
        }

        var n = (long)max - min + 1;
        if (n == TwoPow32Integer)
        {
            return unchecked((int)(min + (long)NextUInt32()));
        }

        // Reject the top values that would make r % n favour small results.
        var limit = TwoPow32Integer - (TwoPow32Integer % n);
        long r = NextUInt32();
        while (r >= limit)
        {
            r = NextUInt32();
        }

        return (int)(min + (r % n));
    }

    /// <summary>NextFloat() &lt; probability.</summary>
    /// <param name="probability">The probability of <see langword="true"/>.</param>
    /// <returns>Whether the event happened.</returns>
    public bool Chance(double probability) => NextFloat() < probability;

    /// <summary>items[Int(0, Count - 1)].</summary>
    /// <typeparam name="T">The item type.</typeparam>
    /// <param name="items">A non-empty list.</param>
    /// <returns>One item.</returns>
    /// <exception cref="Diagnostics.ToyArtException"><c>TAE1303</c> when the list is empty.</exception>
    public T Pick<T>(IReadOnlyList<T> items)
    {
        ArgumentNullException.ThrowIfNull(items);
        if (items.Count == 0)
        {
            throw GenerationErrors.InvalidRandomArguments("Pick", "the list is empty");
        }

        return items[Int(0, items.Count - 1)];
    }

    /// <summary>
    /// r = NextFloat() * sum (left to right); subtract weights in order; first index where r &lt; 0;
    /// rounding fallback = last positive weight.
    /// </summary>
    /// <param name="weights">Finite, non-negative weights, at least one positive.</param>
    /// <returns>The chosen index.</returns>
    /// <exception cref="Diagnostics.ToyArtException"><c>TAE1303</c> for negative, non-finite or no positive weights.</exception>
    public int WeightedIndex(ReadOnlySpan<double> weights)
    {
        var sum = 0.0;
        var lastPositive = -1;
        for (var i = 0; i < weights.Length; i++)
        {
            var weight = weights[i];
            if (!(weight >= 0) || double.IsPositiveInfinity(weight))
            {
                throw GenerationErrors.InvalidRandomArguments(
                    "WeightedIndex",
                    string.Create(
                        CultureInfo.InvariantCulture,
                        $"weight {i} is {weight}; weights must be finite and non-negative"));
            }

            sum += weight;
            if (weight > 0)
            {
                lastPositive = i;
            }
        }

        if (lastPositive < 0)
        {
            throw GenerationErrors.InvalidRandomArguments("WeightedIndex", "no weight is positive");
        }

        if (double.IsPositiveInfinity(sum))
        {
            throw GenerationErrors.InvalidRandomArguments(
                "WeightedIndex",
                "the weights add up to more than a double can hold");
        }

        var r = NextFloat() * sum;
        for (var i = 0; i < weights.Length; i++)
        {
            r -= weights[i];
            if (r < 0)
            {
                return i;
            }
        }

        // Rounding can leave r at exactly 0 after the last subtraction.
        return lastPositive;
    }

    /// <summary>Fisher-Yates in place: i from Length-1 down to 1, j = Int(0, i).</summary>
    /// <typeparam name="T">The item type.</typeparam>
    /// <param name="items">The items to shuffle in place.</param>
    public void Shuffle<T>(Span<T> items)
    {
        for (var i = items.Length - 1; i >= 1; i--)
        {
            var j = Int(0, i);
            (items[i], items[j]) = (items[j], items[i]);
        }
    }

    /// <summary>
    /// New independent generator from this generator's Seed (not its position):
    /// <c>new SeededRandom(SeedDerivation.DeriveSeed(Seed, parts))</c>.
    /// </summary>
    /// <param name="parts">Integers and strings that name the child stream.</param>
    /// <returns>The child generator.</returns>
    public SeededRandom Derive(params ReadOnlySpan<SeedPart> parts) =>
        new(SeedDerivation.DeriveSeed(Seed, parts));
}
