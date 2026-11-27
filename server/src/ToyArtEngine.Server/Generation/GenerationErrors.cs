using System.Globalization;
using ToyArtEngine.Server.Diagnostics;

namespace ToyArtEngine.Server.Generation;

/// <summary>
/// Factories for the TAE13xx errors raised by seeded random and Seed derivation. Titles and reasons
/// mirror the TS catalog (<c>packages/core/src/errors/core_errors.ts</c>).
/// </summary>
internal static class GenerationErrors
{
    /// <summary>TAE1301: an integer part outside ±(2^53 − 1).</summary>
    public static ToyArtException InvalidSeedPart(long part) => new(
        ToyArtErrorCodes.InvalidSeedPart,
        "Invalid Seed part",
        string.Create(CultureInfo.InvariantCulture, $"DeriveSeed() got the number {part}."),
        "Number parts must be safe integers (within ±(2^53 − 1)) so TS and C# encode them identically.",
        "Reduce the value to a grid coordinate or another small integer, or pass it as a string.");

    /// <summary>TAE1302: a string part with a lone surrogate.</summary>
    public static ToyArtException InvalidSeedString() => new(
        ToyArtErrorCodes.InvalidSeedString,
        "Invalid Seed string",
        "DeriveSeed() got a string with a lone surrogate.",
        "String parts are hashed as UTF-8, and a lone UTF-16 surrogate has no UTF-8 encoding.",
        "Pass well-formed text; replace lone surrogates (U+D800 to U+DFFF) before deriving a Seed.");

    /// <summary>TAE1303: invalid <see cref="SeededRandom"/> arguments.</summary>
    public static ToyArtException InvalidRandomArguments(string method, string reason) => new(
        ToyArtErrorCodes.InvalidRandomArguments,
        "Invalid random arguments",
        $"SeededRandom.{method}(): {reason}.",
        "Int() needs min <= max, Pick() a non-empty list, and WeightedIndex() finite non-negative weights with at least one positive.",
        "Check the arguments before calling.");
}
